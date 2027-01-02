const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { decrypt } = require('../utils/encryption');
const { adminSupabase: supabase } = require('../supabaseClient');
const { classifyEmail } = require('./emailClassifier.service');
const emailLogsRepo = require('../repositories/emailLogs.repository');
const applicationRepo = require('../repositories/applications.repository');
const settingsRepo = require('../repositories/settings.repository');
const eventsRepo = require('../repositories/events.repository');
const applicationsService = require('./applications.service');
const eventsService = require('./events.service');
const fitAnalysisService = require('./fitAnalysis.service');
const notificationsService = require('./notifications.service');
const scraperUtil = require('../utils/scraper.util');
const logger = require('../utils/logger');
const { extractIcsFromParsedEmail, parseIcs, resolveTimeZone } = require('../utils/icsParser.util');
const { extractInterviewCandidate } = require('../utils/emailInterviewExtractor.util');
const {
    matchExistingInterview,
    isDuplicateInterviewSuggestion,
} = require('../utils/interviewMatcher.util');
const {
    extractNonInterviewEventCandidate,
    isDuplicateCalendarEvent,
    isDuplicateEventSuggestion,
} = require('../utils/emailEventExtractor.util');
const {
    extractLinkedInJobId,
    extractDirectJobUrl,
    extractLinkedInConfirmation,
    extractGenericApplicationCandidate,
    extractRoleFromText,
    isFreshApplicationConfirmation,
} = require('../utils/emailApplicationExtractor.util');
const {
    findMatchingApplication,
    isDuplicateSuggestion,
    isStaleOrTerminalForFreshConfirmation,
    isDistinctRoleForFreshConfirmation,
} = require('../utils/applicationMatcher.util');

const AUTO_UPDATE_THRESHOLD = 0.7;
const MAX_BODY_SNIPPET = 3000;
const MIN_PLAIN_TEXT_LEN = 80;
const IMAP_POLL_CONCURRENCY = Math.max(1, Number(process.env.IMAP_POLL_CONCURRENCY) || 4);
const MAX_MESSAGE_BYTES = Math.max(256 * 1024, Number(process.env.IMAP_MAX_MESSAGE_BYTES) || 2 * 1024 * 1024);
const MAX_FIRST_SYNC_MESSAGES = Math.max(10, Number(process.env.IMAP_MAX_FIRST_SYNC_MESSAGES) || 150);
const MAX_AUTO_SCRAPES_PER_POLL = Math.max(1, Number(process.env.IMAP_MAX_AUTO_SCRAPES_PER_POLL) || 10);
const MAX_AUTO_INTERVIEWS_PER_POLL = Math.max(1, Number(process.env.IMAP_MAX_AUTO_INTERVIEWS_PER_POLL) || 15);
const MAX_INTERVIEW_SUGGESTIONS_PER_POLL = Math.max(1, Number(process.env.IMAP_MAX_INTERVIEW_SUGGESTIONS_PER_POLL) || 10);
const MAX_EVENT_SUGGESTIONS_PER_POLL = Math.max(1, Number(process.env.IMAP_MAX_EVENT_SUGGESTIONS_PER_POLL) || 10);
const FIRST_SYNC_DISCOVERY_DAYS = Math.max(1, Number(process.env.IMAP_FIRST_SYNC_DISCOVERY_DAYS) || 14);
const AUTO_SCRAPE_PACE_MS = process.env.NODE_ENV === 'test' ? 0 : 500;
const LOG_FLUSH_BATCH_SIZE = 25;

function formatInterviewWhen(isoDate, timezone = 'UTC', allDay = false) {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return '';
    const tz = resolveTimeZone(timezone) || 'UTC';
    try {
        if (allDay) {
            return new Intl.DateTimeFormat('en-US', {
                timeZone: tz,
                weekday: 'short',
                month: 'short',
                day: 'numeric',
            }).format(d);
        }
        return new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).format(d);
    } catch {
        return d.toISOString().slice(0, 16).replace('T', ' ');
    }
}

/**
 * Convert HTML-only email bodies to readable plain text so ATS emails
 * (Comeet, Amazon, Workday, Genesys, LinkedIn) without a text/plain part
 * still yield full body text for classification.
 */
function stripHtmlToText(html) {
    if (!html || typeof html !== 'string') return '';
    return html
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<\/?(?:p|div|br|tr|li|h[1-6]|table|section|article)[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&rsquo;|&lsquo;|&#39;|&#x27;|&apos;/gi, "'")
        .replace(/&rdquo;|&ldquo;|&quot;/gi, '"')
        .replace(/&ndash;|&mdash;/gi, '-')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#(\d+);/g, (_, code) => {
            const n = Number(code);
            return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
        })
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s*\n+/g, '\n')
        .trim();
}

function extractBodyText(parsed) {
    const plain = (parsed?.text || '').trim();
    if (plain.length >= MIN_PLAIN_TEXT_LEN || !parsed?.html) {
        return plain.substring(0, MAX_BODY_SNIPPET);
    }
    const htmlText = stripHtmlToText(parsed.html);
    const combined = plain && htmlText && !htmlText.includes(plain)
        ? `${plain}\n${htmlText}`
        : (htmlText || plain);
    return combined.substring(0, MAX_BODY_SNIPPET);
}

const { runWithConcurrency } = require('../utils/concurrency.util');

// Statuses that must never be overwritten by automated email classification.
// Compared case-insensitively so legacy lowercase DB rows ('rejected', 'offer') are also protected.
const TERMINAL_STATUSES = new Set(['rejected', 'offer', 'hired', 'withdrawn', 'ignored']);

// Statuses that are purely informational — they are logged but must not
// trigger a DB status update or an in-app notification.
const SILENT_STATUSES = new Set(['applied', 'unknown']);

// Allowed status progressions (keyed by lowercase current status). An auto-update is only applied
// when the classified status is a valid next step from the current application status.
const STATUS_TRANSITIONS = {
    applied:      new Set(['assessment', 'screening', 'interviewing', 'rejected', 'offer']),
    screening:    new Set(['assessment', 'interviewing', 'rejected', 'offer']),
    assessment:   new Set(['interviewing', 'rejected', 'offer']),
    interviewing: new Set(['rejected', 'offer']),
    // 'offer', 'rejected', 'hired', 'withdrawn', 'ignored' are terminal — no transitions allowed.
};

const LOGGING_SKEW_CLAMP_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Resolve the canonical UTC ISO timestamp for an email-triggered status update.
 * Preserves full time precision (avoiding UTC .split('T')[0] day shifts in non-UTC timezones)
 * and clamps small logging skew when an instant ATS email arrives shortly before the user
 * saves the application in JobPilot.
 */
