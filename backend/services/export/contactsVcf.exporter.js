'use strict';

const AppError = require('../../utils/AppError');
const contactsRepo = require('../../repositories/contacts.repository');
const { getTodayInTimezone } = require('../../utils/timezone.util');
const { withExportSlot, resolveTimezone } = require('./exportCommon');

const escapeVcfValue = (val) =>
    String(val || '')
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .trim();

const exportContactsVcf = async (userId, supabaseClient) => {
    return withExportSlot(async () => {
        const [contactsRes, tz] = await Promise.all([
            contactsRepo.findAll(userId, supabaseClient),
            resolveTimezone(userId, supabaseClient),
        ]);
        if (contactsRes.error) throw new AppError(contactsRes.error.message, 400);

        const contacts = contactsRes.data || [];
        const today = getTodayInTimezone(tz);

        const cards = contacts.map((c) => {
            const lines = [
                'BEGIN:VCARD',
                'VERSION:3.0',
                `FN:${escapeVcfValue(c.name || 'Unnamed Contact')}`,
            ];
            if (c.company) lines.push(`ORG:${escapeVcfValue(c.company)}`);
            if (c.relation) lines.push(`TITLE:${escapeVcfValue(c.relation)}`);
            if (c.email) lines.push(`EMAIL;TYPE=INTERNET:${escapeVcfValue(c.email)}`);
            if (c.phone) lines.push(`TEL;TYPE=CELL:${escapeVcfValue(c.phone)}`);
            if (c.linkedin) lines.push(`URL;TYPE=LinkedIn:${escapeVcfValue(c.linkedin)}`);
            if (c.link) lines.push(`URL;TYPE=Careers:${escapeVcfValue(c.link)}`);
            const noteParts = [
                c.connected_by ? `Connected via: ${c.connected_by}` : '',
                'Exported from JobPilot',
            ].filter(Boolean);
            lines.push(`NOTE:${escapeVcfValue(noteParts.join(' | '))}`);
            lines.push('END:VCARD');
            return lines.join('\r\n');
        });

        const vcfText = cards.length > 0 ? `${cards.join('\r\n')}\r\n` : '';
        return {
            buffer: Buffer.from(vcfText, 'utf8'),
            filename: `JobPilot_Network_Contacts_${today}.vcf`,
            contentType: 'text/vcard; charset=utf-8',
        };
    });
};

module.exports = {
    exportContactsVcf,
};
