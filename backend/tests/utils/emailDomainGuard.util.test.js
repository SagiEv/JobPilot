'use strict';

const {
    assertDeliverableEmailDomain,
    checkDomainMailRecords,
    extractEmailDomain,
    isReservedDomain,
    isDisposableDomain,
    clearDnsCache,
} = require('../../utils/emailDomainGuard.util');

describe('emailDomainGuard.util', () => {
    beforeEach(() => {
        clearDnsCache();
    });

    describe('extractEmailDomain', () => {
        it('normalizes whitespace, case, and trailing dot', () => {
            expect(extractEmailDomain('  User@Gmail.COM.  ')).toBe('gmail.com');
        });

        it('returns null for malformed or single-label domains', () => {
            expect(extractEmailDomain('')).toBeNull();
            expect(extractEmailDomain('not-an-email')).toBeNull();
            expect(extractEmailDomain('user@localhost')).toBeNull();
            expect(extractEmailDomain('user@-bad.com')).toBeNull();
            expect(extractEmailDomain('user@bad..com')).toBeNull();
        });
    });

    describe('reserved and disposable domain detection', () => {
        it('flags RFC 2606 reserved domains, subdomains, and reserved TLDs', () => {
            expect(isReservedDomain('example.com')).toBe(true);
            expect(isReservedDomain('sub.example.org')).toBe(true);
            expect(isReservedDomain('test.com')).toBe(true);
            expect(isReservedDomain('anything.invalid')).toBe(true);
            expect(isReservedDomain('mybox.local')).toBe(true);
            expect(isReservedDomain('demo.test')).toBe(true);
            expect(isReservedDomain('gmail.com')).toBe(false);
        });

        it('flags known disposable inbox domains and their subdomains', () => {
            expect(isDisposableDomain('mailinator.com')).toBe(true);
            expect(isDisposableDomain('sub.yopmail.com')).toBe(true);
            expect(isDisposableDomain('guerrillamail.com')).toBe(true);
            expect(isDisposableDomain('10minutemail.com')).toBe(true);
            expect(isDisposableDomain('outlook.com')).toBe(false);
        });
    });

    describe('assertDeliverableEmailDomain (synchronous blocklists)', () => {
        it('rejects reserved domains with 400 INVALID_EMAIL_DOMAIN without touching DNS', async () => {
            const dnsResolver = { resolveMx: jest.fn() };
            await expect(
                assertDeliverableEmailDomain('fake@example.com', { dnsResolver, skipDnsCheck: false })
            ).rejects.toMatchObject({ status: 400, code: 'INVALID_EMAIL_DOMAIN' });
            expect(dnsResolver.resolveMx).not.toHaveBeenCalled();
        });

        it('rejects disposable domains with 400 DISPOSABLE_EMAIL_DOMAIN without touching DNS', async () => {
            const dnsResolver = { resolveMx: jest.fn() };
            await expect(
                assertDeliverableEmailDomain('throwaway@mailinator.com', { dnsResolver, skipDnsCheck: false })
            ).rejects.toMatchObject({ status: 400, code: 'DISPOSABLE_EMAIL_DOMAIN' });
            expect(dnsResolver.resolveMx).not.toHaveBeenCalled();
        });
    });

    describe('checkDomainMailRecords & DNS MX verification', () => {
        it('accepts domains with valid MX records and caches the result', async () => {
            const dnsResolver = {
                resolveMx: jest.fn().mockResolvedValue([{ exchange: 'mx.gmail.com', priority: 5 }]),
                resolve4: jest.fn(),
                resolve6: jest.fn(),
            };

            const first = await assertDeliverableEmailDomain('alice@gmail.com', {
                dnsResolver,
                skipDnsCheck: false,
            });
            const second = await assertDeliverableEmailDomain('bob@gmail.com', {
                dnsResolver,
                skipDnsCheck: false,
            });

            expect(first).toMatchObject({ domain: 'gmail.com', deliverable: true, reason: 'MX_FOUND' });
            expect(second).toMatchObject({ domain: 'gmail.com', deliverable: true, reason: 'MX_FOUND' });
            expect(dnsResolver.resolveMx).toHaveBeenCalledTimes(1);
        });

        it('rejects RFC 7505 Null MX (exchange ".") with 400 UNDELIVERABLE_EMAIL_DOMAIN', async () => {
            const dnsResolver = {
                resolveMx: jest.fn().mockResolvedValue([{ exchange: '.', priority: 0 }]),
            };

            await expect(
                assertDeliverableEmailDomain('user@nomail-domain.io', { dnsResolver, skipDnsCheck: false })
            ).rejects.toMatchObject({ status: 400, code: 'UNDELIVERABLE_EMAIL_DOMAIN' });
        });

        it('rejects NXDOMAIN (ENOTFOUND) immediately without A/AAAA fallback', async () => {
            const err = Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
            const dnsResolver = {
                resolveMx: jest.fn().mockRejectedValue(err),
                resolve4: jest.fn(),
                resolve6: jest.fn(),
            };

            await expect(
                assertDeliverableEmailDomain('user@doesnotexist-xyz-999.com', { dnsResolver, skipDnsCheck: false })
            ).rejects.toMatchObject({ status: 400, code: 'UNDELIVERABLE_EMAIL_DOMAIN' });
            expect(dnsResolver.resolve4).not.toHaveBeenCalled();
        });

        it('accepts domain via RFC 5321 A-record fallback when MX returns ENODATA', async () => {
            const noData = Object.assign(new Error('no mx'), { code: 'ENODATA' });
            const dnsResolver = {
                resolveMx: jest.fn().mockRejectedValue(noData),
                resolve4: jest.fn().mockResolvedValue(['203.0.113.10']),
                resolve6: jest.fn().mockRejectedValue(noData),
            };

            const res = await checkDomainMailRecords('a-only-mail.org', { dnsResolver });
            expect(res).toMatchObject({ deliverable: true, reason: 'ADDRESS_FALLBACK' });
        });

        it('rejects when MX, A, and AAAA all return ENODATA/ENOTFOUND', async () => {
            const noData = Object.assign(new Error('no records'), { code: 'ENODATA' });
            const dnsResolver = {
                resolveMx: jest.fn().mockRejectedValue(noData),
                resolve4: jest.fn().mockRejectedValue(noData),
                resolve6: jest.fn().mockRejectedValue(noData),
            };

            await expect(
                assertDeliverableEmailDomain('user@no-mail-or-ip.org', { dnsResolver, skipDnsCheck: false })
            ).rejects.toMatchObject({ status: 400, code: 'UNDELIVERABLE_EMAIL_DOMAIN' });
        });

        it('fails open on transient DNS errors (SERVFAIL/ETIMEOUT) without caching', async () => {
            const transient = Object.assign(new Error('servfail'), { code: 'SERVFAIL' });
            const dnsResolver = {
                resolveMx: jest
                    .fn()
                    .mockRejectedValueOnce(transient)
                    .mockResolvedValueOnce([{ exchange: 'mx.recovered.org', priority: 10 }]),
            };

            const first = await checkDomainMailRecords('flaky-dns.org', { dnsResolver });
            expect(first).toMatchObject({ deliverable: true, transient: true, reason: 'DNS_TRANSIENT_ERROR' });

            const second = await checkDomainMailRecords('flaky-dns.org', { dnsResolver });
            expect(second).toMatchObject({ deliverable: true, reason: 'MX_FOUND' });
            expect(dnsResolver.resolveMx).toHaveBeenCalledTimes(2);
        });

        it('fails open cleanly when DNS lookup exceeds timeoutMs', async () => {
            const dnsResolver = {
                resolveMx: jest.fn(() => new Promise(() => {})),
            };

            const res = await checkDomainMailRecords('slow-dns.org', { dnsResolver, timeoutMs: 25 });
            expect(res).toMatchObject({ deliverable: true, transient: true, reason: 'DNS_TRANSIENT_ERROR' });
        });
    });
});
