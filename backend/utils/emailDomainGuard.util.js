'use strict';

const dns = require('dns').promises;
const AppError = require('./AppError');
const logger = require('./logger');

const DEFAULT_DNS_TIMEOUT_MS = 2000;
const VALID_CACHE_TTL_MS = 10 * 60 * 1000;
const INVALID_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

// RFC 2606 / unroutable / unmistakable test domains that always bounce
const RESERVED_DOMAINS = new Set([
    'example.com',
    'example.net',
    'example.org',
    'example.edu',
    'test.com',
    'test.net',
    'test.org',
    'invalid.com',
    'fake.com',
    'asdf.com',
    'localhost',
    'localhost.localdomain',
    'localdomain',
]);

const RESERVED_TLDS = new Set([
    'test',
    'example',
    'invalid',
    'localhost',
    'local',
    'internal',
    'arpa',
]);

// High-confidence disposable / throwaway inbox domains (zero overlap with real providers)
const DISPOSABLE_DOMAINS = new Set([
    'mailinator.com',
    'mailinator2.com',
    'maildrop.cc',
    'guerrillamail.com',
    'guerrillamail.net',
    'guerrillamail.org',
    'guerrillamail.biz',
    'guerrillamail.de',
    'guerrillamailblock.com',
    'sharklasers.com',
    'grr.la',
    'pokemail.net',
    'spam4.me',
    '10minutemail.com',
    '10minutemail.net',
    '10minemail.com',
    'tempmail.com',
    'temp-mail.org',
    'temp-mail.io',
    'tempmail.net',
    'tempmailo.com',
    'yopmail.com',
    'yopmail.fr',
    'yopmail.net',
    'cool.fr.nf',
    'jetable.org',
    'trashmail.com',
    'trashmail.net',
    'trashmail.me',
    'trashmail.de',
    'dispostable.com',
    'getnada.com',
    'nada.email',
    'mohmal.com',
    'throwawaymail.com',
    'fakeinbox.com',
    'mailnesia.com',
    'mintemail.com',
    'mytemp.email',
    'emailondeck.com',
    'burnermail.io',
    'inboxkitten.com',
    'moakt.com',
    'disposablemail.com',
    'harakirimail.com',
    'mailcatch.com',
    'discard.email',
    'dropmail.me',
    'tempail.com',
    'tmpmail.org',
    'tmpmail.net',
]);

const DEFINITIVE_MISSING_DNS_CODES = new Set(['ENOTFOUND', 'ENODATA']);
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const dnsCache = new Map();

const clearDnsCache = () => {
    dnsCache.clear();
};

const getCachedDecision = (domain) => {
    const entry = dnsCache.get(domain);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
        dnsCache.delete(domain);
        return null;
    }
    return entry.result;
};

const setCachedDecision = (domain, result) => {
    if (dnsCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = dnsCache.keys().next().value;
        if (oldestKey !== undefined) {
            dnsCache.delete(oldestKey);
        }
    }
    const ttl = result.deliverable ? VALID_CACHE_TTL_MS : INVALID_CACHE_TTL_MS;
    dnsCache.set(domain, { result, expiresAt: Date.now() + ttl });
};

const extractEmailDomain = (email) => {
    const cleaned = String(email || '').trim().toLowerCase();
    const atIndex = cleaned.lastIndexOf('@');
    if (atIndex <= 0 || atIndex === cleaned.length - 1) {
        return null;
    }
    const rawDomain = cleaned.slice(atIndex + 1).replace(/\.+$/, '');
    if (!rawDomain || rawDomain.length > 253 || !rawDomain.includes('.')) {
        return null;
    }
    const labels = rawDomain.split('.');
    if (labels.some((label) => !DOMAIN_LABEL_RE.test(label))) {
        return null;
    }
    return rawDomain;
};

const matchesDomainSet = (domain, domainSet) => {
    if (domainSet.has(domain)) return true;
    const parts = domain.split('.');
    for (let i = 1; i < parts.length - 1; i += 1) {
        const parent = parts.slice(i).join('.');
        if (domainSet.has(parent)) return true;
    }
    return false;
};

const isReservedDomain = (domain) => {
    if (!domain) return true;
    if (matchesDomainSet(domain, RESERVED_DOMAINS)) return true;
    const tld = domain.slice(domain.lastIndexOf('.') + 1);
    return RESERVED_TLDS.has(tld);
};

const isDisposableDomain = (domain) => {
    if (!domain) return false;
    return matchesDomainSet(domain, DISPOSABLE_DOMAINS);
};

const withTimeout = (promise, timeoutMs) => {
    let timerId;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            const err = new Error('DNS lookup timed out');
            err.code = 'ETIMEOUT';
            reject(err);
        }, timeoutMs);
        if (typeof timerId.unref === 'function') {
            timerId.unref();
        }
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
        clearTimeout(timerId);
    });
};

