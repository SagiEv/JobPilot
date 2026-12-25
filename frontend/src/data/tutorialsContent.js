export const TUTORIAL_CHAPTERS = [
    { id: 'getting-started', title: 'Getting Started', badge: 'Start' },
    { id: 'core-workspace', title: 'Core Workspace', badge: 'Core' },
    { id: 'power-tools', title: 'Power Tools & Automations', badge: 'Power' },
    { id: 'integrations', title: 'Settings & Integrations', badge: 'Setup' },
    { id: 'faq', title: 'Q&A & Troubleshooting', badge: 'FAQ' },
];

export const QUICK_SEARCH_CHIPS = [
    'Gmail forwarding',
    'Fetch Auto-Fill',
    'Undo status',
    'Interview dossier',
    'CV design missing',
    'CSV duplicate',
    'API key',
    'SnapJob',
];

export const TUTORIAL_SECTIONS = [
    // =========================================================================
    // CHAPTER 1: GETTING STARTED
    // =========================================================================
    {
        id: 'welcome',
        chapterId: 'getting-started',
        title: 'Welcome & Quick Start',
        shortTitle: 'Welcome & Quick Start',
        badge: 'Start',
        capabilityTag: 'No AI Needed',
        summary: 'Understand what works out of the box with zero setup versus optional power tools, and get productive in under 5 minutes.',
        appLink: { tab: 'dashboard', label: 'Open Dashboard' },
        keywords: ['getting started', 'onboarding', 'quick setup', 'wizard', 'tour', 'arrow guides', 'free', 'without ai', 'new user', 'first time'],
        blocks: [
            {
                type: 'comparison',
                title: 'Core Workspace vs. Optional Power Tools',
                leftTitle: 'Works 100% Out of the Box (No AI Key Required)',
                leftItems: [
                    'Dashboard command center, interactive calendar & daily pulse',
                    'Full Applications tracker, URL Fetch Auto-Fill & CSV/Excel import',
                    'CV Editor (up to 10 versions, 6 ATS-friendly designs, PDF/DOCX import)',
                    'Interview Insights dossiers, multi-round tracking & study flashcards',
                    'Network Edge contacts, LinkedIn CSV import & referral map',
                    'Analytics funnel, cycle times, deterministic Role-Fit & Referral Lift',
                    'Auto Job Search career sites, Google Alerts RSS & keyword filters',
                ],
                rightTitle: 'Optional Power Tools (Connect Anytime in Settings)',
                rightItems: [
                    'AI CV Tailoring Studio (Deep 3-stage or Fast single-shot rewrite)',
                    'AI Interview Pattern Analysis across all saved interview rounds',
                    'AI-enhanced Email Auto-Sync classification (fallback for complex emails)',
                    'AI-assisted RSS alert filtering (optional — keyword filter works free)',
                    'Email Auto-Sync via IMAP with dedicated proxy inbox forwarding',
                    'SnapJob Chrome Extension (Alt+Shift+C capture from any job board)',
                ],
            },
            {
                type: 'steps',
                title: 'Your 5-Minute First-Time Setup',
                items: [
                    {
                        title: '1. Import or create your base CV',
                        body: 'Upload your existing PDF or DOCX in the Quick Setup Wizard or CV Editor. Review the automatic Section Preview, fix any heading order issues, and confirm your Active Default CV.',
                        example: 'Tip: Keep one clean "Master CV" starred as Default so Role-Fit and Tailoring always start from your strongest version.',
                    },
                    {
                        title: '2. Complete Candidate Data (Skills & Target Roles)',
                        body: 'Add your target titles, years of experience, core skills, and key projects. JobPilot uses this offline for deterministic Role-Fit scoring and truthfully when tailoring CVs.',
                    },
                    {
                        title: '3. Add or import your current applications',
                        body: 'Click + New Application with URL Fetch Auto-Fill, paste from SnapJob, or upload your existing Excel/CSV spreadsheet with automatic duplicate conflict detection.',
                    },
                    {
                        title: '4. (Optional) Connect Email Auto-Sync or a free AI key',
                        body: 'Head to Settings → AI Integrations (Groq & Google Gemini offer generous free tiers) or Settings → Mail SMTP Integration to automate status updates.',
                    },
                ],
            },
            {
                type: 'callout',
                tone: 'tip',
                title: 'Interactive Page Tours Anytime',
                body: 'Click the "?" help button at the bottom of the left sidebar on any page to launch an interactive arrow-guided tour of every control on that screen, re-open the Quick Setup Wizard, or jump back to this documentation portal.',
            },
        ],
    },

    // =========================================================================
    // CHAPTER 2: CORE WORKSPACE
    // =========================================================================
    {
        id: 'dashboard',
        chapterId: 'core-workspace',
        title: 'Dashboard & Live Notifications',
        shortTitle: 'Dashboard',
        badge: 'Core',
        capabilityTag: 'No AI Needed',
        summary: 'Your daily command center: quick-add actions, live email sync notifications with 1-click Undo, interactive interview calendar, role suggestions, and quick messages.',
        appLink: { tab: 'dashboard', label: 'Open Dashboard' },
        keywords: ['dashboard', 'notifications', 'suggested', 'auto-added', 'rejected', 'undo', 'calendar', 'schedule', 'upcoming interviews', 'get ready', 'fill insights', 'role suggestions', 'quick message', 'daily pulse', 'email update'],
        blocks: [
            {
                type: 'mockup',
                id: 'notifications-sync',
                caption: 'Interactive Demo — Try confirming a Suggested email, undoing an Auto-Added LinkedIn application, or reverting a Rejected status to watch the Applications Table sync in real time.',
            },
            {
                type: 'steps',
                title: 'How Email Notifications Sync with Your Applications Table',
                items: [
                    {
                        title: 'Suggested Application (Amber Card)',
                        body: 'When Email Auto-Sync detects a recruiter email or application confirmation that does not match an existing row in your tracker, it appears as a Suggested card. Click "+ Add Application" to open the pre-filled form and save it, or "Dismiss" to ignore it.',
                    },
                    {
                        title: 'Auto-Added Application (Green Card)',
                        body: 'With "Auto-Create LinkedIn Applications" enabled, LinkedIn application confirmations automatically fetch the role details and create an "Applied" row in your Applications Table. Click "View" to inspect it or "Undo" to remove it immediately.',
                    },
                    {
                        title: 'Status Updated — Interview or Rejected (Blue / Crimson Card)',
                        body: 'When a recruiter replies to an existing application (e.g., moving it to Interviewing or Rejected), JobPilot updates the matching row and notifies you. If an email was ever misclassified, click "Undo" to restore the previous status with zero data loss.',
                    },
                ],
            },
            {
                type: 'mockup',
                id: 'dashboard-overview',
                caption: 'Dashboard Workspace Overview — Quick Command Strip, Interactive Calendar with clickable event popovers, Upcoming Interviews, Role Suggestions & Quick Message Sender.',
            },
            {
                type: 'steps',
                title: 'Every Widget on Your Dashboard',
                items: [
                    {
                        title: 'Quick Command Strip',
                        body: 'Use + Contact, Quick Search, and + Application right from the top bar without leaving the Dashboard.',
                    },
                    {
                        title: 'Interactive Schedule & Event Popovers',
                        body: 'Browse upcoming interviews, deadlines, and follow-ups on the monthly calendar. Click any highlighted day or event chip to view details, jump straight to the linked application, or edit the time.',
                    },
                    {
                        title: 'Upcoming Interviews ("Get Ready" & "Fill Insights")',
                        body: 'Before an interview, click "Get Ready" to open the company\'s previous interview notes and flashcards. After the interview, click "Fill Insights" to pre-fill an Interview Insight round linked to that application.',
                    },
                    {
                        title: 'Role Suggestions & Quick Message Sender',
                        body: 'Review high-fit roles discovered by Auto Search & RSS directly on the Dashboard, and draft quick LinkedIn/email referral outreach messages using your saved Network Edge contacts.',
                    },
                ],
            },
        ],
    },

    {
        id: 'applications',
        chapterId: 'core-workspace',
        title: 'Applications Tracker & Import',
        shortTitle: 'Applications Tracker',
        badge: 'Core',
        capabilityTag: 'No AI Needed',
        summary: 'Track every opportunity from Applied to Offer with URL Fetch Auto-Fill, SnapJob paste, smart CSV/Excel duplicate resolution, referral linking, and ghosting alerts.',
        appLink: { tab: 'applications', label: 'Open Applications' },
        keywords: ['applications', 'new application', 'fetch autofill', 'job link', 'url fetch', 'blocked site', 'snapjob', 'csv import', 'excel import', 'duplicate', 'conflict', 'overwrite', 'merge', 'date comparison', 'filter', 'sort', 'fit score', 'referral', 'ghosting', 'timeline'],
        blocks: [
            {
                type: 'mockup',
                id: 'new-app-autofill',
                caption: 'Interactive Demo — Click "Fetch Auto-Fill" to populate fields from a job URL while keeping your own notes intact, or switch to "Blocked Site" to see the instant SnapJob fallback.',
            },
            {
                type: 'fields',
                title: 'New Application Modal — Field-by-Field Guide',
                intro: 'Open "+ New Application" from the Applications page or Dashboard (or press Ctrl+V anywhere on the Applications page after capturing with SnapJob).',
                items: [
                    {
                        name: 'Job Posting URL + Fetch Auto-Fill',
                        desc: 'Paste a job URL (Greenhouse, Lever, Comeet, Ashby, LinkedIn, etc.) and click "Fetch Auto-Fill". JobPilot scrapes the public listing and fills only empty fields — anything you already typed stays untouched.',
                        example: 'https://boards.greenhouse.io/wiz/jobs/482910',
                    },
                    {
                        name: 'Company & Role Title',
                        required: true,
                        desc: 'Used for table search, Email Auto-Sync matching, Company Dossiers in Interview Insights, and Analytics grouping.',
                        example: 'Wiz — Senior Full-Stack Engineer',
                    },
                    {
                        name: 'Status & Applied Date',
                        desc: 'Starts at "Applied" with today\'s date in your configured timezone. Update stages as you progress (Applied → Screening → Interviewing → Offer / Rejected / Ghosted).',
                    },
                    {
                        name: 'Location & Work Mode',
                        desc: 'Captures city/remote/hybrid info automatically during Fetch Auto-Fill or manually for filtering.',
                        example: 'Tel Aviv / Hybrid',
                    },
                    {
                        name: 'Referral Contact (Network Autocomplete)',
                        desc: 'Start typing a name or company to link an existing Network Edge contact. Linked referrals badge the row and feed your Analytics Referral Lift metric.',
                    },
                    {
                        name: 'Job Description & Notes',
                        desc: 'Powers offline deterministic Role-Fit scoring and 1-click "Tailor CV for this Role" without re-pasting the JD later.',
                    },
                ],
            },
            {
                type: 'callout',
                tone: 'warning',
                title: 'What if a Job Site Blocks Automated Fetching?',
                body: 'Some job boards (Workday, LinkedIn behind login walls, Cloudflare-protected portals) block server-side scraping. When that happens, use the free SnapJob Chrome extension: press Alt+Shift+C on the open job tab, then Ctrl+V in JobPilot — all fields populate locally from your browser.',
            },
            {
                type: 'mockup',
                id: 'csv-conflict-diff',
                caption: 'Interactive Demo — Try filtering the pipeline cards and choosing how to resolve a duplicate CSV/Excel row (matches by Company + Role + calendar date, ignoring exact hour/minute timestamps).',
            },
            {
                type: 'steps',
                title: 'CSV / Excel Import & Smart Duplicate Conflict Resolution',
                items: [
                    {
                        title: '1. Upload CSV or Excel (.xlsx) & Map Columns',
                        body: 'Upload your spreadsheet and map columns (Company, Role, Status, Applied Date, URL, Notes). JobPilot remembers standard headers automatically.',
                    },
                    {
                        title: '2. Date-Only Duplicate Matching',
                        body: 'Because JobPilot stores full timestamps while spreadsheets usually contain calendar dates (e.g. 2026-03-14), duplicate detection compares Company + Role + Calendar Date only — never failing because of hour/minute differences.',
                    },
                    {
                        title: '3. Choose Per-Conflict or Bulk Resolution',
                        body: 'When a matching row is detected, inspect exact field differences and choose: Keep Existing (skip), Merge & Overwrite (updates changed fields like Status while preserving rich existing data like JD notes if the CSV cell is blank), or Add as New.',
                    },
                ],
            },
        ],
    },

    {
        id: 'cv-editor',
        chapterId: 'core-workspace',
        title: 'CV Editor, Designs & Formatting',
        shortTitle: 'CV Editor',
        badge: 'Core',
        capabilityTag: 'No AI Needed',
        summary: 'Manage up to 10 CV versions, import PDF/DOCX with instant Review & Auto-Fix, reorder sections freely, and export 6 ATS-friendly visual designs.',
        appLink: { tab: 'cv-editor', label: 'Open CV Editor' },
        keywords: ['cv', 'resume', 'cv editor', 'cv design', 'missing education', 'missing experience', 'garbled pdf', 'import cv', 'review and auto-fix', 'default cv', 'versions', 'reorder sections', 'ats', 'hebrew', 'unicode', 'pdf export', 'formatting'],
        blocks: [
            {
                type: 'mockup',
                id: 'cv-formatting',
                caption: 'Interactive Demo — Compare Unstructured vs. Properly Formatted CV content (why headings & bullets matter for all 6 CV Designs) and test reordering sections.',
            },
            {
                type: 'steps',
                title: 'Managing CV Versions & Clean Imports',
                items: [
                    {
                        title: 'Up to 10 Versions + Starred Default CV',
                        body: 'Store tailored variants (e.g., "Master Full-Stack", "Frontend Focus", "AI Engineer"). Click the star icon to set your Active Default CV — used automatically by Role-Fit, Candidate Data, and Tailoring.',
                    },
                    {
                        title: 'Import PDF / DOCX → Review & Auto-Fix Preview',
                        body: 'Whenever you upload a CV, JobPilot displays a Review & Auto-Fix modal showing every detected section (Personal Info, Summary, Experience, Education, Skills, Projects) before saving, so you can fix misplaced lines or headings immediately.',
                    },
                    {
                        title: 'Vertical vs. Horizontal Split & Drag-to-Reorder',
                        body: 'Switch between vertical stacked editing and side-by-side preview. Drag sections (or use Up/Down arrows) to place Projects or Education above Experience whenever it strengthens your story.',
                    },
                    {
                        title: '6 ATS-Friendly CV Designs vs. Classic PDF',
                        body: 'Export clean, machine-readable PDFs in 6 curated layouts (Modern, Classic, Executive, Minimal, Tech, Compact) — all supporting full Unicode & Hebrew characters — or download the Classic plain PDF.',
                    },
                ],
            },
            {
                type: 'callout',
                tone: 'best',
                title: 'How to Ensure Every CV Design Shows Experience & Education',
                body: 'Put each role or degree on a bold heading line (e.g., "Senior Engineer | Wiz | 2023 – Present"), follow with bullet points ("• Built..."), and separate Skills by category ("Frontend: React, TypeScript"). Even if a section uses freeform text without structured dates, JobPilot automatically falls back to preserving your raw HTML bullets so nothing disappears.',
            },
        ],
    },

    {
        id: 'interview-insights',
        chapterId: 'core-workspace',
        title: 'Interview Insights & Flashcards',
        shortTitle: 'Interview Insights',
        badge: 'Core',
        capabilityTag: 'Optional AI',
        summary: 'Log structured multi-round feedback right after each interview, review organized Company Dossiers, drill with Flashcards, and uncover recurring patterns.',
        appLink: { tab: 'interview', label: 'Open Interview Insights' },
        keywords: ['interview', 'interview insights', 'add insight', 'dossier', 'company dossier', 'rounds', 'keep doing', 'to improve', 'decision', 'passed', 'failed', 'pending', 'flashcards', 'linked application', 'ai pattern analysis', 'feedback'],
        blocks: [
            {
                type: 'mockup',
                id: 'interview-dossier',
                caption: 'Interactive Demo — Edit the Decision or click "Save Round to Dossier" on the left form, then switch round tabs ("HR Screen", "Technical", "All Rounds") in the resulting Company Dossier on the right.',
            },
            {
                type: 'fields',
                title: 'Add Interview Insight Form — Every Field Explained',
                intro: 'Click "+ Add Insight" on the Interview Insights page (or "Fill Insights" from an upcoming interview on the Dashboard to pre-link the application).',
                items: [
                    {
                        name: 'Linked Application',
                        desc: 'Connects this interview round to an existing job in your Applications Tracker. Linking enables multi-round grouping under one Company Dossier and updates your interview history.',
                        example: 'Wix — Senior Frontend Engineer',
                    },
                    {
                        name: 'Company Name',
                        required: true,
                        desc: 'Auto-fills when you pick a Linked Application. All rounds for the same company collapse into a single rail entry on the left so you can review your entire interview journey in one place.',
                        example: 'Wix',
                    },
                    {
                        name: 'Stage / Round',
                        required: true,
                        desc: 'Label the interview type so round tabs stay crystal clear (e.g., HR Screen, Technical Interview, System Design, Hiring Manager, Final Loop).',
                        example: 'Technical Interview',
                    },
                    {
                        name: 'Interview Date',
                        desc: 'Orders rounds chronologically inside the Company Dossier and aligns with your Dashboard schedule.',
                        example: '2026-03-19',
                    },
                    {
                        name: 'Round Decision (Pending / Passed / Failed)',
                        desc: 'Color-codes the round tab pill (amber Pending, green ✓ Passed, red ✕ Failed) so you immediately see where you advance and where rounds stall.',
                        example: 'Passed',
                    },
                    {
                        name: 'Keep Doing (One takeaway per line)',
                        desc: 'Write each strength on its own line. Each line becomes a separate green card in the Dossier, a dedicated item in the "All Keep" feed, and an individual study Flashcard.',
                        example: 'Drew clean React state flow diagram before coding\nClarified edge cases and complexity upfront',
                    },
                    {
                        name: 'To Improve (One gap per line)',
                        desc: 'Write each improvement point on its own line. Each line becomes a separate amber card in the Dossier, appears in "All Improve", and turns into a pre-interview Flashcard reminder.',
                        example: 'Practice memoization trade-offs under time pressure\nPrepare tighter 2-minute STAR story for conflict resolution',
                    },
                ],
            },
            {
                type: 'mockup',
                id: 'interview-flashcards',
                caption: 'Interactive Demo — Flip through your auto-generated Keep & Improve Flashcards 10 minutes before your next interview.',
            },
            {
                type: 'callout',
                tone: 'tip',
                title: 'Cross-Company Views & Optional AI Pattern Analysis',
                body: 'Switch the top view from Company Dossiers to "All Keep", "All Improve", or "Flashcards" to study across every company at once. If you connect an AI key in Settings, click "AI Pattern Analysis" to synthesize your top recurring strengths and blind spots across all rounds.',
            },
        ],
    },

    {
        id: 'network',
        chapterId: 'core-workspace',
        title: 'Network Edge & Referrals',
        shortTitle: 'Network Edge',
        badge: 'Core',
        capabilityTag: 'No AI Needed',
        summary: 'Organize warm contacts, import your LinkedIn connections in seconds, visualize intro paths, and surface referrals automatically across JobPilot.',
        appLink: { tab: 'network', label: 'Open Network Edge' },
        keywords: ['network', 'contacts', 'referrals', 'linkedin csv', 'connections', 'via connector', 'network map', 'grid', 'graph', 'outreach', 'warm intro'],
        blocks: [
            {
                type: 'mockup',
                id: 'network-flow',
                caption: 'How one Network Edge contact automatically powers Applications, Auto Search, and Analytics.',
            },
            {
                type: 'steps',
                title: 'Building & Using Your Referral Graph',
                items: [
                    {
                        title: '1. Add Contacts or Import LinkedIn Connections CSV',
                        body: 'Add individual contacts with Company, Role, Relationship, and an optional "Via" connector (who introduced you). To bulk-import, export your Connections.csv from LinkedIn Data Privacy settings and drop it into Network Edge.',
                    },
                    {
                        title: '2. Switch Between Card Grid & Interactive Network Map',
                        body: 'Use Grid view for fast search and filtering by company, or switch to the interactive D3 Network Map to visually trace second-degree intro paths ("You → Daniel → Maya @ Wiz").',
                    },
                    {
                        title: '3. Automatic Cross-App Referral Intelligence',
                        body: 'Once a contact is saved, JobPilot automatically suggests their company in Auto Search Career Sites, highlights matching job alerts with a referral badge, offers autocomplete in "+ New Application", and measures your Referral Lift in Analytics.',
                    },
                ],
            },
        ],
    },

    {
        id: 'analytics',
        chapterId: 'core-workspace',
        title: 'Analytics & Funnel Insights',
        shortTitle: 'Analytics',
        badge: 'Core',
        capabilityTag: 'No AI Needed',
        summary: 'Measure conversion rates, cycle times, monthly momentum, Role-Fit correlation, and referral impact with zero manual spreadsheets.',
        appLink: { tab: 'analytics', label: 'Open Analytics' },
        keywords: ['analytics', 'funnel', 'by company', 'by app', 'conversion', 'cycle time', 'time to first interview', 'time to reject', 'monthly volume', 'fit correlation', 'referral lift', 'kpi', 'metrics'],
        blocks: [
            {
                type: 'mockup',
                id: 'analytics-funnel',
                caption: 'Interactive Demo — Toggle between "Overall (By Company)" and "Current Snapshot (By App)" to see how multiple applications to the same company are counted.',
            },
            {
                type: 'steps',
                title: 'Reading Your Key Job-Search Metrics',
                items: [
                    {
                        title: 'Overall (By Company) vs. Current Snapshot (By App)',
                        body: '"By Company" deduplicates multiple roles at the same employer so your true employer conversion rate isn\'t skewed. "By App" shows the live distribution of every individual application row.',
                    },
                    {
                        title: 'Cycle-Time KPIs',
                        body: 'Track Time to 1st Interview, Avg. & Longest Process Cycle, and Avg. Time to Reject — helping you spot ghosted applications early and benchmark response speeds.',
                    },
                    {
                        title: 'Monthly Volume, Fit Score Correlation & Referral Impact',
                        body: 'Compare your weekly/monthly application pace against interview outcomes, verify whether higher Role-Fit scores convert better, and quantify how much referrals boost your interview rate.',
                    },
                ],
            },
        ],
    },

    // =========================================================================
    // CHAPTER 3: POWER TOOLS & AUTOMATIONS
    // =========================================================================
    {
        id: 'candidate-data',
        chapterId: 'power-tools',
        title: 'Candidate Data (Fit & AI Context)',
        shortTitle: 'Candidate Data',
        badge: 'Power',
        capabilityTag: 'No AI Needed',
        summary: 'Your structured source of truth — powers offline deterministic Role-Fit scoring and keeps AI CV tailoring 100% truthful to your real experience.',
        appLink: { tab: 'candidate-data', label: 'Open Candidate Data' },
        keywords: ['candidate data', 'profile', 'skills', 'target roles', 'years of experience', 'projects', 'portfolio', 'role fit', 'deterministic', 'default cv', 'truthful'],
        blocks: [
            {
                type: 'steps',
                title: 'The 4 Tabs of Candidate Data',
                items: [
                    {
                        title: '1. Active Default CV',
                        body: 'Shows your starred CV version at a glance with quick links to edit or switch versions in the CV Editor.',
                    },
                    {
                        title: '2. Career & Target Roles',
                        body: 'Define target titles (e.g., "Full-Stack Engineer", "Frontend Engineer"), seniority, years of experience, and location preferences.',
                    },
                    {
                        title: '3. Core Skills Matrix',
                        body: 'List languages, frameworks, cloud tools, and domains. JobPilot matches these deterministically against every Job Description for instant offline Fit Scores.',
                    },
                    {
                        title: '4. Project Portfolio',
                        body: 'Store extra projects that don\'t fit on your 1-page Master CV. When tailoring for a specific role, JobPilot can swap in the most relevant project truthfully instead of inventing skills.',
                    },
                ],
            },
            {
                type: 'callout',
                tone: 'best',
                title: 'Why Offline Role-Fit Works Without Any AI Key',
                body: 'JobPilot computes deterministic skill overlap, title alignment, and keyword coverage locally using your Candidate Data + Active Default CV. You get instant Fit Scores on Applications and Auto Search matches at zero API cost.',
            },
        ],
    },

    {
        id: 'ai-tailoring',
        chapterId: 'power-tools',
        title: 'AI CV Tailoring Studio',
        shortTitle: 'AI CV Tailoring',
        badge: 'Power',
        capabilityTag: 'BYOK Required',
        summary: 'Tailor your CV to any job description using a transparent Deep (3-stage) or Fast pipeline, inspect the ATS Fit delta, fine-tune in an isolated editor, and export in 6 themes.',
        appLink: { tab: 'tailor', label: 'Open CV Tailoring' },
        keywords: ['tailor', 'ai cv tailoring', 'ats score', 'deep mode', 'fast mode', '3-stage', 'pipeline', 'tokens', 'tailoring focus', 'full', 'skills', 'reorder', 'summary', 'studio', 'save version'],
        blocks: [
            {
                type: 'mockup',
                id: 'ai-tailor-pipeline',
                caption: 'Interactive Demo — Switch between Deep (3-Stage) and Fast (Single-Shot) modes to compare pipeline stages, token cost, and ATS Fit lift.',
            },
            {
                type: 'steps',
                title: 'Step-by-Step Tailoring Workflow',
                items: [
                    {
                        title: '1. Provide the Job Description',
                        body: 'Paste a job link and Fetch, paste the raw JD text, use SnapJob (Ctrl+V), or launch directly from an existing row in Applications Tracker.',
                    },
                    {
                        title: '2. Pick Base CV, Focus & Pipeline Mode',
                        body: 'Choose any saved CV from "My CVs" (or upload a one-off PDF). Select Focus (Full Tailor, Skills Alignment, Reorder Emphasis, or Summary Only) and pick Deep (3-Stage highest quality) or Fast (single-shot quick turnaround). Review the token estimate before running.',
                    },
                    {
                        title: '3. Refine in the 3-Tab Tailored Studio',
                        body: 'Tab 1 (Overview & ATS Score) shows keyword matches, before/after score, and exact changes made. Tab 2 (Isolated Editor) lets you tweak any bullet without touching your Master CV. Tab 3 (Export & Save) renders all 6 ATS PDF designs or saves directly as a new CV version.',
                    },
                ],
            },
            {
                type: 'callout',
                tone: 'security',
                title: 'Zero Fabrication Guardrail',
                body: 'Tailoring prompts are grounded strictly in your Base CV and Candidate Data portfolio — they reframe and prioritize your real accomplishments for the target role rather than inventing fake employers or skills.',
            },
        ],
    },

    {
        id: 'auto-search',
        chapterId: 'power-tools',
        title: 'Auto Job Search & RSS Radar',
        shortTitle: 'Auto Job Search',
        badge: 'Power',
        capabilityTag: 'No AI Needed',
        summary: 'Combine automated company career-page scraping with Google Alerts RSS feeds under one shared keyword filter and unified Job Matches queue.',
        appLink: { tab: 'search', label: 'Open Auto Search' },
        keywords: ['auto search', 'job radar', 'career sites', 'greenhouse', 'lever', 'comeet', 'ashby', 'rss', 'google alerts', 'keywords', 'exclude keywords', 'auto-pause', 'schedule', 'poll now', 'job matches'],
        blocks: [
            {
                type: 'mockup',
                id: 'auto-search-radar',
                caption: 'Interactive Demo — See how Career Sites + Google Alerts RSS merge through shared Include/Exclude Keywords, and copy ready-to-use Google Alerts queries.',
            },
            {
                type: 'steps',
                title: 'Configuring All 3 Auto Search Tabs',
                items: [
                    {
                        title: '1. Career Sites (Direct ATS Scraping)',
                        body: 'Add target company career URLs (Greenhouse, Lever, Comeet, Ashby, Workable, etc.) or click 1-click suggestions pulled from your Network Edge contacts. Set your recurring schedule and monitor health badges — broken URLs auto-pause cleanly instead of failing silently.',
                    },
                    {
                        title: '2. Google Alerts RSS Feeds',
                        body: 'Go to google.com/alerts, enter a focused search query, click "Show options", set "Deliver to" → "RSS feed", create the alert, copy the RSS icon URL, and paste it in JobPilot. Click "Poll Now" to test immediately.',
                    },
                    {
                        title: '3. Shared Include & Exclude Keywords',
                        body: 'Define Include keywords (e.g., "Frontend", "Full Stack", "React") and Exclude keywords (e.g., "Intern", "Director", "Principal", "PHP"). Both Career Sites and RSS feeds respect these shared filters automatically.',
                    },
                    {
                        title: '4. Triage the Unified Job Matches Queue',
                        body: 'Review matched jobs sorted by recency and Fit Score, see referral badges for companies where you have Network contacts, and click "+ Apply" to save directly to Applications or "Dismiss" to clear.',
                    },
                ],
            },
            {
                type: 'callout',
                tone: 'warning',
                title: 'Google Alerts RSS Pro Tip',
                body: 'Avoid narrow queries like site:linkedin.com/jobs in Google Alerts — LinkedIn blocks Google\'s alert crawler so those feeds often return 0 items. Prefer ATS domains (site:boards.greenhouse.io OR site:jobs.lever.co) or broad role + "careers" queries.',
            },
        ],
    },

    // =========================================================================
    // CHAPTER 4: SETTINGS & INTEGRATIONS
    // =========================================================================
    {
        id: 'settings-ai',
        chapterId: 'integrations',
        title: 'AI Integration (BYOK & Routing)',
        shortTitle: 'AI Integration (BYOK)',
        badge: 'Setup',
        capabilityTag: 'Optional AI',
        summary: 'Bring your own API key from free providers (Groq, Google Gemini) or paid providers (OpenAI, Anthropic Claude) with encrypted storage, per-feature routing, and automatic fallback.',
        appLink: { tab: 'settings', settingsTab: 'ai', label: 'Open AI Settings' },
        keywords: ['ai integration', 'byok', 'api key', 'groq', 'gemini', 'google gemini', 'openai', 'anthropic', 'claude', 'free tier', 'fallback', 'routing', 'rate limit', 'quota', 'encrypted', 'rss ai'],
        blocks: [
            {
                type: 'mockup',
                id: 'ai-providers-routing',
                caption: 'Interactive Demo — Filter free vs. paid LLM providers and see how Per-Feature Routing & Automatic Cross-Provider Fallback keep your workflows running.',
            },
            {
                type: 'steps',
                title: 'How to Get a Free AI Key in 60 Seconds',
                items: [
                    {
                        title: 'Groq (Recommended Free Fast Tier)',
                        body: 'Visit console.groq.com/keys → Sign in → "Create API Key" → Copy key → Paste under Settings → AI Integrations → Groq and click Save & Test.',
                    },
                    {
                        title: 'Google Gemini (Recommended Free High-Context Tier)',
                        body: 'Visit aistudio.google.com/apikey → "Create API Key" → Copy key → Paste under Settings → AI Integrations → Gemini. Pairing Groq + Gemini gives you automatic free cross-provider fallback!',
                    },
                    {
                        title: 'OpenAI & Anthropic Claude (Optional Paid Tiers)',
                        body: 'Create keys in platform.openai.com/api-keys or console.anthropic.com/settings/keys if you want frontier models for Deep CV Tailoring.',
                    },
                    {
                        title: 'Per-Feature Routing & RSS AI Toggle',
                        body: 'Assign your preferred provider per feature (CV Tailoring, Interview Insights, Email Classification, RSS Filtering). You can also set RSS AI to "Disabled" to rely purely on zero-cost keyword filtering.',
                    },
                ],
            },
            {
                type: 'callout',
                tone: 'security',
                title: 'Key Encryption & Automatic Fallback',
                body: 'All API keys are encrypted at rest on the backend and never exposed back to the browser. If your primary provider hits a temporary 429 rate limit or daily quota, JobPilot automatically falls back to your next configured healthy provider.',
            },
        ],
    },

    {
        id: 'settings-email',
        chapterId: 'integrations',
        title: 'Email Auto-Sync & Forwarding Filters',
        shortTitle: 'Email Auto-Sync',
        badge: 'Setup',
        capabilityTag: 'No AI Needed',
        summary: 'Automatically track LinkedIn applications, recruiter replies, and rejections safely using a dedicated forwarding inbox, ready-made Gmail XML filters, and IMAP App Passwords.',
        appLink: { tab: 'settings', settingsTab: 'mail', label: 'Open Mail Settings' },
        keywords: ['email sync', 'imap', 'smtp', 'forwarding', 'gmail filter', 'xml', 'app password', 'dedicated inbox', 'proxy email', 'privacy', 'auto-polling', 'linkedin auto-create', 'suggest missing', 'email logs', 'undo'],
        blocks: [
            {
                type: 'mockup',
                id: 'email-security-flow',
                caption: 'Recommended Privacy-First Architecture — JobPilot never needs access to your personal primary inbox.',
            },
            {
                type: 'steps',
                title: 'Step-by-Step Secure Email Auto-Sync Setup',
                items: [
                    {
                        title: '1. Create a Dedicated Job-Search Email (Recommended)',
                        body: 'Create a free separate Gmail/Outlook address exclusively for JobPilot (e.g. yourname.jobs.sync@gmail.com). This keeps personal, banking, and private emails completely isolated.',
                    },
                    {
                        title: '2. Forward Only Job Emails via Ready-Made Gmail Filters',
                        body: 'In Settings → Mail SMTP Integration, open the "Ready-Made Forwarding Filters" panel. Enter your dedicated forwarding address, click "Download jobpilot-gmail-filters.xml" (or copy the 2 merged queries), and import it in Gmail → Settings → Filters and Blocked Addresses → Import filters.',
                        example: 'Important: First add & verify your forwarding address in Gmail → Settings → Forwarding and POP/IMAP so Gmail enables the forwarding action on imported filters.',
                    },
                    {
                        title: '3. Generate an IMAP App Password',
                        body: 'Enable 2-Step Verification on the dedicated inbox, then create an App Password (myaccount.google.com/apppasswords for Gmail). Never enter your main account password.',
                    },
                    {
                        title: '4. Configure Automation Toggles & Test Connection',
                        body: 'Enter the dedicated email and App Password (IMAP host & port 993 auto-fill for Gmail, Outlook, and Yahoo), choose your Poll Interval, toggle Auto-Polling / Auto-Create LinkedIn / Suggest Missing Applications, click "Test Connection", then "Save Settings".',
                    },
                ],
            },
            {
                type: 'mockup',
                id: 'notifications-sync',
                caption: 'What Happens When Emails Arrive — Test Suggested, Auto-Added, and Rejected notifications with live Applications Table sync & 1-click Undo.',
            },
            {
                type: 'callout',
                tone: 'tip',
                title: 'Email Logs & Deterministic + Optional AI Classification',
                body: 'Click "View Email Logs" in Mail Settings anytime to inspect processed emails, matched company, classified status, and confidence score. JobPilot classifies standard ATS & LinkedIn emails deterministically without AI, and optionally uses your AI key only for ambiguous recruiter replies.',
            },
        ],
    },

    {
        id: 'settings-snapjob',
        chapterId: 'integrations',
        title: 'SnapJob Chrome Extension',
        shortTitle: 'SnapJob Extension',
        badge: 'Setup',
        capabilityTag: 'Browser Tool',
        summary: 'Capture job postings from any site — including LinkedIn, Workday, and login-walled boards — with one shortcut and paste straight into JobPilot.',
        appLink: { tab: 'settings', settingsTab: 'extensions', label: 'Open Extensions' },
        keywords: ['snapjob', 'chrome extension', 'alt+shift+c', 'ctrl+v', 'paste', 'clipboard', 'workday', 'linkedin', 'blocked site', 'capture'],
        blocks: [
            {
                type: 'mockup',
                id: 'snapjob-shortcuts',
                caption: 'Zero Copy-Paste Workflow — Two shortcuts take a live job posting straight into a fully populated JobPilot application or CV Tailoring session.',
            },
            {
                type: 'steps',
                title: 'Installing & Using SnapJob',
                items: [
                    {
                        title: '1. Install SnapJob from Chrome Web Store',
                        body: 'Go to Settings → Extensions and click "Get SnapJob for Chrome ↗". Pin the icon if you want visual confirmation on capture.',
                    },
                    {
                        title: '2. Capture Any Job Posting (Alt + Shift + C)',
                        body: 'While viewing a role on LinkedIn, Greenhouse, Lever, Comeet, Workday, or any company careers page, press Alt + Shift + C. SnapJob extracts structured JSON (Company, Role, Location, URL, and clean Job Description) to your clipboard.',
                    },
                    {
                        title: '3. Paste Anywhere in JobPilot (Ctrl + V)',
                        body: 'Press Ctrl + V directly on the Applications page (it opens "+ New Application" pre-filled automatically) or inside the AI CV Tailoring Studio job box.',
                    },
                ],
            },
        ],
    },

    {
        id: 'settings-general',
        chapterId: 'integrations',
        title: 'General, Data Exports & Account Control',
        shortTitle: 'General & Exports',
        badge: 'Setup',
        capabilityTag: 'No AI Needed',
        summary: 'Set your timezone, export your entire workspace to Excel/Word/vCard anytime, manage guided tutorials, or permanently delete your account.',
        appLink: { tab: 'settings', settingsTab: 'general', label: 'Open General Settings' },
        keywords: ['general settings', 'timezone', 'export', 'backup', 'xlsx', 'docx', 'vcf', 'vcard', 'delete account', 'privacy', 'password', 'onboarding hub'],
        blocks: [
            {
                type: 'steps',
                title: 'Workspace Controls & Portability',
                items: [
                    {
                        title: 'Timezone Preference',
                        body: 'Set your local timezone so Dashboard calendar events, applied dates, interview timestamps, and CSV date-only duplicate checks always align with your local day.',
                    },
                    {
                        title: 'Full Data Exports (You Own Your Data)',
                        body: 'Download your Applications (.xlsx), CVs (.docx), Network Contacts (.vcf vCard), or a single Full Workspace Backup (.xlsx) whenever you want — zero lock-in.',
                    },
                    {
                        title: 'Onboarding & Tutorials Hub',
                        body: 'Re-run the Quick Setup Wizard, reset dismissed page tips, or launch any individual page arrow guide from Settings → General.',
                    },
                    {
                        title: 'Atomic Account Deletion',
                        body: 'Need to leave? Export your backup right from the confirmation modal, type DELETE, and JobPilot erases all applications, CVs, insights, contacts, encrypted keys, logs, and your login account in one atomic transaction.',
                    },
                ],
            },
        ],
    },

    // =========================================================================
    // CHAPTER 5: Q&A & TROUBLESHOOTING (FAQ)
    // =========================================================================
    {
        id: 'faq',
        chapterId: 'faq',
        title: 'Q&A & Troubleshooting',
        shortTitle: 'Q&A / FAQ',
        badge: 'FAQ',
        capabilityTag: 'Help',
        summary: 'Quick answers to the most common questions about privacy, CV formatting, CSV imports, Auto Search RSS, Email Auto-Sync, and AI keys.',
        appLink: { tab: 'dashboard', label: 'Open JobPilot' },
        keywords: ['faq', 'questions', 'troubleshooting', 'help', 'problems', 'errors', 'fix', 'why'],
        blocks: [],
    },
];

