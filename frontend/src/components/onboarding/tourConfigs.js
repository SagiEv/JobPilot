export const PROVIDER_KEY_GUIDES = {
    groq: {
        name: 'Groq',
        tierLabel: 'Free tier available',
        tierTone: 'free',
        prefix: 'gsk_...',
        consoleUrl: 'https://console.groq.com/keys',
        consoleLabel: 'Open Groq Console',
        summary: 'Fastest option to start — offers a generous free tier with no credit card required.',
        steps: [
            'Sign in (or create a free account) at console.groq.com.',
            'Open "API Keys" in the left menu and click "Create API Key".',
            'Give it a name (e.g. "JobPilot"), copy the key starting with gsk_, and paste it here.',
        ],
    },
    gemini: {
        name: 'Google Gemini',
        tierLabel: 'Free tier available',
        tierTone: 'free',
        prefix: 'AIza...',
        consoleUrl: 'https://aistudio.google.com/apikey',
        consoleLabel: 'Open Google AI Studio',
        summary: 'Great balance of quality and free quota via Google AI Studio.',
        steps: [
            'Sign in with your Google account at aistudio.google.com/apikey.',
            'Click "Create API key" (create or pick a Google Cloud project if asked).',
            'Copy the key starting with AIza and paste it here.',
        ],
    },
    openai: {
        name: 'OpenAI',
        tierLabel: 'Paid API credits',
        tierTone: 'paid',
        prefix: 'sk-...',
        consoleUrl: 'https://platform.openai.com/api-keys',
        consoleLabel: 'Open OpenAI Platform',
        summary: 'Uses OpenAI API billing (separate from a ChatGPT Plus subscription).',
        steps: [
            'Sign in at platform.openai.com and add a small API credit balance under Settings → Billing.',
            'Open "API keys" and click "Create new secret key".',
            'Copy the key starting with sk- immediately (it is shown only once) and paste it here.',
        ],
    },
    claude: {
        name: 'Anthropic Claude',
        tierLabel: 'Paid API credits',
        tierTone: 'paid',
        prefix: 'sk-ant-...',
        consoleUrl: 'https://console.anthropic.com/settings/keys',
        consoleLabel: 'Open Anthropic Console',
        summary: 'Strong writing & tailoring quality. Uses API Console credits (separate from Claude Pro).',
        steps: [
            'Sign in at console.anthropic.com and add credit under Plans & Billing.',
            'Go to Settings → API Keys and click "Create Key".',
            'Copy the key starting with sk-ant- and paste it here.',
        ],
    },
};

export const EMAIL_SECURITY_GUIDE = {
    title: 'Security Recommendation: Use a Dedicated Job-Search Email',
    summary:
        'Instead of connecting your primary personal inbox, we strongly recommend creating a separate job-search email (e.g. yourname.jobs@gmail.com) and auto-forwarding job emails to it.',
    steps: [
        'Create a free secondary inbox dedicated strictly to job hunting (e.g. Gmail or Outlook).',
        'In your main inbox, add a forwarding rule for job alerts & recruiter domains (or use the new address directly when applying).',
        'Generate an App Password for that dedicated account and connect it below — your personal inbox stays 100% private.',
    ],
};

