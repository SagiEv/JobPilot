const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { decrypt } = require('../utils/encryption');
const { adminSupabase: supabase } = require('../supabaseClient');
const { classifyEmail } = require('./emailClassifier.service');
const emailLogsRepo = require('../repositories/emailLogs.repository');
const applicationRepo = require('../repositories/applications.repository');
const applicationsService = require('./applications.service');
const fitAnalysisService = require('./fitAnalysis.service');
const notificationsRepo = require('../repositories/notifications.repository');
const scraperUtil = require('../utils/scraper.util');
const {
    extractLinkedInJobId,
    extractDirectJobUrl,
    extractLinkedInConfirmation,
    extractGenericApplicationCandidate,
    isFreshApplicationConfirmation,
} = require('../utils/emailApplicationExtractor.util');
const {
    findMatchingApplication,
    isDuplicateSuggestion,
    isStaleOrTerminalForFreshConfirmation,
} = require('../utils/applicationMatcher.util');

const AUTO_UPDATE_THRESHOLD = 0.7;
const MAX_BODY_SNIPPET = 3000;
const MIN_PLAIN_TEXT_LEN = 80;
const IMAP_POLL_CONCURRENCY = Math.max(1, Number(process.env.IMAP_POLL_CONCURRENCY) || 4);
const MAX_MESSAGE_BYTES = Math.max(256 * 1024, Number(process.env.IMAP_MAX_MESSAGE_BYTES) || 2 * 1024 * 1024);
const MAX_FIRST_SYNC_MESSAGES = Math.max(10, Number(process.env.IMAP_MAX_FIRST_SYNC_MESSAGES) || 150);
const MAX_AUTO_SCRAPES_PER_POLL = Math.max(1, Number(process.env.IMAP_MAX_AUTO_SCRAPES_PER_POLL) || 10);
const FIRST_SYNC_DISCOVERY_DAYS = Math.max(1, Number(process.env.IMAP_FIRST_SYNC_DISCOVERY_DAYS) || 14);
const AUTO_SCRAPE_PACE_MS = process.env.NODE_ENV === 'test' ? 0 : 500;
const LOG_FLUSH_BATCH_SIZE = 25;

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

/**
 * Bounded async worker pool to process items concurrently without unbounded socket/RAM growth.
 */
