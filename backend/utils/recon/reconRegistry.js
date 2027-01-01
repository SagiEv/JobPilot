'use strict';

const { theworkerAdapter } = require('./theworkerAdapter');

/**
 * Extensible registry of Interview Recon sources.
 * Additional sources (e.g., Glassdoor) plug in here with the same adapter contract:
 *   { name, label, suggestCompanies(query, opts), fetchInterviews(target, opts) }
 */
const DEFAULT_ADAPTERS = new Map([
    [theworkerAdapter.name, theworkerAdapter],
]);

const getAdapter = (sourceName, registry = DEFAULT_ADAPTERS) => {
    if (!sourceName) return null;
    return registry.get(String(sourceName).toLowerCase()) || null;
};

const listAdapters = (sourceNames = null, registry = DEFAULT_ADAPTERS) => {
    if (!Array.isArray(sourceNames) || sourceNames.length === 0) {
        return Array.from(registry.values());
    }
    return sourceNames
        .map((name) => getAdapter(name, registry))
        .filter(Boolean);
};

const isAdapterAvailable = (adapter, context = {}) => {
    if (!adapter) return false;
    if (typeof adapter.isAvailableForContext === 'function') {
        return Boolean(adapter.isAvailableForContext(context));
    }
    return true;
};

const listAvailableAdapters = (sourceNames = null, context = {}, registry = DEFAULT_ADAPTERS) => {
    return listAdapters(sourceNames, registry).filter((adapter) => isAdapterAvailable(adapter, context));
};

module.exports = {
    DEFAULT_ADAPTERS,
    getAdapter,
    listAdapters,
    isAdapterAvailable,
    listAvailableAdapters,
};
