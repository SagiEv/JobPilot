const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const supabase = require('../supabaseClient');
const logger = require('../utils/logger');

const DEFAULT_AUTH_CACHE_TTL_MS = process.env.NODE_ENV === 'test' ? 0 : 60_000;
const MAX_AUTH_CACHE_ENTRIES = 1000;

let authCacheTtlMs = DEFAULT_AUTH_CACHE_TTL_MS;
const verifiedTokenCache = new Map(); // sha256(token) -> { user, expiresAt }
const inFlightVerifications = new Map(); // sha256(token) -> Promise<user>

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const decodeJwtParts = (token) => {
    const parts = typeof token === 'string' ? token.split('.') : [];
    if (parts.length !== 3) return null;
    try {
        const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        return { header, payload };
    } catch {
        return null;
    }
};

const getCachedUser = (tokenHash) => {
    if (authCacheTtlMs <= 0) return null;
    const entry = verifiedTokenCache.get(tokenHash);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
        verifiedTokenCache.delete(tokenHash);
        return null;
    }
    return entry.user;
};

const setCachedUser = (tokenHash, user, tokenExpSeconds) => {
    if (authCacheTtlMs <= 0) return;
    const now = Date.now();
    const maxExpMs = typeof tokenExpSeconds === 'number' ? tokenExpSeconds * 1000 : Infinity;
    const expiresAt = Math.min(now + authCacheTtlMs, maxExpMs);
    if (expiresAt <= now) return;

    if (verifiedTokenCache.size >= MAX_AUTH_CACHE_ENTRIES && !verifiedTokenCache.has(tokenHash)) {
        const oldestKey = verifiedTokenCache.keys().next().value;
        if (oldestKey !== undefined) verifiedTokenCache.delete(oldestKey);
    }
    verifiedTokenCache.set(tokenHash, { user, expiresAt });
};

const verifyToken = async (token) => {
    const jwtSecret = process.env.SUPABASE_JWT_SECRET;
    const decoded = decodeJwtParts(token);
    const alg = decoded?.header?.alg;

    // Fast path: locally verify HS* Supabase JWTs with 0 external network calls
    if (jwtSecret && typeof alg === 'string' && alg.startsWith('HS')) {
        const payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256', 'HS384', 'HS512'] });
        if (!payload?.sub) {
            throw new Error('JWT missing sub claim');
        }
        return {
            id: payload.sub,
            email: payload.email,
            role: payload.role || 'authenticated',
        };
    }

    // Fallback path (asymmetric JWTs or no SUPABASE_JWT_SECRET): cache + coalesce remote verification
    const tokenHash = hashToken(token);
    const cachedUser = getCachedUser(tokenHash);
    if (cachedUser) return cachedUser;

    if (inFlightVerifications.has(tokenHash)) {
        return inFlightVerifications.get(tokenHash);
    }

    const verifyPromise = (async () => {
        const { data, error } = await supabase.auth.getUser(token);
        if (error || !data?.user) {
            throw new Error(error?.message || 'Invalid or expired token');
        }
        const user = {
            id: data.user.id,
            email: data.user.email,
            role: data.user.role || 'authenticated',
        };
        setCachedUser(tokenHash, user, decoded?.payload?.exp);
        return user;
    })().finally(() => {
        inFlightVerifications.delete(tokenHash);
    });

    inFlightVerifications.set(tokenHash, verifyPromise);
    return verifyPromise;
};

const authenticate = async (req, res, next) => {
    try {
        logger.debug({
            method: req.method,
            path: req.path,
        }, '[AUTH] Incoming request');

        const authHeader = req.headers.authorization;

        if (!authHeader?.startsWith('Bearer ')) {
            logger.warn('[AUTH] Missing or malformed Authorization header');
            return res.status(401).json({ error: 'No token provided' });
        }

        const token = authHeader.split(' ')[1];

        logger.debug({ token: token?.slice(0, 10) + '...' }, '[AUTH] Token received (truncated)');

        let user;
        try {
            user = await verifyToken(token);
        } catch (error) {
            logger.error({ error: error.message }, '[AUTH] Token verification error');
            return res.status(401).json({ error: 'Invalid or expired token' });
        }

        logger.debug({
            id: user.id,
            email: user.email,
        }, '[AUTH] Auth success for user');

        req.user = user;
        req.token = token;
        // Inject dynamic authenticated client for DI
        req.supabase = supabase.createAuthClient(token);

        next();

    } catch (err) {
        logger.error({ err }, '[AUTH] Unexpected authentication failure');
        return res.status(500).json({
            error: 'Authentication failed',
        });
    }
};

/**
 * Verifies a Bearer token live against Supabase Auth, bypassing both local HS* fast-path
 * and the 60s verification cache. Required for irreversible operations like account deletion.
 */
const verifyLiveSession = async (token) => {
    if (!token || typeof token !== 'string') {
        throw new Error('Missing access token');
    }
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user?.id) {
        throw new Error(error?.message || 'Session is invalid or revoked');
    }
    return {
        id: data.user.id,
        email: data.user.email,
        role: data.user.role || 'authenticated',
    };
};

const evictTokenFromAuthCache = (token) => {
    if (!token || typeof token !== 'string') return;
    verifiedTokenCache.delete(hashToken(token));
};

const clearAuthCache = () => {
    verifiedTokenCache.clear();
    inFlightVerifications.clear();
};

const setAuthCacheTtlMs = (nextTtlMs) => {
    authCacheTtlMs = Math.max(0, Number(nextTtlMs) || 0);
};

module.exports = {
    authenticate,
    verifyLiveSession,
    evictTokenFromAuthCache,
    clearAuthCache,
    setAuthCacheTtlMs,
};
