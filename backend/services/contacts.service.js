const contactRepository = require('../repositories/contacts.repository');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

const getAllContacts = async (userId, supabaseClient) => {
    const { data, error } = await contactRepository.findAll(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const createContact = async (userId, data, supabaseClient) => {
    const { allowDuplicate = false, ...contactPayload } = data || {};

    if (!allowDuplicate && contactPayload.name) {
        const lookup = await contactRepository.findByName(userId, contactPayload.name, supabaseClient);
        if (lookup?.error) {
            throw new AppError(lookup.error.message, lookup.error.status || 400, lookup.error.code);
        }
        const existing = Array.isArray(lookup?.data) ? lookup.data : [];
        if (existing.length > 0) {
            throw new AppError(
                `A contact named "${contactPayload.name}" already exists.`,
                409,
                'DUPLICATE_CONTACT',
                { existing }
            );
        }
    }

    const { data: newContact, error } = await contactRepository.create(userId, contactPayload, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return newContact;
};

const updateContact = async (userId, id, data, supabaseClient) => {
    const { data: updatedContact, error } = await contactRepository.update(userId, id, data, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return updatedContact;
};

const deleteContact = async (userId, id, supabaseClient) => {
    const { error } = await contactRepository.remove(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true };
};

const bulkCreateContacts = async (userId, contacts, supabaseClient) => {
    const validContacts = Array.isArray(contacts)
        ? contacts
            .filter((c) => c && typeof c === 'object' && String(c.name || '').trim().length > 0)
            .map((c) => ({
                ...c,
                name: String(c.name).trim(),
            }))
        : [];
    if (validContacts.length === 0) {
        throw new AppError('No valid contacts found to import.', 400, 'EMPTY_CONTACTS_IMPORT');
    }
    const { data, error } = await contactRepository.bulkInsert(userId, validContacts, supabaseClient);
    if (error) {
        logger.error({ err: error, userId }, 'Bulk insert contacts failed');
        throw error;
    }
    return { success: true, count: data ? data.length : 0 };
};

module.exports = {
    getAllContacts,
    createContact,
    updateContact,
    deleteContact,
    bulkCreateContacts
};