const checkAddressFallback = async (domain, dnsResolver, timeoutMs) => {
    const lookups = [];
    if (typeof dnsResolver.resolve4 === 'function') {
        lookups.push(withTimeout(dnsResolver.resolve4(domain), timeoutMs));
    }
    if (typeof dnsResolver.resolve6 === 'function') {
        lookups.push(withTimeout(dnsResolver.resolve6(domain), timeoutMs));
    }
    if (lookups.length === 0) {
        return { deliverable: false, reason: 'NO_MAIL_RECORDS' };
    }

    const settled = await Promise.allSettled(lookups);
    const hasAddress = settled.some(
        (item) => item.status === 'fulfilled' && Array.isArray(item.value) && item.value.length > 0
    );
    if (hasAddress) {
        return { deliverable: true, reason: 'ADDRESS_FALLBACK' };
    }

    const hadTransientError = settled.some(
        (item) => item.status === 'rejected' && !DEFINITIVE_MISSING_DNS_CODES.has(item.reason?.code)
    );
    if (hadTransientError) {
        return { deliverable: true, transient: true, reason: 'DNS_TRANSIENT_ERROR' };
    }

    return { deliverable: false, reason: 'NO_MAIL_RECORDS' };
};

const checkDomainMailRecords = async (
    domain,
    { dnsResolver = dns, timeoutMs = DEFAULT_DNS_TIMEOUT_MS, useCache = true } = {}
) => {
    if (useCache) {
        const cached = getCachedDecision(domain);
        if (cached) return cached;
    }

    let result;
    try {
        const mxRecords = await withTimeout(dnsResolver.resolveMx(domain), timeoutMs);
        if (Array.isArray(mxRecords) && mxRecords.length > 0) {
            // RFC 7505 Null MX (0 ".") explicitly signals the domain accepts no mail
            const hasValidExchange = mxRecords.some((rec) => {
                const exchange = String(rec?.exchange || '').trim().replace(/\.+$/, '');
                return exchange.length > 0;
            });
            result = hasValidExchange
                ? { deliverable: true, reason: 'MX_FOUND' }
                : { deliverable: false, reason: 'NULL_MX' };
        } else {
            result = await checkAddressFallback(domain, dnsResolver, timeoutMs);
        }
    } catch (err) {
        const code = err?.code;
        if (code === 'ENOTFOUND') {
            result = { deliverable: false, reason: 'DOMAIN_NOT_FOUND' };
        } else if (code === 'ENODATA') {
            result = await checkAddressFallback(domain, dnsResolver, timeoutMs);
        } else {
            logger.warn(
                { domain, code: code || 'UNKNOWN', error: err?.message },
                '[AUTH] DNS MX check transient failure — failing open'
            );
            return { deliverable: true, transient: true, reason: 'DNS_TRANSIENT_ERROR' };
        }
    }

    if (useCache && !result.transient) {
        setCachedDecision(domain, result);
    }

    return result;
};

/**
 * Validates that a signup email domain is not reserved/test, not disposable,
 * and (outside offline test mode) resolves to valid mail DNS records.
 * Throws a 400 AppError on rejection so Supabase/SMTP never dispatches a bouncing email.
 */
const assertDeliverableEmailDomain = async (
    email,
    {
        dnsResolver = dns,
        timeoutMs = DEFAULT_DNS_TIMEOUT_MS,
        skipDnsCheck = process.env.NODE_ENV === 'test' && process.env.ENABLE_EMAIL_DNS_CHECK !== 'true',
        useCache = true,
    } = {}
) => {
    const domain = extractEmailDomain(email);
    if (!domain) {
        throw new AppError('Please enter a valid email address.', 400, 'INVALID_EMAIL_DOMAIN');
    }

    if (isReservedDomain(domain)) {
        throw new AppError(
            'Please use a real email address to create an account.',
            400,
            'INVALID_EMAIL_DOMAIN'
        );
    }

    if (isDisposableDomain(domain)) {
        throw new AppError(
            'Disposable or temporary email addresses are not supported. Please use a permanent email address.',
            400,
            'DISPOSABLE_EMAIL_DOMAIN'
        );
    }

    if (skipDnsCheck) {
        return { domain, deliverable: true, skippedDns: true };
    }

    const dnsResult = await checkDomainMailRecords(domain, { dnsResolver, timeoutMs, useCache });
    if (!dnsResult.deliverable) {
        logger.info({ domain, reason: dnsResult.reason }, '[AUTH] Rejected undeliverable signup email domain');
        throw new AppError(
            'This email domain cannot receive mail. Please check for typos and try again.',
            400,
            'UNDELIVERABLE_EMAIL_DOMAIN'
        );
    }

    return { domain, ...dnsResult };
};

module.exports = {
    assertDeliverableEmailDomain,
    checkDomainMailRecords,
    extractEmailDomain,
    isReservedDomain,
    isDisposableDomain,
    clearDnsCache,
    RESERVED_DOMAINS,
    DISPOSABLE_DOMAINS,
};