function resolveEmailEventTimestamp(receivedAt, currentApp) {
    const parsedReceived = receivedAt instanceof Date ? receivedAt : new Date(receivedAt);
    const receivedMs = Number.isNaN(parsedReceived.getTime()) ? Date.now() : parsedReceived.getTime();

    const appDateRaw = currentApp?.date || currentApp?.created_at;
    if (appDateRaw) {
        const appMs = Date.parse(appDateRaw);
        if (Number.isFinite(appMs) && receivedMs < appMs && (appMs - receivedMs) <= LOGGING_SKEW_CLAMP_WINDOW_MS) {
            return new Date(appMs + 1000).toISOString();
        }
    }

    return new Date(receivedMs).toISOString();
}

/**
 * Poll all users that have SMTP enabled and are due for polling.
 */
async function pollAllUsers() {
    const { data: users, error } = await settingsRepo.findSmtpEnabledUsers(supabase);

    if (error) {
        logger.error({ err: error.message }, '[MAIL POLLER] Failed to fetch users');
        return;
    }

    if (!users || users.length === 0) return;

    const dueUsers = [];
    for (const userSettings of users) {
        // Avoid N+1 DB lookup when smtp_last_polled_at was already returned in the initial query;
        // fall back to single-row lookup only if omitted (e.g. partial test fixtures).
        let lastPolledAt = userSettings.smtp_last_polled_at;
        let pollIntervalMin = userSettings.smtp_poll_interval_min;
        if (!Object.prototype.hasOwnProperty.call(userSettings, 'smtp_last_polled_at')) {
            const { data: current } = await settingsRepo.findSmtpPollMeta(userSettings.user_id, supabase);
            lastPolledAt = current?.smtp_last_polled_at;
            pollIntervalMin = current?.smtp_poll_interval_min ?? pollIntervalMin;
        }

        if (lastPolledAt) {
            const lastPolled = new Date(lastPolledAt);
            const intervalMs = (pollIntervalMin || 15) * 60 * 1000;
            if (Date.now() - lastPolled.getTime() < intervalMs) {
                continue; // Not due yet
            }
        }

        dueUsers.push(userSettings);
    }

    if (dueUsers.length === 0) return;

    await runWithConcurrency(dueUsers, IMAP_POLL_CONCURRENCY, async (userSettings) => {
        try {
            await pollUserInbox(userSettings);
        } catch (err) {
            logger.error({ err: err.message, userId: userSettings.user_id }, '[MAIL POLLER] Error polling user');
        }
    });
}

/**
 * Poll a single user's IMAP inbox.
 */
