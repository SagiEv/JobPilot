const z = require('zod');

const optionalCaptchaToken = z.string().trim().min(1).max(4096).optional();

// Rule 1: What a signup MUST look like
const signupSchema = z.object({
    email: z.string().trim().email("Please enter a valid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    username: z.string().min(3).max(15).optional(),
    captchaToken: optionalCaptchaToken,
});

// Rule 2: What a login MUST look like
const loginSchema = z.object({
    email: z.string().trim().email("Please enter a valid email address"),
    password: z.string().min(1, "Password is required"),
    captchaToken: optionalCaptchaToken,
});

// Rule 3: Refresh token request
const refreshTokenSchema = z.object({
    refresh_token: z.string().trim().min(1, "Refresh token is required")
});

// Rule 4: Forgot password request
const forgotPasswordSchema = z.object({
    email: z.string().trim().email("Please enter a valid email address"),
    captchaToken: optionalCaptchaToken,
});

// Rule 5: Permanent self-service account deletion (strict — rejects any extra/IDOR fields)
const deleteAccountSchema = z.object({
    confirmation: z.literal('DELETE', {
        error: 'Type DELETE to confirm permanent account deletion',
    }),
}).strict();

module.exports = { signupSchema, loginSchema, refreshTokenSchema, forgotPasswordSchema, deleteAccountSchema };