const TIER_LABELS = {
    strong: 'Strong Match',
    related: 'Related',
    weak: 'Weak Match',
    none: 'Other Role',
};

const formatSingleReportMarkdown = (item, index = null) => {
    const prefix = index != null ? `## ${index}. ` : '## ';
    const meta = [];
    if (item.interviewDate) meta.push(item.interviewDate);
    if (item.postedDate) meta.push(`Posted ${item.postedDate}`);
    meta.push(item.source === 'theworker' ? 'TheWorker' : (item.source || 'Source'));
    if (item.relevance && typeof item.relevance.score === 'number') {
        const tierLabel = TIER_LABELS[item.relevance.tier] || 'Scored';
        meta.push(`Relevance: ${item.relevance.score}% ${tierLabel}`);
    }

    const lines = [`${prefix}${item.role || 'Interview Report'} (${meta.join(' | ')})`];
    if (item.companyDisplay) {
        lines.push(`Company: ${item.companyDisplay}`);
    }
    if (item.questions) {
        lines.push('', '**Questions:**', item.questions.trim());
    }
    if (item.processDetails) {
        lines.push('', '**Process:**', item.processDetails.trim());
    }
    if (Array.isArray(item.answers) && item.answers.length > 0) {
        lines.push('', '**Community Answers:**');
        item.answers.forEach((ans, idx) => {
            lines.push(`${idx + 1}. ${String(ans || '').trim()}`);
        });
    }
    return lines.join('\n');
};

export const formatReconItemsAsMarkdown = (
    items = [],
    { companyLabel = '', roleTitle = '', viewLabel = '' } = {}
) => {
    if (!Array.isArray(items) || items.length === 0) return '';

    const headerLines = [];
    const titleSuffix = viewLabel ? ` (${items.length} ${viewLabel})` : ` (${items.length} reports)`;
    headerLines.push(`# Company Intel${companyLabel ? ` — ${companyLabel}` : ''}${titleSuffix}`);
    if (roleTitle) {
        headerLines.push(`Target Role: ${roleTitle}`);
    }

    const body = items.map((item, idx) => formatSingleReportMarkdown(item, items.length > 1 ? idx + 1 : null));
    return `${headerLines.join('\n')}\n\n${body.join('\n\n---\n\n')}`;
};

export const copyTextToClipboard = async (text) => {
    const str = String(text || '');
    if (!str) return false;

    if (globalThis.navigator?.clipboard?.writeText) {
        try {
            await globalThis.navigator.clipboard.writeText(str);
            return true;
        } catch {
            // Fall through to textarea fallback
        }
    }

    try {
        const doc = globalThis.document;
        if (!doc) return false;
        const ta = doc.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        doc.body.appendChild(ta);
        ta.select();
        const ok = doc.execCommand('copy');
        doc.body.removeChild(ta);
        return Boolean(ok);
    } catch {
        return false;
    }
};
