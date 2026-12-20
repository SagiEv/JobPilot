'use strict';

const fs = require('fs');
const puppeteer = require('puppeteer');
const AppError = require('../utils/AppError');
const { mapToJsonResume } = require('./jsonresume-mapper');
const { reorderSections } = require('./jsonresume-section-order');
const { applyThemePatches } = require('./jsonresume-theme-patches');

// ---------------------------------------------------------------------------
// Theme registry (authentic JSON Resume packages)
// ---------------------------------------------------------------------------

const THEME_PACKAGES = {
    claude: 'jsonresume-theme-claude',
    stackoverflow: 'jsonresume-theme-stackoverflow',
    'architects-portfolio': 'jsonresume-theme-architects-portfolio/dist',
    'data-driven': 'jsonresume-theme-data-driven/dist',
    'developer-mono': 'jsonresume-theme-developer-mono/dist',
    'sales-hunter': 'jsonresume-theme-sales-hunter/dist',
};

const DEFAULT_THEME = 'claude';
const IDLE_CLOSE_MS = 5 * 60 * 1000; // Close idle browser after 5 min to save Oracle Cloud RAM
const A4_WIDTH_PX = 794;             // 210mm @ 96 DPI
const A4_TARGET_HEIGHT_PX = 1118;    // 297mm @ 96 DPI (1122.5px) minus 4.5px anti-spill buffer

// Cache loaded theme render functions in memory (avoids re-importing on every preview/PDF)
const themeRenderCache = new Map();

async function loadTheme(pkgName) {
    if (pkgName === 'jsonresume-theme-stackoverflow') {
        return require(pkgName);
    }
    const dynamicImport = new Function('pkg', 'return import(pkg)');
    return dynamicImport(pkgName);
}

function resolveRender(themeModule) {
    if (typeof themeModule.render === 'function') return themeModule.render;
    if (themeModule.default) {
        if (typeof themeModule.default.render === 'function') return themeModule.default.render;
        if (typeof themeModule.default === 'function') return themeModule.default;
    }
    throw new AppError('Could not find a render() function in the loaded theme module.', 400);
}

async function getThemeRenderFn(themeId) {
    if (themeRenderCache.has(themeId)) {
        return themeRenderCache.get(themeId);
    }
    const pkgName = THEME_PACKAGES[themeId];
    const themeModule = await loadTheme(pkgName);
    const renderFn = resolveRender(themeModule);
    themeRenderCache.set(themeId, renderFn);
    return renderFn;
}

// ---------------------------------------------------------------------------
// Persistent warm Puppeteer browser singleton (eliminates 3-6s cold start!)
// ---------------------------------------------------------------------------

let sharedBrowserPromise = null;
let idleCloseTimer = null;

function buildPuppeteerOptions() {
    const options = {
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--no-zygote',
        ],
    };

    if (
        process.platform === 'win32' &&
        fs.existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')
    ) {
        options.executablePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    }
    return options;
}

function scheduleIdleBrowserClose() {
    if (idleCloseTimer) clearTimeout(idleCloseTimer);
    idleCloseTimer = setTimeout(async () => {
        const pending = sharedBrowserPromise;
        sharedBrowserPromise = null;
        idleCloseTimer = null;
        if (!pending) return;
        try {
            const browser = await pending;
            if (browser && typeof browser.close === 'function') {
                await browser.close();
            }
        } catch {
            // Ignore close errors on already-exited browser
        }
    }, IDLE_CLOSE_MS);
    if (typeof idleCloseTimer.unref === 'function') {
        idleCloseTimer.unref();
    }
}

async function getWarmBrowser() {
    if (sharedBrowserPromise) {
        try {
            const existing = await sharedBrowserPromise;
            if (existing && (typeof existing.connected !== 'boolean' || existing.connected)) {
                scheduleIdleBrowserClose();
                return existing;
            }
        } catch {
            sharedBrowserPromise = null;
        }
    }

    sharedBrowserPromise = puppeteer.launch(buildPuppeteerOptions()).then((browser) => {
        if (browser && typeof browser.on === 'function') {
            browser.on('disconnected', () => {
                sharedBrowserPromise = null;
                if (idleCloseTimer) {
                    clearTimeout(idleCloseTimer);
                    idleCloseTimer = null;
                }
            });
        }
        return browser;
    });

    try {
        const browser = await sharedBrowserPromise;
        scheduleIdleBrowserClose();
        return browser;
    } catch (err) {
        sharedBrowserPromise = null;
        throw err;
    }
}

