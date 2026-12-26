'use strict';

jest.mock('../../repositories/user.repository.js');
jest.mock('../../utils/authSession.util', () => ({
    verifyLiveSession: jest.fn(),
    evictTokenFromAuthCache: jest.fn(),
}));
const userRepository = require('../../repositories/user.repository.js');
const { verifyLiveSession, evictTokenFromAuthCache } = require('../../utils/authSession.util');
const userService = require('../../services/user.service');

describe('user.service', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('registerUser', () => {
        it('should return data on success and normalize email', async () => {
            // Arrange
            const data = { user: { id: '1' }, session: {} };
            userRepository.signUp.mockResolvedValue({ data, error: null });

            // Act
            const result = await userService.registerUser('  A@B.com ', 'password');

            // Assert
            expect(result).toEqual(data);
            expect(userRepository.signUp).toHaveBeenCalledWith('a@b.com', 'password');
        });

        it('should forward emailRedirectTo and captchaToken options to userRepository.signUp', async () => {
            const data = { user: { id: '2' }, session: {} };
            userRepository.signUp.mockResolvedValue({ data, error: null });

            await userService.registerUser('alice@gmail.com', 'password123', {
                emailRedirectTo: 'https://jobpilot-tracker.vercel.app/',
                captchaToken: 'cf-tok',
            });

            expect(userRepository.signUp).toHaveBeenCalledWith('alice@gmail.com', 'password123', {
                emailRedirectTo: 'https://jobpilot-tracker.vercel.app/',
                captchaToken: 'cf-tok',
            });
        });

        it('should reject reserved and disposable domains before calling Supabase signUp', async () => {
            await expect(userService.registerUser('nobody@example.com', 'password123'))
                .rejects.toMatchObject({ status: 400, code: 'INVALID_EMAIL_DOMAIN' });
            await expect(userService.registerUser('temp@mailinator.com', 'password123'))
                .rejects.toMatchObject({ status: 400, code: 'DISPOSABLE_EMAIL_DOMAIN' });
            expect(userRepository.signUp).not.toHaveBeenCalled();
        });

        it('should throw on error', async () => {
            userRepository.signUp.mockResolvedValue({ data: null, error: { message: 'Email taken' } });
            await expect(userService.registerUser('a@b.com', 'p')).rejects.toThrow('Email taken');
        });
    });

    describe('loginUser', () => {
        it('should return { access_token, refresh_token, user }', async () => {
            // Arrange
            const data = {
                user: { id: '1', email: 'a@b.com' },
                session: { access_token: 'at', refresh_token: 'rt' },
            };
            userRepository.signIn.mockResolvedValue({ data, error: null });

            // Act
            const result = await userService.loginUser('a@b.com', 'password');

            // Assert
            expect(result).toEqual({
                access_token: 'at',
                refresh_token: 'rt',
                user: data.user,
            });
        });

        it('should forward captchaToken when provided', async () => {
            const data = {
                user: { id: '1', email: 'a@b.com' },
                session: { access_token: 'at', refresh_token: 'rt' },
            };
            userRepository.signIn.mockResolvedValue({ data, error: null });

            await userService.loginUser('a@b.com', 'password', { captchaToken: 'cf-login' });
            expect(userRepository.signIn).toHaveBeenCalledWith('a@b.com', 'password', {
                captchaToken: 'cf-login',
            });
        });

        it('should throw on error', async () => {
            userRepository.signIn.mockResolvedValue({ data: null, error: { message: 'Bad creds' } });
            await expect(userService.loginUser('a@b.com', 'wrong')).rejects.toThrow('Bad creds');
        });
    });

    describe('refreshUserSession', () => {
        it('should return session', async () => {
            // Arrange
            const session = { access_token: 'new-at', refresh_token: 'new-rt' };
            userRepository.refresh.mockResolvedValue({ data: { session }, error: null });

            // Act
            const result = await userService.refreshUserSession('rt-old');

            // Assert
            expect(result).toEqual(session);
        });

        it('should throw on error', async () => {
            userRepository.refresh.mockResolvedValue({ data: null, error: { message: 'Expired' } });
            await expect(userService.refreshUserSession('rt')).rejects.toThrow('Expired');
        });
    });

    describe('requestPasswordReset', () => {
        const redirectTo = 'https://jobpilot-tracker.vercel.app/?recovery=1';

        it('sends reset email for confirmed non-Google email/password account', async () => {
            userRepository.getAuthProvidersByEmail.mockResolvedValue({
                emailConfirmed: true,
                providers: ['email'],
            });
            userRepository.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });

            const res = await userService.requestPasswordReset('User@Example.com ', redirectTo);

            expect(res.ok).toBe(true);
            expect(userRepository.getAuthProvidersByEmail).toHaveBeenCalledWith('user@example.com');
            expect(userRepository.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', redirectTo);
        });

        it('skips sending reset email for Google-only account while returning neutral message', async () => {
            userRepository.getAuthProvidersByEmail.mockResolvedValue({
                emailConfirmed: true,
                providers: ['google'],
            });

            const res = await userService.requestPasswordReset('guser@gmail.com', redirectTo);

            expect(res.ok).toBe(true);
            expect(res.message).toBe(userService.PASSWORD_RESET_RESPONSE_MESSAGE);
            expect(userRepository.resetPasswordForEmail).not.toHaveBeenCalled();
        });

        it('skips sending reset email for hybrid email+google account', async () => {
            userRepository.getAuthProvidersByEmail.mockResolvedValue({
                emailConfirmed: true,
                providers: ['email', 'google'],
            });

            const res = await userService.requestPasswordReset('hybrid@gmail.com', redirectTo);

            expect(res.ok).toBe(true);
            expect(userRepository.resetPasswordForEmail).not.toHaveBeenCalled();
        });

        it('skips sending reset email for unconfirmed or unknown email', async () => {
            userRepository.getAuthProvidersByEmail.mockResolvedValueOnce({
                emailConfirmed: false,
                providers: ['email'],
            });
            const res1 = await userService.requestPasswordReset('unconfirmed@example.com', redirectTo);
            expect(res1.ok).toBe(true);

            userRepository.getAuthProvidersByEmail.mockResolvedValueOnce(null);
            const res2 = await userService.requestPasswordReset('unknown@example.com', redirectTo);
            expect(res2.ok).toBe(true);

            expect(userRepository.resetPasswordForEmail).not.toHaveBeenCalled();
        });

        it('returns neutral response without leaking account existence when Supabase returns 429', async () => {
            userRepository.getAuthProvidersByEmail.mockResolvedValue({
                emailConfirmed: true,
                providers: ['email'],
            });
            userRepository.resetPasswordForEmail.mockResolvedValue({
                data: null,
                error: { status: 429, code: 'over_email_send_rate_limit', message: 'Rate limited' },
            });

            const res = await userService.requestPasswordReset('user@example.com', redirectTo);

            expect(res).toEqual({
                ok: true,
                message: userService.PASSWORD_RESET_RESPONSE_MESSAGE,
            });
        });
    });

    describe('deleteUserAccount', () => {
        it('verifies live session, deletes auth user atomically, runs sweep, and evicts token cache', async () => {
            verifyLiveSession.mockResolvedValue({ id: 'user-uuid-123', email: 'u@example.com' });
            userRepository.deleteAuthUser.mockResolvedValue({ data: {}, error: null });
            userRepository.purgeUserDataSweep.mockResolvedValue({ error: null });

            const res = await userService.deleteUserAccount('user-uuid-123', 'live-token-abc');

            expect(res.ok).toBe(true);
            expect(verifyLiveSession).toHaveBeenCalledWith('live-token-abc');
            expect(userRepository.deleteAuthUser).toHaveBeenCalledWith('user-uuid-123');
            expect(userRepository.purgeUserDataSweep).toHaveBeenCalledWith('user-uuid-123');
            expect(evictTokenFromAuthCache).toHaveBeenCalledWith('live-token-abc');
        });

        it('rejects revoked or expired session without calling deleteAuthUser', async () => {
            verifyLiveSession.mockRejectedValue(new Error('Token revoked'));

            await expect(userService.deleteUserAccount('user-uuid-123', 'revoked-token'))
                .rejects.toMatchObject({ status: 401, code: 'SESSION_REVOKED' });
            expect(userRepository.deleteAuthUser).not.toHaveBeenCalled();
            expect(evictTokenFromAuthCache).not.toHaveBeenCalled();
        });

        it('rejects identity mismatch between req.user.id and live Supabase session', async () => {
            verifyLiveSession.mockResolvedValue({ id: 'different-user-999', email: 'other@example.com' });

            await expect(userService.deleteUserAccount('user-uuid-123', 'mismatched-token'))
                .rejects.toMatchObject({ status: 401, code: 'USER_MISMATCH' });
            expect(userRepository.deleteAuthUser).not.toHaveBeenCalled();
        });

        it('rejects concurrent duplicate deletion attempts with 409 Conflict', async () => {
            let resolveLive;
            verifyLiveSession.mockImplementationOnce(() => new Promise((resolve) => { resolveLive = resolve; }));
            userRepository.deleteAuthUser.mockResolvedValue({ data: {}, error: null });
            userRepository.purgeUserDataSweep.mockResolvedValue({ error: null });

            const first = userService.deleteUserAccount('user-uuid-123', 'tok-1');
            try {
                await expect(userService.deleteUserAccount('user-uuid-123', 'tok-1'))
                    .rejects.toMatchObject({ status: 409, code: 'ACCOUNT_DELETION_IN_PROGRESS' });
            } finally {
                resolveLive({ id: 'user-uuid-123', email: 'u@example.com' });
                await first;
            }
        });

        it('throws 500 when Supabase deleteAuthUser fails and does not evict cache', async () => {
            verifyLiveSession.mockResolvedValue({ id: 'user-uuid-123', email: 'u@example.com' });
            userRepository.deleteAuthUser.mockResolvedValue({ data: null, error: { message: 'DB timeout' } });

            await expect(userService.deleteUserAccount('user-uuid-123', 'tok-1'))
                .rejects.toMatchObject({ status: 500, code: 'ACCOUNT_DELETE_FAILED' });
            expect(evictTokenFromAuthCache).not.toHaveBeenCalled();
        });
    });
});
