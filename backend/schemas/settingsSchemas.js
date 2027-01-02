const { z } = require('zod');

const aiRoutingEntrySchema = z.object({
    provider: z.string().max(64).optional(),
    model: z.string().max(128).nullable().optional(),
    enabled: z.boolean().optional(),
    pipeline_mode: z.string().max(32).optional(),
});

const updateSettingsSchema = z.object({
    theme: z.enum(['light', 'dark', 'system']).optional(),
    email_notifications: z.boolean().optional(),
    timezone: z.string().min(1).max(100).optional(),
    smtp_email: z.string().email("Invalid SMTP email").or(z.literal('')).nullable().optional(),
    smtp_host: z.string().max(255).or(z.literal('')).nullable().optional(),
    smtp_port: z.number().int().min(1).max(65535).optional(),
    smtp_password: z.string().or(z.literal('')).nullable().optional(),
    smtp_enabled: z.boolean().optional(),
    smtp_poll_interval_min: z.number().int().min(1).max(1440).optional(),
    smtp_auto_create_linkedin: z.boolean().optional(),
    smtp_suggest_missing_apps: z.boolean().optional(),
    smtp_auto_create_interviews: z.boolean().optional(),
    smtp_suggest_calendar_events: z.boolean().optional(),
    openai_token: z.string().optional().or(z.literal('')),
    anthropic_token: z.string().optional().or(z.literal('')),
    gemini_token: z.string().optional().or(z.literal('')),
    groq_token: z.string().optional().or(z.literal('')),
    claude_token: z.string().optional().or(z.literal('')),
    deepseek_token: z.string().optional().or(z.literal('')),
    ai_provider: z.string().optional(),
    ai_routing: z.record(z.string().max(64), aiRoutingEntrySchema).optional(),
    onboarding_state: z.object({
        wizardStatus: z.enum(['not_started', 'completed', 'skipped', 'remind_later']).optional(),
        completedTours: z.array(z.string()).optional(),
        dismissedEmptyGuides: z.array(z.string()).optional(),
        dismissedAiCandidateNudge: z.boolean().optional(),
        showEmptyGuides: z.boolean().optional(),
        showPagePrompts: z.boolean().optional(),
        updatedAt: z.string().optional(),
    }).optional()
});

module.exports = {
    updateSettingsSchema
};