async function runWithConcurrency(items, concurrency, workerFn) {
    if (!Array.isArray(items) || items.length === 0) return;
    const limit = Math.max(1, Math.min(concurrency, items.length));
    let cursor = 0;

    const runWorker = async () => {
        while (cursor < items.length) {
            const idx = cursor++;
            await workerFn(items[idx], idx);
        }
    };

    await Promise.all(Array.from({ length: limit }, () => runWorker()));
}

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
    let { data: users, error } = await supabase
        .from('app_settings')
        .select('user_id, smtp_email, smtp_host, smtp_port, smtp_password_encrypted, smtp_last_uid, smtp_poll_interval_min, smtp_last_polled_at, smtp_auto_create_linkedin, smtp_suggest_missing_apps')
        .eq('smtp_enabled', true)
        .not('smtp_email', 'is', null)
        .not('smtp_password_encrypted', 'is', null);

    // Graceful fallback if optional columns have not been migrated yet
    if (error && (error.code === '42703' || String(error.message || '').includes('smtp_auto_create_linkedin') || String(error.message || '').includes('smtp_suggest_missing_apps'))) {
        ({ data: users, error } = await supabase
            .from('app_settings')
            .select('user_id, smtp_email, smtp_host, smtp_port, smtp_password_encrypted, smtp_last_uid, smtp_poll_interval_min, smtp_last_polled_at')
            .eq('smtp_enabled', true)
            .not('smtp_email', 'is', null)
            .not('smtp_password_encrypted', 'is', null));
    }

    if (error) {
        console.error('[MAIL POLLER] Failed to fetch users:', error.message);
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
            const { data: current } = await supabase
                .from('app_settings')
                .select('smtp_last_polled_at, smtp_poll_interval_min')
                .eq('user_id', userSettings.user_id)
                .single();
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
            console.error(`[MAIL POLLER] Error polling user ${userSettings.user_id}:`, err.message);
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
        console.error(`[MAIL POLLER] Failed to decrypt password for user ${userId}`);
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
            const { data: fetchedApplications } = await applicationRepo.findAll(userId, supabase);
            const allApplications = Array.isArray(fetchedApplications)
                ? fetchedApplications.map((app) => ({ ...app }))
                : [];

            if (allApplications.length === 0 && !autoCreateLinkedIn && !suggestMissingApps) {
                console.log(`[MAIL POLLER] User ${userId} has no applications and discovery is disabled, skipping`);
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
                if (typeof notificationsRepo.findRecentByType === 'function') {
                    const res = await notificationsRepo.findRecentByType(userId, 'email_app_suggestion', 14, supabase);
                    recentSuggestions = Array.isArray(res?.data) ? [...res.data] : [];
                } else {
                    recentSuggestions = [];
                }
                return recentSuggestions;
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
                    console.error(`[MAIL POLLER] Failed to insert email logs:`, insertError.message);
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
                        console.log(`[MAIL POLLER] Skipping already processed message ${messageId}`);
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

                    // Classify against user's applications
                    const result = classifyEmail(
                        { from, subject, bodySnippet: bodyText },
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
                    // to a previously Rejected company) being silently swallowed by a stale match.
                    const emailPayload = { from, subject, bodyText, rawHtml, receivedAt };
                    let effectiveApplicationId = result.applicationId;
                    if (effectiveApplicationId && isFreshApplicationConfirmation(emailPayload, result)) {
                        const matchedApp = allApplications.find((a) => a.id === effectiveApplicationId);
                        const liLink = extractLinkedInJobId(bodyText) || extractLinkedInJobId(rawHtml);
                        const directLink = liLink?.canonicalUrl || extractDirectJobUrl(`${bodyText}\n${rawHtml}`);
                        if (
                            matchedApp &&
                            isStaleOrTerminalForFreshConfirmation(matchedApp, receivedAt, {
                                jobId: liLink?.jobId || null,
                                link: directLink,
                            })
                        ) {
                            console.log(
                                `[MAIL POLLER] Unbinding fresh confirmation from stale/terminal app ${matchedApp.id} (${matchedApp.company}, status: ${matchedApp.status}, date: ${matchedApp.date}) so discovery can run`
                            );
                            effectiveApplicationId = null;
                            logEntry.application_id = null;
                            logEntry.matched_company = null;
                            logEntry.matched_role = null;
                            logEntry.confidence_score = 0;
                        }
                    }

                    // Auto-update application status if confidence is high enough and match is unambiguous
                    const normalizedClassifiedStatus = String(result.classifiedStatus || '').toLowerCase();
                    if (
                        effectiveApplicationId &&
                        !result.ambiguous &&
                        result.confidence >= AUTO_UPDATE_THRESHOLD &&
                        !SILENT_STATUSES.has(normalizedClassifiedStatus)
                    ) {
                        const currentApp = allApplications.find(a => a.id === effectiveApplicationId);
                        const currentStatus = currentApp?.status || 'Applied';
                        const normalizedCurrentStatus = String(currentStatus).toLowerCase();
                        const currentDate = currentApp?.date || null;

                        // Guard 1: Never overwrite a terminal status (case-insensitive for legacy rows)
                        if (TERMINAL_STATUSES.has(normalizedCurrentStatus)) {
                            console.log(`[MAIL POLLER] Skipping auto-update for app ${result.applicationId}: current status "${currentStatus}" is terminal`);
                        // Guard 2: Only allow valid status progressions
                        } else if (
                            STATUS_TRANSITIONS[normalizedCurrentStatus] &&
                            !STATUS_TRANSITIONS[normalizedCurrentStatus].has(normalizedClassifiedStatus)
                        ) {
                            console.log(`[MAIL POLLER] Skipping auto-update for app ${result.applicationId}: transition "${currentStatus}" → "${result.classifiedStatus}" is not allowed`);
                        } else {
                            const eventDateIso = resolveEmailEventTimestamp(receivedAt, currentApp);
                            await applicationsService.updateApplication(userId, result.applicationId, {
                                status: result.classifiedStatus,
                                event_date: eventDateIso,
                                notes: `Status auto-updated based on email from ${from}.`
                            }, supabase);
                            if (currentApp) {
                                currentApp.status = result.classifiedStatus;
                            }
                            console.log(`[MAIL POLLER] Auto-updated application ${result.applicationId} → ${result.classifiedStatus} (confidence: ${result.confidence.toFixed(2)})`);

                            // Create in-app notification
                            const statusLabels = {
                                Interviewing: 'Interview Scheduled',
                                Rejected: 'Application Rejected',
                                Offer: 'Offer Received',
                                Assessment: 'Assessment Requested',
                                Screening: 'Screening Scheduled',
                            };
                            const label = statusLabels[result.classifiedStatus] || result.classifiedStatus;
                            const company = result.matchedCompany || 'Unknown Company';
                            const role = result.matchedRole ? ` — ${result.matchedRole}` : '';

                            await notificationsRepo.insert({
                                user_id: userId,
                                type: 'email_sync',
                                title: `${label}: ${company}${role}`,
                                body: `Status updated to "${result.classifiedStatus}" based on email from ${from}. Subject: "${subject.substring(0, 100)}"`,
                                read: false,
                                application_id: result.applicationId,
                                reverted: false,
                                metadata: {
                                    previous_status: currentStatus,
                                    previous_date: currentDate,
                                    new_status: result.classifiedStatus,
                                    classified_status: result.classifiedStatus,
                                    from_address: from,
                                    subject: subject.substring(0, 100),
                                    event_date: eventDateIso,
                                    reverted: false
                                }
                            }, supabase);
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
                                        console.log(`[MAIL POLLER] LinkedIn scrape fallback for job ${liCandidate.jobId}: ${scrapeErr.message}`);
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
                                                console.log(`[MAIL POLLER] Auto-created LinkedIn application ${createdApp.id}: ${finalCompany} — ${finalRole}`);

                                                await notificationsRepo.insert({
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
                                        console.error(`[MAIL POLLER] Failed to auto-create LinkedIn application (${finalCompany}):`, createErr.message);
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
                                        const insertedRes = await notificationsRepo.insert(suggestionNotif, supabase);
                                        recent.push(insertedRes?.data || suggestionNotif);
                                        console.log(`[MAIL POLLER] Suggested missing application: ${genericCandidate.company}${roleSuffix} (${genericCandidate.detectedStatus})`);
                                    }
                                }
                            }
                        }
                    }

                    logsToInsert.push(logEntry);

                    trackUid();

                    if (logsToInsert.length >= LOG_FLUSH_BATCH_SIZE) {
                        await flushLogs();
                    }
                } catch (parseErr) {
                    console.error(`[MAIL POLLER] Failed to parse message UID ${msg.uid}:`, parseErr.message);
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
                        console.log(`[MAIL POLLER] User ${userId}: hit first-sync cap (${MAX_FIRST_SYNC_MESSAGES} messages)`);
                        break;
                    }
                }
            } else {
                // UID-based search for subsequent runs
                try {
                    for await (const msg of client.fetch(
                        searchCriteria,
                        { uid: true, size: true, envelope: true, source: true }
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
            console.log(
                `[MAIL POLLER] User ${userId}: fetched ${fetchedCount} new messages` +
                (skippedOversized > 0 ? ` (${skippedOversized} oversized skipped)` : '')
            );
        } finally {
            lock.release();
        }

        await client.logout();
    } catch (err) {
        console.error(`[MAIL POLLER] IMAP connection failed for user ${userId}:`, err.message);
        throw err;
    }

    // Update polling timestamp and last UID
    await updatePolledTimestamp(userId, newLastUid);
}

/**
 * Update the user's last polled timestamp and UID cursor.
 */
async function updatePolledTimestamp(userId, lastUid) {
    const updateData = { smtp_last_polled_at: new Date().toISOString() };
    if (lastUid) updateData.smtp_last_uid = lastUid;

    await supabase
        .from('app_settings')
        .update(updateData)
        .eq('user_id', userId);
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
    FIRST_SYNC_DISCOVERY_DAYS,
};
