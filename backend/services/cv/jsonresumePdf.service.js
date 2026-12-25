'use strict';

const fs = require('fs');
const puppeteer = require('puppeteer');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { mapToJsonResume } = require('./jsonresumeMapper');
const { reorderSections } = require('./jsonresumeSectionOrder');
const { applyThemePatches } = require('./jsonresumeThemePatches');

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
const IDLE_CLOSE_MS = Math.max(10_000, Number(process.env.PDF_BROWSER_IDLE_MS) || 60 * 1000); // Close idle browser after 60s to protect 956 MiB Oracle Cloud RAM
const DEFAULT_PDF_MAX_CONCURRENCY = Math.max(1, Number(process.env.PDF_MAX_CONCURRENCY) || 1);
const DEFAULT_PDF_QUEUE_TIMEOUT_MS = Math.max(1_000, Number(process.env.PDF_QUEUE_TIMEOUT_MS) || 45 * 1000);
const A4_WIDTH_PX = 794;             // 210mm @ 96 DPI
const A4_TARGET_HEIGHT_PX = 1114;    // 297mm @ 96 DPI (1122.5px) minus 8.5px anti-spill buffer
const SPACIOUS_THRESHOLD_PX = 920;   // Short CVs below ~82% height get comfortable spacious typography

// FIFO concurrency limiter for Chromium PDF rendering (prevents multi-tab RAM OOM spikes)
let pdfMaxConcurrency = DEFAULT_PDF_MAX_CONCURRENCY;
let pdfQueueTimeoutMs = DEFAULT_PDF_QUEUE_TIMEOUT_MS;
let activePdfJobs = 0;
const pdfWaitQueue = [];

function acquirePdfSlot() {
    if (activePdfJobs < pdfMaxConcurrency) {
        activePdfJobs += 1;
        return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
        const entry = { resolve, reject, timer: null, settled: false };
        entry.timer = setTimeout(() => {
            if (entry.settled) return;
            entry.settled = true;
            const idx = pdfWaitQueue.indexOf(entry);
            if (idx !== -1) pdfWaitQueue.splice(idx, 1);
            reject(new AppError('PDF generator is currently busy. Please try again in a few seconds.', 503));
        }, pdfQueueTimeoutMs);
        if (typeof entry.timer.unref === 'function') {
            entry.timer.unref();
        }
        pdfWaitQueue.push(entry);
    });
}

function releasePdfSlot() {
    while (pdfWaitQueue.length > 0) {
        const next = pdfWaitQueue.shift();
        if (next.settled) continue;
        next.settled = true;
        if (next.timer) clearTimeout(next.timer);
        next.resolve();
        return;
    }
    activePdfJobs = Math.max(0, activePdfJobs - 1);
}

async function withPdfSlot(fn) {
    await acquirePdfSlot();
    try {
        return await fn();
    } finally {
        releasePdfSlot();
    }
}

function configurePdfLimiter({ maxConcurrency, queueTimeoutMs } = {}) {
    if (maxConcurrency !== undefined) {
        pdfMaxConcurrency = Math.max(1, Number(maxConcurrency) || 1);
    }
    if (queueTimeoutMs !== undefined) {
        pdfQueueTimeoutMs = Math.max(10, Number(queueTimeoutMs) || DEFAULT_PDF_QUEUE_TIMEOUT_MS);
    }
}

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
// Reflow-aware binary search for maximum readable single-page A4 scale
//
// Chromium's page.pdf({ format: 'A4', scale: s }) widens the CSS layout
// viewport to (794 / s) before wrapping text, then scales by s. Measuring at
// width = Math.round(794 / s) finds the exact largest scale where content
// fills 95-99% of page 1 without spilling onto page 2.
// ---------------------------------------------------------------------------

async function findOptimalPdfScale(measureHeightAtScale, {
    targetHeightPx = A4_TARGET_HEIGHT_PX,
    minScale = 0.55,
    maxScale = 1.0,
    iterations = 8,
    safetyMargin = 0.005,
} = {}) {
    const heightAtMax = await measureHeightAtScale(maxScale);
    if (heightAtMax <= targetHeightPx / maxScale) {
        return maxScale;
    }

    let low = minScale;
    let high = maxScale;
    let best = minScale;

    for (let i = 0; i < iterations; i++) {
        const mid = (low + high) / 2;
        const h = await measureHeightAtScale(mid);
        if (h <= targetHeightPx / mid) {
            best = mid;
            low = mid;
        } else {
            high = mid;
        }
    }

    return Math.max(minScale, Number((best - safetyMargin).toFixed(4)));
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
        logger.warn({ themeId, fallbackTheme: DEFAULT_THEME }, '[cv.jsonresume] Unknown themeId, falling back to default');
        themeId = DEFAULT_THEME;
    }

    const resumeJson = mapToJsonResume(personalInfo, cvData);
    const renderFn = await getThemeRenderFn(themeId);

    const rawHtml = await renderFn(resumeJson);
    const orderedHtml = reorderSections(rawHtml, themeId, cvData?.sectionOrder);
    const patchedHtml = applyThemePatches(orderedHtml, themeId, resumeJson);
    return patchedHtml;
};

// ---------------------------------------------------------------------------
// PDF generation — warm browser + adaptive density + reflow-aware scale solver
// ---------------------------------------------------------------------------

const generateCvJsonResumePdf = async (personalInfo, cvData, themeId) => {
    const html = await previewCvJsonResume(personalInfo, cvData, themeId);

    return withPdfSlot(async () => {
        const browser = await getWarmBrowser();
        const page = await browser.newPage();

        const measureContentHeight = () => page.evaluate(() => {
            const bodyRect = document.body ? document.body.getBoundingClientRect().height : 0;
            const bodyScroll = document.body ? document.body.scrollHeight : 0;
            return Math.ceil(Math.max(bodyRect, bodyScroll));
        });

        const setDensityClass = (density) => page.evaluate((cls) => {
            const classes = ['jp-spacious', 'jp-compact', 'jp-dense'];
            document.body.classList.remove(...classes);
            document.documentElement.classList.remove(...classes);
            if (cls) {
                document.body.classList.add(cls);
                document.documentElement.classList.add(cls);
            }
        }, density);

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

            // Stage 1: Fit at full scale = 1.0 using spacing tiers (spacious -> normal -> compact -> dense)
            let scale = 1.0;
            let h = await measureContentHeight();

            if (h <= SPACIOUS_THRESHOLD_PX) {
                await setDensityClass('jp-spacious');
                const spaciousH = await measureContentHeight();
                if (spaciousH > A4_TARGET_HEIGHT_PX) {
                    await setDensityClass(null);
                }
            } else if (h > A4_TARGET_HEIGHT_PX) {
                await setDensityClass('jp-compact');
                h = await measureContentHeight();

                if (h > A4_TARGET_HEIGHT_PX) {
                    await setDensityClass('jp-dense');
                    h = await measureContentHeight();

                    // Stage 2: Reflow-aware binary search for the highest scale that fits 1 A4 page
                    if (h > A4_TARGET_HEIGHT_PX) {
                        scale = await findOptimalPdfScale(async (candidateScale) => {
                            const reflowWidth = Math.round(A4_WIDTH_PX / candidateScale);
                            await page.setViewport({ width: reflowWidth, height: 100 });
                            return measureContentHeight();
                        });
                    }
                }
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
    });
};

module.exports = {
    previewCvJsonResume,
    generateCvJsonResumePdf,
    closeWarmBrowser,
    findOptimalPdfScale,
    withPdfSlot,
    configurePdfLimiter,
};
