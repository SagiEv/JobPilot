'use strict';

const { createRateLimiter, getClientIp } = require('../../middleware/rateLimit');

const createMockReqRes = (overrides = {}) => {
    const headers = {};
    const req = {
        ip: '127.0.0.1',
        headers: {},
        body: {},
        socket: { remoteAddress: '127.0.0.1' },
        ...overrides,
    };
    const res = {
        statusCode: 200,
        body: null,
        set: jest.fn((name, value) => {
            headers[name] = value;
            return res;
        }),
        status: jest.fn((code) => {
            res.statusCode = code;
            return res;
        }),
        json: jest.fn((payload) => {
            res.body = payload;
            return res;
        }),
        headers,
    };
    const next = jest.fn();
    return { req, res, next };
};

describe('rateLimit middleware', () => {
    afterEach(() => {
        jest.useRealTimers();
    });

    it('allows requests up to max and blocks subsequent requests with 429', () => {
        const limiter = createRateLimiter({
            windowMs: 60_000,
            max: 2,
            message: 'Too many attempts',
        });

        try {
            const first = createMockReqRes();
            limiter(first.req, first.res, first.next);
            expect(first.next).toHaveBeenCalledTimes(1);

            const second = createMockReqRes();
            limiter(second.req, second.res, second.next);
            expect(second.next).toHaveBeenCalledTimes(1);

            const third = createMockReqRes();
            limiter(third.req, third.res, third.next);
            expect(third.next).not.toHaveBeenCalled();
            expect(third.res.status).toHaveBeenCalledWith(429);
            expect(third.res.set).toHaveBeenCalledWith('Retry-After', expect.any(String));
            expect(third.res.json).toHaveBeenCalledWith({
                status: 'error',
                error: 'Too many attempts',
                message: 'Too many attempts',
            });
        } finally {
            limiter.destroy();
        }
    });

    it('tracks separate buckets using custom keyGenerator', () => {
        const limiter = createRateLimiter({
            windowMs: 60_000,
            max: 1,
            keyGenerator: (req) => `${getClientIp(req)}:${req.body.email}`,
        });

        try {
            const userA1 = createMockReqRes({ body: { email: 'a@example.com' } });
            limiter(userA1.req, userA1.res, userA1.next);
            expect(userA1.next).toHaveBeenCalledTimes(1);

            const userB1 = createMockReqRes({ body: { email: 'b@example.com' } });
            limiter(userB1.req, userB1.res, userB1.next);
            expect(userB1.next).toHaveBeenCalledTimes(1);

            const userA2 = createMockReqRes({ body: { email: 'a@example.com' } });
            limiter(userA2.req, userA2.res, userA2.next);
            expect(userA2.next).not.toHaveBeenCalled();
            expect(userA2.res.status).toHaveBeenCalledWith(429);
        } finally {
            limiter.destroy();
        }
    });

    it('resets counts after windowMs elapses', () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-12-20T00:00:00Z'));

        const limiter = createRateLimiter({
            windowMs: 10_000,
            max: 1,
        });

        try {
            const r1 = createMockReqRes();
            limiter(r1.req, r1.res, r1.next);
            expect(r1.next).toHaveBeenCalledTimes(1);

            const r2 = createMockReqRes();
            limiter(r2.req, r2.res, r2.next);
            expect(r2.res.status).toHaveBeenCalledWith(429);

            jest.advanceTimersByTime(10_001);

            const r3 = createMockReqRes();
            limiter(r3.req, r3.res, r3.next);
            expect(r3.next).toHaveBeenCalledTimes(1);
        } finally {
            limiter.destroy();
        }
    });
});