async function pollUserInbox(settings) {
    const userId = settings.user_id;
    const password = decrypt(settings.smtp_password_encrypted);

    if (!password) {
        logger.error({ userId }, '[MAIL POLLER] Failed to decrypt password for user');
        return;
    }

    const client = new ImapFlow({
        host: settings.smtp_host,
        port: settings.smtp_port || 993,
        secure: true,
        auth: {
            user: settings.smtp_email,
            pass: password,
        },
        connectionTimeout: 15000,
        greetingTimeout: 10000,
        socketTimeout: 30000,
        logger: false,
    });

    let newLastUid = settings.smtp_last_uid;

    try {
        await client.connect();
        const lock = await client.getMailboxLock('INBOX');

        try {
            // Determine fetch range
            let searchCriteria;
            const isFirstSync = !settings.smtp_last_uid;
            if (!isFirstSync) {
                const startUid = parseInt(settings.smtp_last_uid) + 1;
                searchCriteria = `${startUid}:*`;
            } else {
                // First run: fetch last 30 days (capped at MAX_FIRST_SYNC_MESSAGES)
                const since = new Date();
                since.setDate(since.getDate() - 30);
                searchCriteria = { since };
            }

            // Fetch user's applications for classification & duplicate checking
            const autoCreateLinkedIn = settings.smtp_auto_create_linkedin !== false;
            const suggestMissingApps = settings.smtp_suggest_missing_apps !== false;
            const autoCreateInterviews = settings.smtp_auto_create_interviews !== false;
            const suggestCalendarEvents = settings.smtp_suggest_calendar_events !== false;
            const userTimezone = resolveTimeZone(settings.timezone) || 'Asia/Jerusalem';
            const { data: fetchedApplications } = await applicationRepo.findAll(userId, supabase);
            const allApplications = Array.isArray(fetchedApplications)
                ? fetchedApplications.map((app) => ({ ...app }))
                : [];

            if (allApplications.length === 0 && !autoCreateLinkedIn && !suggestMissingApps && !suggestCalendarEvents) {
                logger.info({ userId }, '[MAIL POLLER] User has no applications and discovery is disabled, skipping');
                await updatePolledTimestamp(userId, newLastUid);
                return;
            }

            // Pass ALL applications (including terminal ones) so late emails for an
            // already-rejected company bind to that terminal app and are skipped by Guard 1
            // rather than bleeding onto an unrelated active application.
            const applications = allApplications;

            // Lazy-loaded cache of recent suggestion notifications (last 14 days) to prevent duplicate suggestions
            let recentSuggestions = null;
            const getRecentSuggestions = async () => {
                if (recentSuggestions !== null) return recentSuggestions;
                recentSuggestions = await notificationsService.getRecentByType(
                    userId,
                    'email_app_suggestion',
                    14,
                    supabase
                );
                return recentSuggestions;
            };

            // Lazy-loaded caches for interview auto-detection (0 extra DB queries when no interview/ICS arrives)
            let existingEventsCache = null;
            const getExistingEvents = async () => {
                if (existingEventsCache !== null) return existingEventsCache;
                try {
                    const res = await eventsRepo.findAll(userId, supabase);
                    existingEventsCache = Array.isArray(res?.data) ? res.data.map((e) => ({ ...e })) : [];
                } catch {
                    existingEventsCache = [];
                }
                return existingEventsCache;
            };

            let recentInterviewSuggestions = null;
            const getRecentInterviewSuggestions = async () => {
                if (recentInterviewSuggestions !== null) return recentInterviewSuggestions;
                try {
                    recentInterviewSuggestions = await notificationsService.getRecentByType(
                        userId,
                        'email_interview_suggestion',
                        30,
                        supabase
                    );
                } catch {
                    recentInterviewSuggestions = [];
                }
                return recentInterviewSuggestions;
            };

            let recentEventSuggestions = null;
            const getRecentEventSuggestions = async () => {
                if (recentEventSuggestions !== null) return recentEventSuggestions;
                try {
                    recentEventSuggestions = await notificationsService.getRecentByType(
                        userId,
                        'email_event_suggestion',
                        30,
                        supabase
                    );
                } catch {
                    recentEventSuggestions = [];
                }
                return recentEventSuggestions;
            };

            let suppressedExternalUidsCache = null;
            const getSuppressedExternalUids = async () => {
                if (suppressedExternalUidsCache !== null) return suppressedExternalUidsCache;
                const set = new Set();
                try {
                    const recentAdded = await notificationsService.getRecentByType(
                        userId,
                        'email_interview_added',
                        90,
                        supabase
                    );
                    for (const n of recentAdded || []) {
                        if (n?.reverted || n?.metadata?.reverted) {
                            const extUid = n?.metadata?.external_uid || n?.metadata?.deleted_event_snapshot?.external_uid;
                            if (extUid) set.add(extUid);
                        }
                    }
                    const recentSugg = await getRecentInterviewSuggestions();
                    for (const n of recentSugg || []) {
                        if (n?.metadata?.suggestion_status === 'dismissed') {
                            const extUid = n?.metadata?.interview_candidate?.external_uid;
                            if (extUid) set.add(extUid);
                        }
                    }
                    const recentEvSugg = await getRecentEventSuggestions();
                    for (const n of recentEvSugg || []) {
                        if (n?.metadata?.suggestion_status === 'dismissed') {
                            const extUid = n?.metadata?.event_candidate?.external_uid;
                            if (extUid) set.add(extUid);
                        }
                    }
                } catch {
                    // Non-fatal
                }
                suppressedExternalUidsCache = set;
                return suppressedExternalUidsCache;
            };

            let candidateNameCache = null;
            const getCandidateName = async () => {
                if (candidateNameCache !== null) return candidateNameCache;
                try {
                    const { data: prof } = await supabase
                        .from('profile')
                        .select('name')
                        .eq('user_id', userId)
                        .single();
                    candidateNameCache = prof?.name || '';
                } catch {
                    candidateNameCache = '';
                }
                return candidateNameCache;
            };

            // Lazy-loaded per-poll cache of candidate fit context so multiple LinkedIn auto-creates
            // in the same poll reuse one profile/skills/settings lookup instead of repeating 5 queries each.
            let cachedFitContext = null;
            const getUserFitContext = async () => {
                if (cachedFitContext !== null) return cachedFitContext;
                cachedFitContext = await fitAnalysisService.getFitContext(userId, supabase);
                return cachedFitContext;
            };

            const firstSyncDiscoveryCutoffMs = isFirstSync
                ? Date.now() - FIRST_SYNC_DISCOVERY_DAYS * 24 * 60 * 60 * 1000
                : 0;
            let autoScrapesUsed = 0;
            let autoInterviewsUsed = 0;
            let interviewSuggestionsUsed = 0;
            let eventSuggestionsUsed = 0;

            // Stream messages one-by-one instead of buffering all MIME sources in RAM
            let fetchedCount = 0;
            let skippedOversized = 0;
            let logsToInsert = [];
            const batchSeenMessageIds = new Set();

            const flushLogs = async () => {
                if (logsToInsert.length === 0) return;
                const batch = logsToInsert;
                logsToInsert = [];
                const { error: insertError } = await emailLogsRepo.bulkInsert(batch, supabase);
                if (insertError) {
                    logger.error({ err: insertError.message, userId }, '[MAIL POLLER] Failed to insert email logs');
                }
            };

            const processMessage = async (msg) => {
                const trackUid = () => {
                    if (msg.uid && (!newLastUid || msg.uid > parseInt(newLastUid))) {
                        newLastUid = String(msg.uid);
                    }
                };

                // Guard against huge attachment-heavy emails blowing Node's 256 MB heap
                const reportedSize = Number(msg.size || 0);
                const sourceSize = msg.source ? Buffer.byteLength(msg.source) : 0;
                if (reportedSize > MAX_MESSAGE_BYTES || sourceSize > MAX_MESSAGE_BYTES) {
                    skippedOversized++;
                    trackUid();
                    return;
                }

                try {
                    const parsed = await simpleParser(msg.source);
                    const messageId = parsed.messageId || `uid-${msg.uid}`;

                    if (batchSeenMessageIds.has(messageId)) {
                        trackUid();
                        return;
                    }
                    batchSeenMessageIds.add(messageId);

                    // Check if we already processed this message
                    const { data: existingEmail } = await emailLogsRepo.findByMessageId(userId, messageId, supabase);
                    if (existingEmail) {
                        logger.debug({ userId, messageId }, '[MAIL POLLER] Skipping already processed message');
                        trackUid();
                        return;
                    }

                    const fromAddress = parsed.from?.value?.[0]?.address || '';
                    const fromName = parsed.from?.value?.[0]?.name || '';
                    const from = fromName ? `${fromName} <${fromAddress}>` : fromAddress;
                    const subject = parsed.subject || '';
                    const bodyText = extractBodyText(parsed);
                    const rawHtml = typeof parsed?.html === 'string' ? parsed.html : '';
                    const receivedAt = parsed.date || new Date();

                    // Extract and validate optional .ics calendar invite (with strict anti-abuse caps)
                    const rawIcs = extractIcsFromParsedEmail(parsed, msg.source);
                    const icsEvent = rawIcs ? parseIcs(rawIcs, { fallbackTimezone: userTimezone }) : null;
                    if (icsEvent?.rejectedReason) {
                        logger.debug({ userId, reason: icsEvent.rejectedReason }, '[MAIL POLLER] Ignored unsafe/unsupported ICS payload');
                    }

                    // Feed ICS SUMMARY + DESCRIPTION into classifier so HTML-only or ATS invites
                    // whose role title is inside the .ics disambiguate cleanly.
                    const icsClassifyText = icsEvent && !icsEvent.rejectedReason
                        ? `${icsEvent.summary || ''}\n${icsEvent.description || ''}`.trim()
                        : '';
                    const classifyBodySnippet = icsClassifyText && !bodyText.includes(icsClassifyText.slice(0, 60))
                        ? `${bodyText}\n${icsClassifyText}`.trim().substring(0, MAX_BODY_SNIPPET)
                        : bodyText;

                    // Classify against user's applications
                    const result = classifyEmail(
                        { from, subject, bodySnippet: classifyBodySnippet },
                        applications
                    );

                    // Skip persisting known non-application noise (LinkedIn job alerts/recos,
                    // GitHub bot notifications, etc.) while still advancing smtp_last_uid.
                    if (result.isNoise) {
                        trackUid();
                        return;
                    }

                    const logEntry = {
                        user_id: userId,
                        application_id: result.applicationId,
                        from_address: from,
                        subject: subject.substring(0, 500),
                        body_snippet: bodyText.substring(0, 500),
                        received_at: receivedAt.toISOString(),
                        matched_company: result.matchedCompany,
                        matched_role: result.matchedRole,
                        classified_status: result.classifiedStatus,
                        confidence_score: result.confidence,
                        message_id: messageId,
                    };

                    // Guard against fresh re-application confirmations (e.g. re-applying months later
                    // to a previously Rejected company, or applying to a distinct role at the same company)
                    // being silently swallowed by an existing match.
                    const emailPayload = { from, subject, bodyText, rawHtml, receivedAt };
                    let effectiveApplicationId = result.applicationId;
                    if (effectiveApplicationId && isFreshApplicationConfirmation(emailPayload, result)) {
                        const matchedApp = allApplications.find((a) => a.id === effectiveApplicationId);
                        const liLink = extractLinkedInJobId(bodyText) || extractLinkedInJobId(rawHtml);
                        const directLink = liLink?.canonicalUrl || extractDirectJobUrl(`${bodyText}\n${rawHtml}`);
                        const isStaleOrTerminal = matchedApp && isStaleOrTerminalForFreshConfirmation(matchedApp, receivedAt, {
                            jobId: liLink?.jobId || null,
                            link: directLink,
                        });
                        const extractedRole = matchedApp && !isStaleOrTerminal
                            ? extractRoleFromText(subject, bodyText, matchedApp.company || result.matchedCompany || '')
                            : '';
                        const isDistinctRole = matchedApp && !isStaleOrTerminal && isDistinctRoleForFreshConfirmation(matchedApp, receivedAt, {
                            extractedRole,
                            hasDisambiguator: Boolean(result.hasDisambiguator),
                            jobId: liLink?.jobId || null,
                            link: directLink,
                        });
                        if (isStaleOrTerminal || isDistinctRole) {
                            const reason = isStaleOrTerminal
                                ? `stale/terminal app ${matchedApp.id} (${matchedApp.company}, status: ${matchedApp.status}, date: ${matchedApp.date})`
                                : `distinct role "${extractedRole}" vs app ${matchedApp.id} (${matchedApp.company} — ${matchedApp.role_id || matchedApp.position})`;
                            logger.info({ userId, reason }, '[MAIL POLLER] Unbinding fresh confirmation so discovery can run');
                            effectiveApplicationId = null;
                            logEntry.application_id = null;
                            logEntry.matched_company = null;
                            logEntry.matched_role = null;
                            logEntry.confidence_score = 0;
                        }
                    }

                    // Helper to apply an interview update/cancel on a matched auto-created event
                    const applyInterviewUpdateOrCancel = async (matchResult, candidate, targetAppId, targetCompany, targetRole) => {
                        const existingEv = matchResult.event;
                        const roleSuffix = targetRole ? ` — ${targetRole}` : '';

                        if (matchResult.outcome === 'cancel') {
                            const cancelReason = 'Canceled via calendar invite';
                            const updated = await eventsService.updateEvent(userId, existingEv.id, {
                                status: 'canceled',
                                cancelReason,
                            }, supabase);
                            if (updated) {
                                existingEv.status = 'canceled';
                                existingEv.cancelReason = cancelReason;
                            }
                            logger.info({ userId, eventId: existingEv.id, applicationId: targetAppId }, '[MAIL POLLER] Auto-canceled interview from calendar invite');

                            await notificationsService.createNotification({
                                user_id: userId,
                                type: 'email_interview_canceled',
                                title: `Interview Canceled: ${targetCompany}${roleSuffix}`,
                                body: `"${existingEv.title}" (${formatInterviewWhen(existingEv.date, userTimezone, existingEv.allDay)}) was marked canceled based on an email from ${from}.`,
                                read: false,
                                application_id: targetAppId || existingEv.application_id || null,
                                reverted: false,
                                metadata: {
                                    event_id: existingEv.id,
                                    event_title: existingEv.title,
                                    company: targetCompany,
                                    role_id: targetRole || '',
                                    external_uid: existingEv.external_uid || candidate.externalUid || null,
                                    cancel_reason: cancelReason,
                                    from_address: from,
                                    subject: subject.substring(0, 120),
                                    message_id: messageId,
                                    reverted: false,
                                },
                            }, supabase);
                            return true;
                        }

                        if (matchResult.outcome === 'update') {
                            const previousSnapshot = {
                                title: existingEv.title,
                                date: existingEv.date,
                                details: existingEv.details || '',
                                interviewers: Array.isArray(existingEv.interviewers) ? [...existingEv.interviewers] : [],
                                status: existingEv.status || 'scheduled',
                                cancelReason: existingEv.cancelReason || '',
                            };
                            const nextPatch = {
                                title: candidate.title || existingEv.title,
                                date: candidate.date,
                                details: candidate.details || existingEv.details || '',
                                interviewers: candidate.interviewers.length > 0 ? candidate.interviewers : (existingEv.interviewers || []),
                                status: 'scheduled',
                                cancelReason: '',
                            };
                            const updated = await eventsService.updateEvent(userId, existingEv.id, nextPatch, supabase);
                            if (updated) {
                                Object.assign(existingEv, updated);
                            }
                            logger.info({ userId, eventId: existingEv.id, changedFields: matchResult.changedFields }, '[MAIL POLLER] Auto-updated interview from calendar invite');

                            const whenStr = formatInterviewWhen(nextPatch.date, userTimezone, candidate.allDay);
                            const changedDesc = (matchResult.changedFields || []).length > 0
                                ? `Updated ${matchResult.changedFields.join(', ')}. `
                                : '';
                            await notificationsService.createNotification({
                                user_id: userId,
                                type: 'email_interview_updated',
                                title: `Interview Updated: ${targetCompany}${roleSuffix}`,
                                body: `${changedDesc}"${nextPatch.title}" is now scheduled for ${whenStr}.`,
                                read: false,
                                application_id: targetAppId || existingEv.application_id || null,
                                reverted: false,
                                metadata: {
                                    event_id: existingEv.id,
                                    event_title: nextPatch.title,
                                    company: targetCompany,
                                    role_id: targetRole || '',
                                    external_uid: existingEv.external_uid || candidate.externalUid || null,
                                    changed_fields: matchResult.changedFields || [],
                                    previous_snapshot: previousSnapshot,
                                    new_snapshot: nextPatch,
                                    from_address: from,
                                    subject: subject.substring(0, 120),
                                    message_id: messageId,
                                    reverted: false,
                                },
                            }, supabase);
                            return true;
                        }

                        return false;
                    };

                    // Auto-update application status and/or auto-schedule interview when confidence is high enough
                    const normalizedClassifiedStatus = String(result.classifiedStatus || '').toLowerCase();
                    let interviewHandledThisEmail = false;
                    if (
                        effectiveApplicationId &&
                        !result.ambiguous &&
                        result.confidence >= AUTO_UPDATE_THRESHOLD
                    ) {
                        const currentApp = allApplications.find(a => a.id === effectiveApplicationId);
                        const currentStatus = currentApp?.status || 'Applied';
                        const normalizedCurrentStatus = String(currentStatus).toLowerCase();
                        const currentDate = currentApp?.date || null;

                        // Guard 1: Never overwrite or add interviews to a terminal application
                        if (TERMINAL_STATUSES.has(normalizedCurrentStatus)) {
                            if (!SILENT_STATUSES.has(normalizedClassifiedStatus)) {
                                logger.info({ userId, applicationId: result.applicationId, currentStatus }, '[MAIL POLLER] Skipping auto-update: current status is terminal');
                            }
                        } else {
                            let statusChangedMeta = null;
                            const eventDateIso = resolveEmailEventTimestamp(receivedAt, currentApp);

                            // Step A: Update application status if classified status is non-silent and transition allowed
                            if (!SILENT_STATUSES.has(normalizedClassifiedStatus)) {
                                if (
                                    STATUS_TRANSITIONS[normalizedCurrentStatus] &&
                                    !STATUS_TRANSITIONS[normalizedCurrentStatus].has(normalizedClassifiedStatus)
                                ) {
                                    logger.info({ userId, applicationId: result.applicationId, currentStatus, classifiedStatus: result.classifiedStatus }, '[MAIL POLLER] Skipping auto-update: status transition not allowed');
                                } else {
                                    await applicationsService.updateApplication(userId, result.applicationId, {
                                        status: result.classifiedStatus,
                                        event_date: eventDateIso,
                                        notes: `Status auto-updated based on email from ${from}.`
                                    }, supabase);
                                    if (currentApp) {
                                        currentApp.status = result.classifiedStatus;
                                    }
                                    logger.info({ userId, applicationId: result.applicationId, classifiedStatus: result.classifiedStatus, confidence: Number(result.confidence.toFixed(2)) }, '[MAIL POLLER] Auto-updated application');
                                    statusChangedMeta = {
                                        previous_status: currentStatus,
                                        previous_date: currentDate,
                                        new_status: result.classifiedStatus,
                                        event_date: eventDateIso,
                                    };
                                }
                            }

                            // Step B: Auto-add / update / cancel interview event (runs even on rounds 2+ when already Interviewing!)
                            let interviewNotifEmitted = false;
                            if (autoCreateInterviews && autoInterviewsUsed < MAX_AUTO_INTERVIEWS_PER_POLL) {
                                const hasPossibleInterviewData =
                                    Boolean(icsEvent && !icsEvent.rejectedReason) ||
                                    ['interviewing', 'screening'].includes(normalizedClassifiedStatus);

                                if (hasPossibleInterviewData) {
                                    const candidateName = await getCandidateName();
                                    const interviewCandidate = extractInterviewCandidate(
                                        {
                                            subject,
                                            bodyText: classifyBodySnippet,
                                            icsEvent,
                                            classifiedStatus: result.classifiedStatus,
                                            matchedCompany: currentApp?.company || result.matchedCompany || '',
                                        },
                                        {
                                            userEmail: settings.smtp_email || '',
                                            candidateName,
                                            timezone: userTimezone,
                                        }
                                    );

                                    const passesFirstSyncWindow =
                                        !isFirstSync ||
                                        !interviewCandidate ||
                                        Date.parse(interviewCandidate.date) >= firstSyncDiscoveryCutoffMs;

                                    if (interviewCandidate && passesFirstSyncWindow) {
                                        const existingEvents = await getExistingEvents();
                                        const suppressedUids = await getSuppressedExternalUids();
                                        const targetCompany = currentApp?.company || result.matchedCompany || interviewCandidate.company || 'Unknown Company';
                                        const targetRole = result.matchedRole || currentApp?.role_id || '';

                                        const matchResult = matchExistingInterview(interviewCandidate, existingEvents, {
                                            applicationIds: [effectiveApplicationId],
                                            company: targetCompany,
                                            timezone: userTimezone,
                                            suppressedExternalUids: suppressedUids,
                                        });

                                        if (matchResult.outcome === 'create') {
                                            interviewHandledThisEmail = true;
                                            try {
                                                const eventPayload = {
                                                    title: interviewCandidate.title,
                                                    company: targetCompany,
                                                    date: interviewCandidate.date,
                                                    type: 'interview',
                                                    allDay: Boolean(interviewCandidate.allDay),
                                                    details: interviewCandidate.details,
                                                    interviewers: interviewCandidate.interviewers,
                                                    application_id: effectiveApplicationId,
                                                    status: 'scheduled',
                                                    source: 'email_auto',
                                                    external_uid: interviewCandidate.externalUid,
                                                    source_email_message_id: messageId,
                                                };
                                                const createdEv = await eventsService.createEvent(userId, eventPayload, supabase);
                                                if (createdEv) {
                                                    autoInterviewsUsed++;
                                                    existingEvents.push(createdEv);
                                                    logger.info({ userId, eventId: createdEv.id, applicationId: effectiveApplicationId, company: targetCompany }, '[MAIL POLLER] Auto-created interview event');

                                                    const whenStr = formatInterviewWhen(createdEv.date, userTimezone, createdEv.allDay);
                                                    const intStr = interviewCandidate.interviewers.length > 0
                                                        ? ` with ${interviewCandidate.interviewers.slice(0, 3).join(', ')}`
                                                        : '';
                                                    const statusSuffix = statusChangedMeta
                                                        ? ` Status updated to "${statusChangedMeta.new_status}".`
                                                        : '';

                                                    await notificationsService.createNotification({
                                                        user_id: userId,
                                                        type: 'email_interview_added',
                                                        title: `Interview Added: ${targetCompany} — ${createdEv.title}`,
                                                        body: `Scheduled for ${whenStr}${intStr} based on email from ${from}.${statusSuffix}`,
                                                        read: false,
                                                        application_id: effectiveApplicationId,
                                                        reverted: false,
                                                        metadata: {
                                                            event_id: createdEv.id,
                                                            event_title: createdEv.title,
                                                            event_date: createdEv.date,
                                                            company: targetCompany,
                                                            role_id: targetRole,
                                                            interviewers: interviewCandidate.interviewers,
                                                            external_uid: interviewCandidate.externalUid,
                                                            extraction_source: interviewCandidate.extractionSource,
                                                            event_snapshot: eventPayload,
                                                            status_changed: statusChangedMeta,
                                                            from_address: from,
                                                            subject: subject.substring(0, 120),
                                                            message_id: messageId,
                                                            reverted: false,
                                                        },
                                                    }, supabase);
                                                    interviewNotifEmitted = true;
                                                }
                                            } catch (evErr) {
                                                logger.error({ userId, applicationId: effectiveApplicationId, err: evErr.message }, '[MAIL POLLER] Failed to auto-create interview event');
                                            }
                                        } else if (matchResult.outcome === 'update' || matchResult.outcome === 'cancel') {
                                            interviewHandledThisEmail = true;
                                            try {
                                                interviewNotifEmitted = await applyInterviewUpdateOrCancel(
                                                    matchResult,
                                                    interviewCandidate,
                                                    effectiveApplicationId,
                                                    targetCompany,
                                                    targetRole
                                                );
                                                if (interviewNotifEmitted) autoInterviewsUsed++;
                                            } catch (evErr) {
                                                logger.error({ userId, applicationId: effectiveApplicationId, err: evErr.message }, '[MAIL POLLER] Failed to auto-update/cancel interview event');
                                            }
                                        } else if (matchResult.outcome === 'duplicate' || matchResult.outcome === 'suppressed' || matchResult.outcome === 'noop') {
                                            interviewHandledThisEmail = true;
                                            if (matchResult.outcome === 'duplicate') {
                                                logger.debug({ userId, applicationId: effectiveApplicationId, reason: matchResult.reason }, '[MAIL POLLER] Skipping duplicate interview event');
                                            }
                                        }
                                    }
                                }
                            }

                            // Step C: Emit standard email_sync notification when status changed without an interview notification
                            if (statusChangedMeta && !interviewNotifEmitted) {
                                const statusLabels = {
                                    Interviewing: 'Interview Scheduled',
                                    Rejected: 'Application Rejected',
                                    Offer: 'Offer Received',
                                    Assessment: 'Assessment Requested',
                                    Screening: 'Screening Scheduled',
                                };
                                const label = statusLabels[statusChangedMeta.new_status] || statusChangedMeta.new_status;
                                const company = result.matchedCompany || 'Unknown Company';
                                const role = result.matchedRole ? ` — ${result.matchedRole}` : '';

                                await notificationsService.createNotification({
                                    user_id: userId,
                                    type: 'email_sync',
                                    title: `${label}: ${company}${role}`,
                                    body: `Status updated to "${statusChangedMeta.new_status}" based on email from ${from}. Subject: "${subject.substring(0, 100)}"`,
                                    read: false,
                                    application_id: result.applicationId,
                                    reverted: false,
                                    metadata: {
                                        previous_status: statusChangedMeta.previous_status,
                                        previous_date: statusChangedMeta.previous_date,
                                        new_status: statusChangedMeta.new_status,
                                        classified_status: statusChangedMeta.new_status,
                                        from_address: from,
                                        subject: subject.substring(0, 100),
                                        event_date: statusChangedMeta.event_date,
                                        reverted: false
                                    }
                                }, supabase);
                            }
                        }
                    } else if (
                        effectiveApplicationId &&
                        result.ambiguous &&
                        result.confidence >= AUTO_UPDATE_THRESHOLD &&
                        autoCreateInterviews &&
                        Array.isArray(result.ambiguousCandidates) &&
                        result.ambiguousCandidates.length >= 2
                    ) {
                        // ── Ambiguous multi-application match: let user choose instead of guessing ──
                        const hasPossibleInterviewData =
                            Boolean(icsEvent && !icsEvent.rejectedReason) ||
                            ['interviewing', 'screening'].includes(normalizedClassifiedStatus);

                        if (hasPossibleInterviewData) {
                            const candidateName = await getCandidateName();
                            const targetCompany = result.matchedCompany || result.ambiguousCandidates[0]?.company || '';
                            const interviewCandidate = extractInterviewCandidate(
                                {
                                    subject,
                                    bodyText: classifyBodySnippet,
                                    icsEvent,
                                    classifiedStatus: result.classifiedStatus,
                                    matchedCompany: targetCompany,
                                },
                                {
                                    userEmail: settings.smtp_email || '',
                                    candidateName,
                                    timezone: userTimezone,
                                }
                            );

                            const passesFirstSyncWindow =
                                !isFirstSync ||
                                !interviewCandidate ||
                                Date.parse(interviewCandidate.date) >= firstSyncDiscoveryCutoffMs;

                            if (interviewCandidate && passesFirstSyncWindow) {
                                const existingEvents = await getExistingEvents();
                                const suppressedUids = await getSuppressedExternalUids();
                                const candidateAppIds = result.ambiguousCandidates.map((c) => c.id);

                                const matchResult = matchExistingInterview(interviewCandidate, existingEvents, {
                                    applicationIds: candidateAppIds,
                                    company: targetCompany,
                                    timezone: userTimezone,
                                    suppressedExternalUids: suppressedUids,
                                });

                                // If user already linked this external_uid earlier, route updates/cancels directly
                                interviewHandledThisEmail = true;
                                if (
                                    (matchResult.outcome === 'update' || matchResult.outcome === 'cancel') &&
                                    autoInterviewsUsed < MAX_AUTO_INTERVIEWS_PER_POLL
                                ) {
                                    try {
                                        const linkedApp = allApplications.find((a) => a.id === matchResult.event?.application_id);
                                        const updated = await applyInterviewUpdateOrCancel(
                                            matchResult,
                                            interviewCandidate,
                                            linkedApp?.id || matchResult.event?.application_id || null,
                                            linkedApp?.company || targetCompany,
                                            linkedApp?.role_id || ''
                                        );
                                        if (updated) autoInterviewsUsed++;
                                    } catch (evErr) {
                                        logger.error({ userId, company: targetCompany, err: evErr.message }, '[MAIL POLLER] Failed to route ambiguous interview update/cancel');
                                    }
                                } else if (
                                    matchResult.outcome === 'create' &&
                                    interviewSuggestionsUsed < MAX_INTERVIEW_SUGGESTIONS_PER_POLL
                                ) {
                                    const recentIntSuggestions = await getRecentInterviewSuggestions();
                                    if (!isDuplicateInterviewSuggestion(interviewCandidate, recentIntSuggestions, userTimezone)) {
                                        const whenStr = formatInterviewWhen(interviewCandidate.date, userTimezone, interviewCandidate.allDay);
                                        const intStr = interviewCandidate.interviewers.length > 0
                                            ? ` with ${interviewCandidate.interviewers.slice(0, 3).join(', ')}`
                                            : '';
                                        const eventDateIso = resolveEmailEventTimestamp(receivedAt, null);

                                        const suggestionPayload = {
                                            user_id: userId,
                                            type: 'email_interview_suggestion',
                                            title: `Interview Detected: ${targetCompany} — Choose Application`,
                                            body: `"${interviewCandidate.title}" on ${whenStr}${intStr}. Multiple active applications match ${targetCompany} — pick which one to link.`,
                                            read: false,
                                            application_id: null,
                                            reverted: false,
                                            metadata: {
                                                suggestion_status: 'pending',
                                                company: targetCompany,
                                                timezone: userTimezone,
                                                event_date: eventDateIso,
                                                candidate_applications: result.ambiguousCandidates,
                                                interview_candidate: {
                                                    title: interviewCandidate.title,
                                                    company: targetCompany,
                                                    date: interviewCandidate.date,
                                                    allDay: Boolean(interviewCandidate.allDay),
                                                    details: interviewCandidate.details,
                                                    interviewers: interviewCandidate.interviewers,
                                                    meeting_url: interviewCandidate.meetingUrl || '',
                                                    external_uid: interviewCandidate.externalUid,
                                                    source_email_message_id: messageId,
                                                },
                                                from_address: from,
                                                subject: subject.substring(0, 120),
                                                message_id: messageId,
                                            },
                                        };
                                        const insertedRes = await notificationsService.createNotification(suggestionPayload, supabase);
                                        recentIntSuggestions.push(insertedRes?.data || suggestionPayload);
                                        interviewSuggestionsUsed++;
                                        logger.info({ userId, company: targetCompany, candidateCount: result.ambiguousCandidates.length }, '[MAIL POLLER] Suggested ambiguous interview application match');
                                    }
                                }
                            }
                        }
                    } else if (
                        !effectiveApplicationId &&
                        (autoCreateLinkedIn || suggestMissingApps) &&
                        (!isFirstSync || receivedAt.getTime() >= firstSyncDiscoveryCutoffMs)
                    ) {
                        // ── Unmatched Email Discovery: Track A (LinkedIn Auto-Create) & Track B (Suggestions) ──
                        let handledByTrackA = false;

                        const liCandidate = extractLinkedInConfirmation(emailPayload);
                        if (liCandidate && liCandidate.jobId) {
                            const existingMatch = findMatchingApplication(liCandidate, allApplications);
                            if (existingMatch) {
                                // Already exists (e.g. manually added with edited fields/date/link) — bind log silently
                                logEntry.application_id = existingMatch.app.id;
                                logEntry.matched_company = existingMatch.app.company;
                                logEntry.matched_role = existingMatch.app.role_id || existingMatch.app.position || null;
                                logEntry.confidence_score = Math.min(1, existingMatch.score);
                                handledByTrackA = true;
                            } else if (autoCreateLinkedIn) {
                                handledByTrackA = true;
                                let scrapedJob = null;
                                if (autoScrapesUsed < MAX_AUTO_SCRAPES_PER_POLL) {
                                    if (autoScrapesUsed > 0 && AUTO_SCRAPE_PACE_MS > 0) {
                                        await new Promise((r) => setTimeout(r, AUTO_SCRAPE_PACE_MS));
                                    }
                                    autoScrapesUsed++;
                                    try {
                                        const scraped = await scraperUtil.scrapeJobPage(liCandidate.link);
                                        if (scraped?.job) scrapedJob = scraped.job;
                                    } catch (scrapeErr) {
                                        logger.warn({ userId, jobId: liCandidate.jobId, err: scrapeErr.message }, '[MAIL POLLER] LinkedIn scrape fallback');
                                    }
                                }

                                const finalCompany = (scrapedJob?.company || liCandidate.company || '').trim();
                                const finalRole = (scrapedJob?.roleTitle || liCandidate.roleTitle || '').trim();
                                const finalLocation = (scrapedJob?.location || liCandidate.location || '').trim();
                                const finalDescription = (scrapedJob?.description || '').trim();

                                // Layer 4 post-scrape duplicate check using scraped JD content
                                const postScrapeMatch = finalDescription
                                    ? findMatchingApplication(
                                        { ...liCandidate, company: finalCompany, roleTitle: finalRole, description: finalDescription },
                                        allApplications
                                    )
                                    : null;

                                if (postScrapeMatch) {
                                    logEntry.application_id = postScrapeMatch.app.id;
                                    logEntry.matched_company = postScrapeMatch.app.company;
                                    logEntry.matched_role = postScrapeMatch.app.role_id || postScrapeMatch.app.position || null;
                                    logEntry.confidence_score = Math.min(1, postScrapeMatch.score);
                                } else if (finalCompany && finalRole) {
                                    try {
                                        const fitContext = finalDescription ? await getUserFitContext() : null;
                                        const createdApp = await applicationsService.createApplication(userId, {
                                            company: finalCompany,
                                            role_id: finalRole,
                                            location: finalLocation,
                                            link: liCandidate.link,
                                            info: finalDescription,
                                            date: receivedAt.toISOString(),
                                            status: 'Applied',
                                            stage: '',
                                        }, supabase, fitContext ? { fitContext } : undefined);

                                        if (createdApp) {
                                            logEntry.application_id = createdApp.id;
                                            logEntry.matched_company = createdApp.company;
                                            logEntry.matched_role = createdApp.role_id || finalRole;
                                            logEntry.confidence_score = 1.0;

                                            if (!createdApp._wasDeduplicated) {
                                                // Append to in-memory applications so same-batch ATS/viewed/rejected emails match immediately
                                                allApplications.push(createdApp);
                                                logger.info({ userId, applicationId: createdApp.id, company: finalCompany, role: finalRole }, '[MAIL POLLER] Auto-created LinkedIn application');

                                                await notificationsService.createNotification({
                                                    user_id: userId,
                                                    type: 'email_app_created',
                                                    title: `Application Added: ${finalCompany} — ${finalRole}`,
                                                    body: `Added with status "Applied" based on email from ${from}. Subject: "${subject.substring(0, 100)}"`,
                                                    read: false,
                                                    application_id: createdApp.id,
                                                    reverted: false,
                                                    metadata: {
                                                        source: 'linkedin_email',
                                                        job_id: liCandidate.jobId,
                                                        company: finalCompany,
                                                        role_id: finalRole,
                                                        location: finalLocation,
                                                        link: liCandidate.link,
                                                        date: receivedAt.toISOString(),
                                                        scrape_succeeded: Boolean(scrapedJob),
                                                        fit_score_deterministic: createdApp.fit_score_deterministic ?? null,
                                                        from_address: from,
                                                        subject: subject.substring(0, 120),
                                                        message_id: messageId,
                                                        reverted: false,
                                                    },
                                                }, supabase);
                                            }
                                        }
                                    } catch (createErr) {
                                        logger.error({ userId, company: finalCompany, err: createErr.message }, '[MAIL POLLER] Failed to auto-create LinkedIn application');
                                    }
                                }
                            }
                        }

                        if (!handledByTrackA && suggestMissingApps) {
                            const genericCandidate = extractGenericApplicationCandidate(emailPayload, result);
                            if (genericCandidate) {
                                const existingMatch = findMatchingApplication(genericCandidate, allApplications);
                                if (existingMatch) {
                                    logEntry.application_id = existingMatch.app.id;
                                    logEntry.matched_company = existingMatch.app.company;
                                    logEntry.matched_role = existingMatch.app.role_id || existingMatch.app.position || null;
                                    logEntry.confidence_score = Math.min(1, existingMatch.score);
                                } else {
                                    const recent = await getRecentSuggestions();
                                    if (!isDuplicateSuggestion(genericCandidate, recent, 14)) {
                                        const roleSuffix = genericCandidate.roleTitle ? ` — ${genericCandidate.roleTitle}` : '';
                                        const statusPhrase = genericCandidate.detectedStatus === 'Applied'
                                            ? 'an application confirmation'
                                            : `a "${genericCandidate.detectedStatus}" email`;
                                        const suggestionNotif = {
                                            user_id: userId,
                                            type: 'email_app_suggestion',
                                            title: `Missing Application? ${genericCandidate.company}${roleSuffix}`,
                                            body: `Detected ${statusPhrase} from ${from}, but no matching application was found in JobPilot.`,
                                            read: false,
                                            application_id: null,
                                            reverted: false,
                                            metadata: {
                                                suggestion_status: 'pending',
                                                company: genericCandidate.company,
                                                role_id: genericCandidate.roleTitle || '',
                                                location: genericCandidate.location || '',
                                                link: genericCandidate.link || '',
                                                job_id: genericCandidate.jobId || null,
                                                date: receivedAt.toISOString(),
                                                status: genericCandidate.suggestedStatus || 'Applied',
                                                detected_status: genericCandidate.detectedStatus || 'Applied',
                                                from_address: from,
                                                subject: subject.substring(0, 120),
                                                message_id: messageId,
                                            },
                                        };
                                        const insertedRes = await notificationsService.createNotification(suggestionNotif, supabase);
                                        recent.push(insertedRes?.data || suggestionNotif);
                                        logger.info({ userId, company: genericCandidate.company, role: genericCandidate.roleTitle || null, detectedStatus: genericCandidate.detectedStatus }, '[MAIL POLLER] Suggested missing application');
                                    }
                                }
                            }
                        }
                    }

                    // ── Non-interview calendar event suggestion (workshops, meetups, tickets, timed assessments) ──
                    if (
                        !interviewHandledThisEmail &&
                        suggestCalendarEvents &&
                        eventSuggestionsUsed < MAX_EVENT_SUGGESTIONS_PER_POLL
                    ) {
                        const eventCandidate = extractNonInterviewEventCandidate(
                            {
                                from,
                                subject,
                                bodyText: classifyBodySnippet,
                                icsEvent,
                                classifiedStatus: result.classifiedStatus,
                                matchedCompany: result.matchedCompany || '',
                            },
                            { timezone: userTimezone }
                        );

                        if (eventCandidate) {
                            const existingEvents = await getExistingEvents();
                            const suppressedUids = await getSuppressedExternalUids();
                            const recentEvSuggestions = await getRecentEventSuggestions();

                            const isSuppressed = Boolean(eventCandidate.externalUid && suppressedUids.has(eventCandidate.externalUid));
                            const isDupEvent = isDuplicateCalendarEvent(eventCandidate, existingEvents, userTimezone);
                            const isDupSuggestion = isDuplicateEventSuggestion(eventCandidate, recentEvSuggestions, userTimezone);

                            if (!isSuppressed && !isDupEvent && !isDupSuggestion) {
                                const whenStr = formatInterviewWhen(eventCandidate.date, userTimezone, eventCandidate.allDay);
                                const locSnippet = eventCandidate.location ? ` · ${eventCandidate.location.slice(0, 80)}` : '';
                                const evSuggestionPayload = {
                                    user_id: userId,
                                    type: 'email_event_suggestion',
                                    title: `Add Event to Calendar? ${eventCandidate.title}`,
                                    body: `${whenStr}${locSnippet} (from ${from}).`,
                                    read: false,
                                    application_id: null,
                                    reverted: false,
                                    metadata: {
                                        suggestion_status: 'pending',
                                        timezone: userTimezone,
                                        event_candidate: {
                                            title: eventCandidate.title,
                                            date: eventCandidate.date,
                                            allDay: Boolean(eventCandidate.allDay),
                                            type: 'generic',
                                            details: eventCandidate.details,
                                            location: eventCandidate.location || '',
                                            meeting_url: eventCandidate.meetingUrl || '',
                                            external_uid: eventCandidate.externalUid,
                                            source_email_message_id: messageId,
                                        },
                                        extraction_source: eventCandidate.extractionSource,
                                        from_address: from,
                                        subject: subject.substring(0, 120),
                                        message_id: messageId,
                                    },
                                };
                                const insertedRes = await notificationsService.createNotification(evSuggestionPayload, supabase);
                                recentEvSuggestions.push(insertedRes?.data || evSuggestionPayload);
                                eventSuggestionsUsed++;
                                logger.info({ userId, title: eventCandidate.title, extractionSource: eventCandidate.extractionSource }, '[MAIL POLLER] Suggested non-interview calendar event');
                            }
                        }
                    }

                    logsToInsert.push(logEntry);

                    trackUid();

                    if (logsToInsert.length >= LOG_FLUSH_BATCH_SIZE) {
                        await flushLogs();
                    }
                } catch (parseErr) {
                    logger.error({ userId, uid: msg.uid, err: parseErr.message }, '[MAIL POLLER] Failed to parse message');
                }
            };

            if (typeof searchCriteria === 'object') {
                // Date-based search for first run (bounded to MAX_FIRST_SYNC_MESSAGES)
                for await (const msg of client.fetch(
                    { since: searchCriteria.since },
                    { uid: true, size: true, envelope: true, source: true },
                    { uid: true }
                )) {
                    fetchedCount++;
                    await processMessage(msg);
                    if (fetchedCount >= MAX_FIRST_SYNC_MESSAGES) {
                        logger.info({ userId, maxFirstSyncMessages: MAX_FIRST_SYNC_MESSAGES }, '[MAIL POLLER] Hit first-sync message cap');
                        break;
                    }
                }
            } else {
                // UID-based search for subsequent runs
                try {
                    for await (const msg of client.fetch(
                        searchCriteria,
                        { uid: true, size: true, envelope: true, source: true },
                        { uid: true }
                    )) {
                        if (settings.smtp_last_uid && msg.uid <= parseInt(settings.smtp_last_uid)) {
                            continue;
                        }
                        fetchedCount++;
                        await processMessage(msg);
                    }
                } catch (fetchErr) {
                    // If UID range is invalid (no new messages), that's fine
                    if (!fetchErr.message?.includes('Nothing to fetch')) {
                        throw fetchErr;
                    }
                }
            }

            await flushLogs();
            logger.info({ userId, fetchedCount, skippedOversized }, '[MAIL POLLER] Poll finished for user');
        } finally {
            lock.release();
        }

        await client.logout();
    } catch (err) {
        logger.error({ userId, err: err.message }, '[MAIL POLLER] IMAP connection failed');
        throw err;
    }

    // Update polling timestamp and last UID
    await updatePolledTimestamp(userId, newLastUid);
}

