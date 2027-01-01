'use strict';

/**
 * Standalone POC CLI runner for Company Intel.
 *
 * Usage:
 *   node backend/scripts/pocRecon.js "ExampleCorp"
 *   node backend/scripts/pocRecon.js "ExampleCorp" --role "C# Backend Developer" --info "C# .NET SQL Microservices"
 *   node backend/scripts/pocRecon.js "ExampleCorp" --refresh-catalog --force-refresh --save-json
 */
const fs = require('fs');
const path = require('path');
const { theworkerAdapter } = require('../utils/recon/theworkerAdapter');
const { scoreReconItems } = require('../utils/recon/relevanceScorer');

const parseArgs = (argv) => {
    const args = {
        query: '',
        role: '',
        info: '',
        limit: 8,
        maxPages: 20,
        refreshCatalog: false,
        forceRefresh: false,
        saveJson: false,
    };

    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (token === '--role' && argv[i + 1]) {
            args.role = argv[++i];
        } else if (token === '--info' && argv[i + 1]) {
            args.info = argv[++i];
        } else if (token === '--limit' && argv[i + 1]) {
            args.limit = Number(argv[++i]) || 8;
        } else if (token === '--max-pages' && argv[i + 1]) {
            args.maxPages = Number(argv[++i]) || 20;
        } else if (token === '--refresh-catalog') {
            args.refreshCatalog = true;
        } else if (token === '--force-refresh') {
            args.forceRefresh = true;
        } else if (token === '--save-json') {
            args.saveJson = true;
        } else if (!token.startsWith('--') && !args.query) {
            args.query = token;
        }
    }

    return args;
};

const run = async () => {
    const args = parseArgs(process.argv.slice(2));
    const query = args.query;
    if (!query) {
        console.error('Usage: node backend/scripts/pocRecon.js "<CompanyName>" [--role "..."] [--info "..."]');
        process.exit(1);
    }

    const tSuggest0 = Date.now();
    const suggestions = await theworkerAdapter.suggestCompanies(query, {
        limit: args.limit,
        forceRefresh: args.refreshCatalog,
    });
    const suggestMs = Date.now() - tSuggest0;
    const meta = theworkerAdapter.getCatalogMeta();

    console.log(`\n=== Interview Recon POC: "${query}" ===`);
    console.log(`Catalog: ${meta.count} companies (age: ${meta.ageMs ? Math.round(meta.ageMs / 1000) : 0}s, search: ${suggestMs}ms)`);
    console.log(`\nTop ${suggestions.length} suggestions:`);
    suggestions.forEach((s, idx) => {
        console.log(`  ${idx + 1}. [${s.matchScore}] ${s.displayName}${s.englishAlias ? ` (${s.englishAlias})` : ''} -> ${s.sourceId}`);
    });

    if (suggestions.length === 0) {
        console.log('\nNo matching company found.');
        return;
    }

    // Gather from top strong matches (>= 0.85) or top 1
    const selected = suggestions.filter((s) => s.matchScore >= 0.85).slice(0, 3);
    const targets = selected.length > 0 ? selected : [suggestions[0]];

    console.log(`\nGathering interviews for ${targets.length} variant(s): ${targets.map((t) => t.displayName).join(', ')}`);
    const tGather0 = Date.now();
    const allItems = [];
    const seenIds = new Set();

    for (const target of targets) {
        const res = await theworkerAdapter.fetchInterviews(target, {
            maxPages: args.maxPages,
            forceRefresh: args.forceRefresh,
        });
        console.log(
            `  • ${target.displayName}: ${res.items.length} reports (${res.pagesFetched} pages, hasMore=${res.hasMorePages}, cached=${res.cached})`
        );
        for (const item of res.items) {
            if (!seenIds.has(item.externalId)) {
                seenIds.add(item.externalId);
                allItems.push(item);
            }
        }
    }
    console.log(`Total gathered: ${allItems.length} unique reports in ${Date.now() - tGather0}ms`);

    const scored = scoreReconItems(allItems, { roleTitle: args.role, jobInfo: args.info });
    const displayItems = scored.scoringContext
        ? [...scored.items].sort((a, b) => (b.relevance?.score || 0) - (a.relevance?.score || 0))
        : scored.items;

    if (scored.scoringContext) {
        console.log(
            `\nRelevance scoring context -> role="${scored.scoringContext.roleTitle || ''}", keywords=[${scored.scoringContext.extractedKeywords.join(', ')}]`
        );
    }

    console.log('\nSample top 5 reports:');
    displayItems.slice(0, 5).forEach((item, idx) => {
        const rel = item.relevance
            ? ` | score=${item.relevance.score} (${item.relevance.tier}) matched=[${[...item.relevance.matchedRoleTerms, ...item.relevance.matchedInfoKeywords].join(', ')}]`
            : '';
        console.log(`\n--- #${idx + 1}: ${item.role} (${item.interviewDate || item.postedDate || 'n/a'})${rel} ---`);
        if (item.questions) console.log(`Questions: ${item.questions.replace(/\n/g, ' / ').slice(0, 220)}`);
        if (item.processDetails) console.log(`Process: ${item.processDetails.replace(/\n/g, ' / ').slice(0, 180)}`);
    });

    if (args.saveJson) {
        const outPath = path.resolve(__dirname, `../.cache/poc-${query.replace(/[^a-z0-9]/gi, '_')}.json`);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify({ query, targets, scoringContext: scored.scoringContext, items: displayItems }, null, 2), 'utf8');
        console.log(`\nSaved JSON output to ${outPath}`);
    }
};

run().catch((err) => {
    console.error('POC Recon failed:', err);
    process.exit(1);
});