async function closeWarmBrowser() {
    if (idleCloseTimer) {
        clearTimeout(idleCloseTimer);
        idleCloseTimer = null;
    }
    const pending = sharedBrowserPromise;
    sharedBrowserPromise = null;
    if (!pending) return;
    try {
        const browser = await pending;
        if (browser && typeof browser.close === 'function') {
            await browser.close();
        }
    } catch {
        // Ignore shutdown errors
    }
}

// ---------------------------------------------------------------------------
// Preview (HTML) — authentic JSON Resume theme + bug fixes + A4 styling
// ---------------------------------------------------------------------------

const previewCvJsonResume = async (personalInfo, cvData, themeId) => {
    if (!themeId || !THEME_PACKAGES[themeId]) {
        console.warn(`[cv.jsonresume] Unknown themeId "${themeId}", falling back to "${DEFAULT_THEME}"`);
        themeId = DEFAULT_THEME;
    }

    const resumeJson = mapToJsonResume(personalInfo, cvData);
    const renderFn = await getThemeRenderFn(themeId);

    const rawHtml = await renderFn(resumeJson);
    const orderedHtml = reorderSections(rawHtml, themeId);
    const patchedHtml = applyThemePatches(orderedHtml, themeId, resumeJson);
    return patchedHtml;
};

// ---------------------------------------------------------------------------
// PDF generation — fast warm browser + 2-stage 1-page A4 auto-fit (zero cutoff)
// ---------------------------------------------------------------------------

const generateCvJsonResumePdf = async (personalInfo, cvData, themeId) => {
    const html = await previewCvJsonResume(personalInfo, cvData, themeId);
    const browser = await getWarmBrowser();
    const page = await browser.newPage();

    try {
        await page.setViewport({ width: A4_WIDTH_PX, height: 100 });
        if (typeof page.emulateMediaType === 'function') {
            await page.emulateMediaType('print');
        }

        // Fast load: avoid 2-4s networkidle0 stall; cap webfont wait at 600ms
        await page.setContent(html, { waitUntil: 'domcontentloaded' });
        await Promise.race([
            page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve())).catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 600)),
        ]);

        // Stage 1: Compact spacing density first so font remains maximally readable
        // Use body.getBoundingClientRect().height (independent of viewport height!)
        const scrollHeight = await page.evaluate(() => {
            const getH = () => {
                const bodyRect = document.body ? document.body.getBoundingClientRect().height : 0;
                const bodyScroll = document.body ? document.body.scrollHeight : 0;
                return Math.ceil(Math.max(bodyRect, bodyScroll));
            };

            let h = getH();
            if (h <= 1118) return h;

            document.body.classList.add('jp-compact');
            h = getH();
            if (h <= 1118) return h;

            document.body.classList.remove('jp-compact');
            document.body.classList.add('jp-dense');
            document.documentElement.classList.add('jp-dense');
            return getH();
        });

        // Stage 2: Smooth proportional scale only if still taller than 1 A4 page
        // No artificial 0.65 cliff and no pageRanges: '1' silent truncation!
        let scale = 1;
        if (scrollHeight > A4_TARGET_HEIGHT_PX) {
            scale = Math.max(0.55, Math.min(1, (A4_TARGET_HEIGHT_PX - 4) / scrollHeight));
        }

        const pdfBuffer = await page.pdf({
            format: 'A4',
            printBackground: true,
            scale,
            margin: { top: '0mm', bottom: '0mm', left: '0mm', right: '0mm' },
            preferCSSPageSize: false,
        });

        return pdfBuffer;
    } finally {
        await page.close().catch(() => {});
    }
};

module.exports = {
    previewCvJsonResume,
    generateCvJsonResumePdf,
    closeWarmBrowser,
};