/**
 * Update the user's last polled timestamp and UID cursor.
 */
async function updatePolledTimestamp(userId, lastUid) {
    await settingsRepo.updateSmtpPollState(
        userId,
        { lastPolledAt: new Date().toISOString(), lastUid },
        supabase
    );
}

/**
 * Test an IMAP connection with given credentials. Returns { success, error }.
 */
async function testImapConnection({ host, port, email, password }) {
    const client = new ImapFlow({
        host,
        port: port || 993,
        secure: true,
        auth: { user: email, pass: password },
        logger: false,
    });

    try {
        await client.connect();
        await client.logout();
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

module.exports = {
    pollAllUsers,
    pollUserInbox,
    testImapConnection,
    runWithConcurrency,
    stripHtmlToText,
    extractBodyText,
    resolveEmailEventTimestamp,
    MAX_MESSAGE_BYTES,
    MAX_FIRST_SYNC_MESSAGES,
    MAX_AUTO_SCRAPES_PER_POLL,
    MAX_AUTO_INTERVIEWS_PER_POLL,
    MAX_INTERVIEW_SUGGESTIONS_PER_POLL,
    MAX_EVENT_SUGGESTIONS_PER_POLL,
    FIRST_SYNC_DISCOVERY_DAYS,
    formatInterviewWhen,
};
