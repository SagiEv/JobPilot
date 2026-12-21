import { checkHealth } from './dataService';

export const checkBackendHealth = async () => {
    return await checkHealth();
};