export const TOURS = {
    dashboard: {
        id: 'dashboard',
        tab: 'dashboard',
        tier: 'core',
        title: 'Dashboard Overview',
        shortDesc: 'KPIs, calendar, inbox updates & quick actions',
        steps: [
            {
                target: '[data-tour="sidebar-core"]',
                title: 'Core Workspace',
                body: 'Your everyday job-search tools live here: Dashboard, Applications, CV Editor, Interview Insights, Network Edge, and Analytics.',
                placement: 'right',
            },
            {
                target: '[data-tour="sidebar-power"]',
                title: 'Power Tools & Automations',
                body: 'Optional superchargers: AI CV Tailoring, Auto Job Search, and your Candidate Data profile (used by AI features).',
                placement: 'right',
            },
            {
                target: '[data-tour="dashboard-events"]',
                title: 'Schedule & Quick Events',
                body: 'Track upcoming interviews and reminders on your calendar, or log a new event in one click.',
                placement: 'bottom',
            },
        ],
    },
    'cv-editor': {
        id: 'cv-editor',
        tab: 'cv-editor',
        tier: 'core',
        title: 'CV Editor & Import',
        shortDesc: 'Import PDF/DOCX, manage versions & export themes',
        steps: [
            {
                target: '[data-tour="cv-import-btn"]',
                title: 'Import Your Existing CV (PDF / DOCX)',
                body: 'Upload an existing resume file (.pdf or .docx) to auto-fill all CV sections and contact details in seconds.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="cv-version-dropdown"]',
                title: 'Manage Multiple CV Versions',
                body: 'Keep up to 10 CV versions (e.g. Backend, Fullstack, Tailored). Mark one as Default so Job Fit & AI use it automatically.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="cv-personal-info"]',
                title: 'Personal Info & Editable Sections',
                body: 'Fill in your contact links and edit each resume section below using the rich-text editor. Changes auto-save.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="cv-designs-btn"]',
                title: 'Preview Designs & Download PDF',
                body: 'Switch between 6 clean ATS-friendly themes and download a polished PDF resume anytime.',
                placement: 'bottom',
            },
        ],
    },
    applications: {
        id: 'applications',
        tab: 'applications',
        tier: 'core',
        title: 'Applications Tracker',
        shortDesc: 'Add jobs, auto-fetch links & import spreadsheets',
        steps: [
            {
                target: '[data-tour="apps-add-btn"]',
                title: 'Add a New Application',
                body: 'Log a role manually, paste a job URL to auto-fill details, or use the SnapJob Chrome extension (Settings → Extensions): press Alt+Shift+C on any job posting, then Ctrl+V directly here or inside New Application to fill every field in one second.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="apps-import-btn"]',
                title: 'Import from CSV or Excel',
                body: 'Already tracking jobs in a spreadsheet? Upload your .csv or .xlsx file and map columns in seconds.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="apps-filters"]',
                title: 'Filter & Track Statuses',
                body: 'Switch between Active, Interviewing, All, and Archived applications, or search by company and role.',
                placement: 'bottom',
            },
        ],
    },
    interview: {
        id: 'interview',
        tab: 'interview',
        tier: 'core',
        title: 'Interview Insights',
        shortDesc: 'Log rounds, reflections & AI pattern analysis',
        steps: [
            {
                target: '[data-tour="interview-add-btn"]',
                title: 'Log an Interview Round',
                body: 'Record what went well ("Keep") and what to sharpen ("Improve") right after each HR, technical, or manager round.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="interview-ai-btn"]',
                title: 'AI Pattern Analysis (Optional)',
                body: 'Once you connect an AI key and log a few interviews, run AI analysis to uncover recurring strengths and blind spots.',
                placement: 'bottom',
            },
        ],
    },
    network: {
        id: 'network',
        tab: 'network',
        tier: 'core',
        title: 'Network Edge',
        shortDesc: 'Import contacts, referrals & visual network map',
        steps: [
            {
                target: '[data-tour="network-add-btn"]',
                title: 'Add a Referral Contact',
                body: 'Save colleagues, friends, and recruiters along with their company so JobPilot highlights referral opportunities automatically.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="network-import-btn"]',
                title: 'Bulk Import Contacts (CSV)',
                body: 'Upload a LinkedIn Connections export or CSV contact sheet to populate your network in one go.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="network-map-btn"]',
                title: 'Interactive Network Map',
                body: 'Switch to the visual graph view to explore who connects you to target companies.',
                placement: 'bottom',
            },
        ],
    },
    analytics: {
        id: 'analytics',
        tab: 'analytics',
        tier: 'core',
        title: 'Analytics & Funnel',
        shortDesc: 'Conversion rates, monthly pace & referral impact',
        steps: [
            {
                target: '[data-tour="analytics-kpis"]',
                title: 'Your Job-Search Pulse',
                body: 'Monitor total applications, weekly velocity, response rate, and interview conversion at a glance.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="analytics-funnel"]',
                title: 'Snapshot vs Historical Funnel',
                body: 'Toggle between your current active pipeline and full historical conversion across every stage.',
                placement: 'top',
            },
        ],
    },
    tailor: {
        id: 'tailor',
        tab: 'tailor',
        tier: 'power',
        title: 'AI CV Tailoring Studio',
        shortDesc: 'Match jobs, ATS scoring & save tailored versions',
        steps: [
            {
                target: '[data-tour="tailor-job-input"]',
                title: 'Paste a Job URL or Description',
                body: 'Drop a job link to auto-fetch the posting, or paste the job description directly.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="tailor-cv-source"]',
                title: 'Pick Your Base CV & Tailoring Mode',
                body: 'Choose any saved CV version (or upload a PDF), pick Deep (3-stage) or Fast mode, and click Tailor CV.',
                placement: 'top',
            },
        ],
    },
    search: {
        id: 'search',
        tab: 'search',
        tier: 'power',
        title: 'Auto Job Search',
        shortDesc: 'Keywords, career page scraping & RSS feeds',
        steps: [
            {
                target: '[data-tour="search-config-tab"]',
                title: 'Configure Sources, Keywords & RSS',
                body: 'Open Sources & Keywords to add target role keywords, company career pages (or pick suggestions from your Network), and Google Alerts RSS feeds.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="search-run-btn"]',
                title: 'Run Search or Pick a Schedule',
                body: 'Choose a recurring schedule or trigger an instant scan across your enabled sources — fresh matches appear in the Job Matches Queue.',
                placement: 'bottom',
            },
        ],
    },
    'candidate-data': {
        id: 'candidate-data',
        tab: 'candidate-data',
        tier: 'power',
        title: 'Candidate Data (AI Context)',
        shortDesc: 'Career goals, skills & portfolio used by AI',
        steps: [
            {
                target: '[data-tour="candidate-tabs"]',
                title: 'What AI Reads About You',
                body: 'Your Active CV, Career Goals, Skills, and Portfolio Projects power Role-Fit scores and keep CV Tailoring accurate and truthful.',
                placement: 'bottom',
            },
        ],
    },
    'settings-ai': {
        id: 'settings-ai',
        tab: 'settings',
        settingsTab: 'ai',
        tier: 'power',
        title: 'AI Provider Setup',
        shortDesc: 'Get API keys & route features per LLM',
        steps: [
            {
                target: '[data-tour="settings-ai-providers"]',
                title: 'Pick an AI Provider & Click (i) for Key Help',
                body: 'Connect one or more providers (Groq and Gemini offer free tiers). Click the (i) icon next to any provider for step-by-step instructions to get its API key.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="settings-ai-routing"]',
                title: 'Route AI Features',
                body: 'Assign which connected provider powers CV Tailoring, Mail Creator, Interview Insights, Job Fit, and RSS Classification.',
                placement: 'left',
            },
        ],
    },
    'settings-mail': {
        id: 'settings-mail',
        tab: 'settings',
        settingsTab: 'mail',
        tier: 'power',
        title: 'Email Auto-Sync (Security First)',
        shortDesc: 'Dedicated inbox forwarding & IMAP App Password',
        steps: [
            {
                target: '[data-tour="settings-mail-security"]',
                title: 'Recommended: Use a Dedicated Email + Forwarding',
                body: 'For maximum privacy, create a separate job-search email and forward recruiter/ATS emails to it instead of connecting your main personal inbox.',
                placement: 'bottom',
            },
            {
                target: '[data-tour="settings-mail-config"]',
                title: 'Connect via IMAP App Password',
                body: 'Enter your dedicated email and an App Password, test the connection, and JobPilot will automatically update application statuses.',
                placement: 'top',
            },
        ],
    },
};

export const CORE_TOUR_LIST = Object.values(TOURS).filter((t) => t.tier === 'core');
export const POWER_TOUR_LIST = Object.values(TOURS).filter((t) => t.tier === 'power');