export const TUTORIAL_FAQS = [
    // General & Privacy
    {
        id: 'faq-need-ai',
        category: 'General & Privacy',
        q: 'Do I need an AI API key to use JobPilot?',
        a: 'No. Every core workspace feature — Dashboard, Applications Tracker, URL Fetch Auto-Fill, CSV/Excel import, CV Editor & 6 PDF Designs, Interview Insights & Flashcards, Network Edge, Analytics, deterministic Role-Fit scoring, Auto Job Search, and standard Email Auto-Sync — works 100% without any AI key. AI keys are only required for AI CV Tailoring and AI Interview Pattern Analysis.',
        relatedSectionId: 'welcome',
        keywords: ['free', 'no ai', 'api key required', 'cost', 'pricing'],
    },
    {
        id: 'faq-keys-encrypted',
        category: 'General & Privacy',
        q: 'Are my AI API keys and IMAP App Password encrypted?',
        a: 'Yes. Both BYOK AI keys and IMAP App Passwords are encrypted at rest on the backend before being written to the database and are never returned in plaintext to the browser. For maximum inbox isolation, we also recommend forwarding job emails into a dedicated proxy Gmail/Outlook account.',
        relatedSectionId: 'settings-email',
        keywords: ['security', 'encrypted', 'safe', 'imap password', 'privacy', 'api key'],
    },
    {
        id: 'faq-export-everything',
        category: 'General & Privacy',
        q: 'Can I export all my data or delete my account permanently?',
        a: 'Yes. In Settings → General you can export individual files (Applications .xlsx, CVs .docx, Contacts .vcf) or a Full Workspace Excel backup at any time. Permanent Account Deletion atomically removes all workspace records, encrypted credentials, logs, and your authentication user.',
        relatedSectionId: 'settings-general',
        keywords: ['export', 'backup', 'delete account', 'lock-in', 'gdpr'],
    },

    // CVs & Designs
    {
        id: 'faq-cv-design-missing',
        category: 'CVs & Designs',
        q: 'Why didn\'t a CV Design show my Experience or Education sections?',
        a: 'Visual CV designs parse structured headings (e.g., bold role/company lines with dates followed by bullets). If your imported CV used non-standard layout or merged text blocks, open the CV Editor and check the Review & Auto-Fix preview to confirm headings are in the right sections. JobPilot also includes a plain-HTML fallback so even unstructured Experience/Education content still renders in designs.',
        relatedSectionId: 'cv-editor',
        keywords: ['cv design', 'missing experience', 'missing education', 'blank section', 'jsonresume', 'template'],
    },
    {
        id: 'faq-cv-garbled',
        category: 'CVs & Designs',
        q: 'My imported PDF had garbled text or missed personal contact details — how do I fix it?',
        a: 'Multi-column PDFs or decorative Canva/Figma exports sometimes embed text boxes out of reading order or place phone/email inside vector graphics. Use the post-import Review & Auto-Fix panel to verify your Personal Info fields and reorder or merge sections, or import the original .docx file when available for cleaner text extraction.',
        relatedSectionId: 'cv-editor',
        keywords: ['garbled', 'personal info', 'pdf import', 'canva', 'multi-column', 'docx', 'hebrew'],
    },
    {
        id: 'faq-cv-limit',
        category: 'CVs & Designs',
        q: 'How many CV versions can I store, and what does the Star icon do?',
        a: 'You can keep up to 10 CV versions per account. The version marked with the active Star is your Default CV — JobPilot uses it automatically for offline Role-Fit scoring, Candidate Data context, and as the default starting point in AI CV Tailoring.',
        relatedSectionId: 'cv-editor',
        keywords: ['cv limit', '10 versions', 'default cv', 'star', 'master cv'],
    },

    // Applications & CSV
    {
        id: 'faq-csv-dates',
        category: 'Applications & CSV',
        q: 'How does CSV/Excel duplicate detection handle dates and existing notes?',
        a: 'JobPilot compares Company + Role + calendar date only (ignoring exact hour/minute timestamps stored internally), so re-importing the same spreadsheet reliably flags duplicates. Choosing "Merge & Overwrite" updates changed columns like Status while preserving existing rich fields (such as your full Job Description or notes) if the imported CSV cell is empty.',
        relatedSectionId: 'applications',
        keywords: ['csv duplicate', 'excel import', 'date mismatch', 'hour', 'overwrite', 'merge', 'conflict'],
    },
    {
        id: 'faq-url-fetch-failed',
        category: 'Applications & CSV',
        q: 'Why did "Fetch Auto-Fill" fail on a job link?',
        a: 'Some portals (Workday, login-walled LinkedIn URLs, or Cloudflare-protected career pages) block automated server-side fetches. Install the free SnapJob Chrome Extension, press Alt+Shift+C while viewing the job in your own browser, and press Ctrl+V in JobPilot — it extracts the exact page content locally.',
        relatedSectionId: 'settings-snapjob',
        keywords: ['fetch autofill', 'failed', 'blocked', 'cloudflare', 'workday', 'linkedin', 'snapjob'],
    },
    {
        id: 'faq-new-app-overwrites',
        category: 'Applications & CSV',
        q: 'Will "Fetch Auto-Fill" overwrite fields I already typed?',
        a: 'No. Fetch Auto-Fill only populates empty fields (Company, Role, Location, Description). Any field or personal note you already typed in the New Application form is left untouched.',
        relatedSectionId: 'applications',
        keywords: ['autofill', 'overwrite', 'notes', 'new application'],
    },

    // Interview Insights
    {
        id: 'faq-interview-multi-round',
        category: 'Interview Insights',
        q: 'How do multiple interview rounds group into one Company Dossier?',
        a: 'Link each round to the same Application (or use the exact same Company Name) and give each entry its Stage/Round label (e.g., "HR Screen", "Technical Interview", "System Design"). JobPilot automatically groups them under one company in the left rail with clickable round tabs and an "All Rounds" rollup.',
        relatedSectionId: 'interview-insights',
        keywords: ['multi-round', 'company dossier', 'rounds', 'tabs', 'linked application'],
    },
    {
        id: 'faq-interview-flashcards',
        category: 'Interview Insights',
        q: 'How do Flashcards get created from my Interview Insights?',
        a: 'Every separate line you enter in "Keep Doing" or "To Improve" automatically becomes its own card in the Flashcards study deck (tagged with company, round, and Keep/Improve badge). Writing one clear takeaway per line produces the sharpest cards.',
        relatedSectionId: 'interview-insights',
        keywords: ['flashcards', 'keep doing', 'to improve', 'lines', 'study'],
    },

    // Auto Search & RSS
    {
        id: 'faq-source-auto-paused',
        category: 'Auto Search & RSS',
        q: 'Why did one of my Career Sites or RSS feeds show "Auto-Paused"?',
        a: 'To avoid wasting background cycles on dead links or blocked domains, JobPilot automatically pauses a source after repeated consecutive fetch failures and displays a health badge explaining why. Fix or replace the URL and toggle it back on (or click "Poll Now") to resume.',
        relatedSectionId: 'auto-search',
        keywords: ['auto-paused', 'health badge', 'failed', 'career site', 'rss error'],
    },
    {
        id: 'faq-google-alerts-linkedin',
        category: 'Auto Search & RSS',
        q: 'Why does a Google Alerts RSS feed with site:linkedin.com/jobs return 0 jobs?',
        a: 'LinkedIn actively restricts automated crawling of its job pages, so Google Alerts rarely indexes fresh LinkedIn listings. Instead, target ATS boards (site:boards.greenhouse.io OR site:jobs.lever.co OR site:comeet.com) or broad keyword + "careers" queries, and let JobPilot\'s Shared Include/Exclude Keywords filter the matches.',
        relatedSectionId: 'auto-search',
        keywords: ['google alerts', 'rss', '0 items', 'linkedin', 'query', 'greenhouse'],
    },

    // Email Auto-Sync
    {
        id: 'faq-gmail-xml-forwarding',
        category: 'Email Auto-Sync',
        q: 'Why didn\'t Gmail automatically enable forwarding after I imported the XML file?',
        a: 'Gmail security requires you to add and verify the destination email under Gmail → Settings → Forwarding and POP/IMAP BEFORE importing a filter XML that forwards mail. If you imported the XML first, verify the forwarding address in Gmail, then edit the imported filter and check "Forward it to" (or re-import the XML).',
        relatedSectionId: 'settings-email',
        keywords: ['gmail', 'xml', 'forwarding', 'filter', 'verify', 'not forwarding'],
    },
    {
        id: 'faq-email-misclassified',
        category: 'Email Auto-Sync',
        q: 'What if Email Auto-Sync misclassifies a recruiter email or marks the wrong status?',
        a: 'Every automatic status change and auto-added application appears in your Dashboard Notifications with a 1-click "Undo" button that immediately reverts the application back to its prior status (or removes an auto-created row). You can also inspect the raw match in Settings → Mail → View Email Logs.',
        relatedSectionId: 'dashboard',
        keywords: ['misclassified', 'wrong status', 'undo', 'rejected', 'email logs', 'revert'],
    },
    {
        id: 'faq-gmail-app-password',
        category: 'Email Auto-Sync',
        q: 'Why does Test Connection say "Authentication failed" with my Gmail password?',
        a: 'Google blocks normal account passwords over IMAP. Turn on 2-Step Verification on your dedicated Gmail account, visit myaccount.google.com/apppasswords, generate a 16-character App Password labeled "JobPilot", and paste that into the App Password field.',
        relatedSectionId: 'settings-email',
        keywords: ['authentication failed', 'app password', 'imap', 'gmail', '2fa', 'test connection'],
    },

    // AI & Quota
    {
        id: 'faq-ai-rate-limit',
        category: 'AI & Quota',
        q: 'What happens if Groq or Google Gemini hits a free-tier rate limit?',
        a: 'If you have more than one provider configured (for example, both Groq and Gemini free keys), JobPilot automatically detects 429 / quota errors and retries your request on your next healthy provider. If only one provider is set, you\'ll see a clear quota notice and can retry once the short cooldown resets.',
        relatedSectionId: 'settings-ai',
        keywords: ['rate limit', '429', 'quota', 'groq', 'gemini', 'fallback', 'error'],
    },
    {
        id: 'faq-role-fit-no-ai',
        category: 'AI & Quota',
        q: 'Why does Role-Fit Score work even when I haven\'t added an AI key?',
        a: 'JobPilot\'s Role-Fit scorer is deterministic by design: it matches normalized skills, target titles, and keywords from your Candidate Data and Active Default CV against the job description. That makes it instantaneous, repeatable, and 100% free.',
        relatedSectionId: 'candidate-data',
        keywords: ['role fit', 'fit score', 'deterministic', 'without ai', 'free'],
    },
];
