import { describe, it, expect } from 'vitest';
import {
    getForwardingFilters,
    generateGmailFiltersXml,
    escapeXmlAttr,
} from '../gmailFilterGenerator';

describe('gmailFilterGenerator', () => {
    it('builds 2 high-precision filters including BambooHR and offer/take-home phrases', () => {
        const filters = getForwardingFilters({ includeHebrew: true });
        expect(filters).toHaveLength(2);
        expect(filters[0].query).toContain('bamboohr.com');
        expect(filters[0].query).toContain('jobs-noreply@linkedin.com');
        expect(filters[0].query).toContain('-from:{jobalerts-noreply@linkedin.com');

        expect(filters[1].query).toContain('"offer letter"');
        expect(filters[1].query).toContain('"take-home"');
        expect(filters[1].query).toContain('"מועמדותך"');
    });

    it('omits Hebrew phrases when includeHebrew is false', () => {
        const filters = getForwardingFilters({ includeHebrew: false });
        expect(filters[1].query).toContain('"your application"');
        expect(filters[1].query).not.toContain('מועמדותך');
    });

    it('generates valid personalized Gmail XML with zero hardcoded personal PII', () => {
        const xml = generateGmailFiltersXml({
            forwardTo: 'alex.jobs@gmail.com',
            label: 'JobPilot Sync',
            includeHebrew: true,
            updatedIso: '2026-12-25T17:00:00Z',
        });

        expect(xml).toContain("<?xml version='1.0' encoding='UTF-8'?>");
        expect(xml).toContain("xmlns:apps='http://schemas.google.com/apps/2006'");
        expect(xml).toContain("<apps:property name='forwardTo' value='alex.jobs@gmail.com'/>");
        expect(xml).toContain("<apps:property name='label' value='JobPilot Sync'/>");
        expect(xml).toContain('&quot;offer letter&quot;');
        expect(xml).toContain('won&apos;t be moving forward');
        expect(xml).not.toMatch(/\bsagi\b|botgezer/i);
        expect(xml).not.toContain('<author>');
    });

    it('omits forwardTo property when no forwarding email is supplied', () => {
        const xml = generateGmailFiltersXml({ forwardTo: '' });
        expect(xml).not.toContain("name='forwardTo'");
        expect(xml).toContain("<apps:property name='label' value='Job Applications'/>");
    });

    it('escapes XML special characters cleanly', () => {
        expect(escapeXmlAttr(`A & "B" <C> 'D'`)).toBe('A &amp; &quot;B&quot; &lt;C&gt; &apos;D&apos;');
    });
});
