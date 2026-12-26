'use strict';

const { parseVcfText } = require('../../utils/vcardParser.util');

describe('vcardParser.util', () => {
    it('round-trips a JobPilot vCard 3.0 export accurately', () => {
        const vcf = [
            'BEGIN:VCARD',
            'VERSION:3.0',
            'FN:Dana Cohen',
            'ORG:Google',
            'TITLE:Colleague',
            'EMAIL;TYPE=INTERNET:dana@google.com',
            'TEL;TYPE=CELL:+972-50-123-4567',
            'URL;TYPE=LinkedIn:https://linkedin.com/in/danacohen',
            'URL;TYPE=Careers:https://careers.google.com',
            'NOTE:Connected via: Alex Levi | Exported from JobPilot',
            'END:VCARD',
        ].join('\r\n');

        const { records, skippedCount } = parseVcfText(vcf);
        expect(skippedCount).toBe(0);
        expect(records).toEqual([
            {
                Contact: 'Dana Cohen',
                Company: 'Google',
                Phone: '+972-50-123-4567',
                Email: 'dana@google.com',
                LinkedIn: 'https://linkedin.com/in/danacohen',
                Link: 'https://careers.google.com',
                Relation: 'Colleague',
                'Connected By': 'Alex Levi',
            },
        ]);
    });

    it('decodes vCard 2.1 Quoted-Printable Hebrew names and line unfolding', () => {
        // "דנה לוי" in UTF-8 QP
        const vcf = [
            'BEGIN:VCARD',
            'VERSION:2.1',
            'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=D7=93=D7=A0=D7=94 =',
            '=D7=9C=D7=95=D7=99',
            'ORG:Wix;Engineering',
            'TEL;CELL:0541234567',
            'EMAIL;WORK:dana@wix.com',
            'END:VCARD',
        ].join('\r\n');

        const { records } = parseVcfText(vcf);
        expect(records).toHaveLength(1);
        expect(records[0].Contact).toBe('דנה לוי');
        expect(records[0].Company).toBe('Wix');
        expect(records[0].Phone).toBe('0541234567');
        expect(records[0].Email).toBe('dana@wix.com');
        expect(records[0].Relation).toBe('Contact');
    });

    it('handles Apple iCloud itemN group prefixes, vCard 4.0 tel: URIs, and N fallback', () => {
        const vcf = [
            'BEGIN:VCARD',
            'VERSION:4.0',
            'N:Smith;Jordan;;;',
            'ORG:Stripe',
            'TEL;TYPE=cell:tel:+1-415-555-0199',
            'item1.URL:https://www.linkedin.com/in/jordansmith',
            'item1.X-ABLabel:LinkedIn',
            'item2.URL:https://stripe.com/jobs',
            'item2.X-ABLabel:Careers',
            'END:VCARD',
        ].join('\n');

        const { records } = parseVcfText(vcf);
        expect(records).toHaveLength(1);
        expect(records[0].Contact).toBe('Jordan Smith');
        expect(records[0].Phone).toBe('+1-415-555-0199');
        expect(records[0].LinkedIn).toBe('https://www.linkedin.com/in/jordansmith');
        expect(records[0].Link).toBe('https://stripe.com/jobs');
    });

    it('skips cards with missing/invalid names and warns', () => {
        const vcf = [
            'BEGIN:VCARD',
            'VERSION:3.0',
            'FN:A',
            'END:VCARD',
            'BEGIN:VCARD',
            'VERSION:3.0',
            'FN:Valid Person',
            'EMAIL:not-an-email',
            'END:VCARD',
        ].join('\r\n');

        const { records, skippedCount, parseWarning } = parseVcfText(vcf);
        expect(records).toHaveLength(1);
        expect(records[0].Contact).toBe('Valid Person');
        expect(records[0].Email).toBe('');
        expect(skippedCount).toBe(1);
        expect(parseWarning).toMatch(/Skipped 1/);
    });

    it('rejects non-vCard input with 400 error', () => {
        expect(() => parseVcfText('Name,Email\nAlice,alice@test.com')).toThrow(/Invalid vCard/i);
    });
});
