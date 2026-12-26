import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { uploadCSV } from '../services/dataService';
import { useToast } from '../components/ToastProvider';
import { getFriendlyApiError } from '../utils/inputValidation';
import { QUERY_KEYS, contactsQuery } from '../queries/queryDefinitions';

export function useContacts() {
    const queryClient = useQueryClient();
    const { addToast } = useToast() || {};
    const [isUploadingCsv, setIsUploadingCsv] = useState(false);

    const { data: contacts = [], isLoading: loading } = useQuery({
        ...contactsQuery,
        enabled: !!getAccessToken(),
    });

    const addContactMutation = useMutation({
        mutationFn: async (newContact) => {
            const { data } = await apiClient.post('/api/contacts', newContact);
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONTACTS });
        }
    });

    const updateContactMutation = useMutation({
        mutationFn: async ({ id, updatedData }) => {
            const { data } = await apiClient.put(`/api/contacts/${id}`, updatedData);
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONTACTS });
        }
    });

    const deleteContactMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/contacts/${id}`);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONTACTS });
        }
    });

    const bulkAddMutation = useMutation({
        mutationFn: async (dbData) => {
            await apiClient.post('/api/contacts/bulk', { contacts: dbData });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CONTACTS });
        }
    });

    const handleCSVUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setIsUploadingCsv(true);
        try {
            const isVcf = /\.vcf$/i.test(file.name || '');
            const result = await uploadCSV(file, 'network');

            const normalizedContacts = (result.data || [])
                .map((row) => ({
                    name: row.Contact || row.contact || row['Contact'] || row['contact'] || row.Name || row.name || '',
                    company: row['COMPANY'] || row['Company'] || row['company'] || row.Company || row.company || '',
                    phone: row['Phone Number'] || row['phone number'] || row.Phone || row.phone || '',
                    email: row['Email'] || row['email'] || row.Email || row.email || '',
                    linkedin: row['LinkedIn'] || row['linkedin'] || row.LinkedIn || row.linkedin || '',
                    link: row['Link'] || row['link'] || row['Careers Link'] || row.Link || row.link || '',
                    relation: row.relation || row.Relation || 'Contact',
                    connected_by: row['Connected By'] || row.connected_by || '',
                }))
                .filter((c) => String(c.name || '').trim().length > 0);

            if (normalizedContacts.length === 0) {
                addToast?.('No valid contacts found in the uploaded file.', 'warn');
                return;
            }

            await bulkAddMutation.mutateAsync(normalizedContacts);

            const formatLabel = isVcf ? 'vCard (.vcf)' : 'CSV';
            const suffix = result.warning ? ` (${result.warning})` : '';
            addToast?.(
                `Imported ${normalizedContacts.length} contact${normalizedContacts.length === 1 ? '' : 's'} from ${formatLabel}${suffix}`,
                'success'
            );
        } catch (error) {
            const msg = getFriendlyApiError(error, 'Please check the file and try again.');
            addToast?.(`Import failed: ${msg}`, 'error');
        } finally {
            setIsUploadingCsv(false);
            e.target.value = null;
        }
    };

    const addContact = async (newContact) => {
        if (!newContact.name.trim()) return;
        return addContactMutation.mutateAsync(newContact);
    };

    const updateContact = async (id, updatedData) => {
        return updateContactMutation.mutateAsync({ id, updatedData });
    };

    const deleteContact = async (id) => {
        const previousContacts = queryClient.getQueryData(QUERY_KEYS.CONTACTS);
        queryClient.setQueryData(QUERY_KEYS.CONTACTS, (old) => old ? old.filter(c => c.id !== id) : []);
        try {
            return await deleteContactMutation.mutateAsync(id);
        } catch (err) {
            if (previousContacts) {
                queryClient.setQueryData(QUERY_KEYS.CONTACTS, previousContacts);
            }
            addToast?.(getFriendlyApiError(err, 'Failed to delete contact.'), 'error');
            throw err;
        }
    };

    return {
        contacts,
        loading,
        isUploadingCsv: isUploadingCsv || bulkAddMutation.isPending,
        handleCSVUpload,
        addContact,
        updateContact,
        deleteContact
    };
}
