// This replaces your root api.js. It handles the token memory and the interceptor for the entire app
import axios from 'axios';
import { supabase } from '../supabaseClient';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export const BACKEND_UNREACHABLE_EVENT = 'jobpilot:backend-unreachable';
export const BACKEND_REACHABLE_EVENT = 'jobpilot:backend-reachable';

const BACKEND_DOWN_STATUSES = new Set([502, 503, 504]);

export const isBackendUnavailableError = (error) => {
    if (!error) return false;
    if (axios.isCancel(error) || error.code === 'ERR_CANCELED') return false;
    if (!error.response) return true;
    return BACKEND_DOWN_STATUSES.has(error.response.status);
};

// One single instance for the whole app
const apiClient = axios.create({
    baseURL: API_URL,
    headers: { 'Content-Type': 'application/json' }
});

// Memory storage for the JWT
let accessToken = null;

// Refresh lock & queue to prevent concurrent refresh token rotation
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
    failedQueue.forEach(({ resolve, reject }) => {
        error ? reject(error) : resolve(token);
    });
    failedQueue = [];
};

export const setAccessToken = (token) => {
    accessToken = token;
    if (import.meta.env.DEV) {
        window.accessToken = token; // Dev-only console debugging
    }
};

export const getAccessToken = () => accessToken;

// REQUEST INTERCEPTOR
apiClient.interceptors.request.use(async (config) => {
    // Skip session lookup for lightweight health probes
    if (!config._skipAuthRefresh) {
        // If memory is empty (page refresh), pull from Supabase session
        if (!accessToken) {
            const { data } = await supabase.auth.getSession();
            if (data?.session) {
                accessToken = data.session.access_token;
            }
        }

        if (accessToken) {
            config.headers.Authorization = `Bearer ${accessToken}`;
        }
    }

    // Prevent Axios from serializing FormData as JSON via the default application/json header;
    // clearing Content-Type lets the browser generate multipart/form-data with its boundary.
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
        if (typeof config.headers?.setContentType === 'function') {
            config.headers.setContentType(false);
        } else if (config.headers) {
            delete config.headers['Content-Type'];
            delete config.headers['content-type'];
        }
    }
    // console.log("Request config: ", config);
    return config;
}, (error) => Promise.reject(error));

export const formatApiErrorData = (data) => {
    if (!data || typeof data !== 'object') return;
    if (data.status === 'error' && Array.isArray(data.details) && data.details.length > 0) {
        const issues = data.details
            .map((d) => (typeof d?.issue === 'string' ? d.issue.trim() : ''))
            .filter(Boolean);
        const formatted = issues.length === 1
            ? issues[0]
            : issues.length > 1
                ? issues.join('. ')
                : null;
        if (formatted) {
            data.error = formatted;
            if (!data.message || /^(Invalid request data|Validation failed)$/i.test(String(data.message).trim())) {
                data.message = formatted;
            }
        } else if (!data.error && data.message) {
            data.error = data.message;
        }
    } else if (!data.error && data.message) {
        data.error = data.message;
    }
};

// RESPONSE INTERCEPTOR (Handling Token Expired/401 & Backend Outage Signals)
apiClient.interceptors.response.use(
    (response) => {
        if (!response?.config?._skipMaintenanceTrigger && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(BACKEND_REACHABLE_EVENT));
        }
        return response;
    },
    async (error) => {
        const originalRequest = error.config;
        if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !originalRequest._skipAuthRefresh) {
            originalRequest._retry = true;

            // If a refresh is already in-flight, queue this request
            if (isRefreshing) {
                return new Promise((resolve, reject) => {
                    failedQueue.push({ resolve, reject });
                }).then((token) => {
                    originalRequest.headers.Authorization = `Bearer ${token}`;
                    return apiClient(originalRequest);
                });
            }

            isRefreshing = true;
            try {
                const { data } = await supabase.auth.refreshSession();
                if (data?.session) {
                    accessToken = data.session.access_token;
                    localStorage.setItem('refresh_token', data.session.refresh_token);
                    originalRequest.headers.Authorization = `Bearer ${accessToken}`;
                    processQueue(null, accessToken);
                    return apiClient(originalRequest);
                } else {
                    processQueue(new Error('Refresh failed'));
                }
            } catch (refreshError) {
                processQueue(refreshError);
            } finally {
                isRefreshing = false;
            }
        }

        if (!originalRequest?._skipMaintenanceTrigger && isBackendUnavailableError(error) && typeof window !== 'undefined') {
            window.dispatchEvent(
                new CustomEvent(BACKEND_UNREACHABLE_EVENT, {
                    detail: {
                        status: error.response?.status ?? null,
                        data: error.response?.data ?? null,
                    },
                })
            );
        }

        // Format Zod validation errors for easier consumption by hooks
        formatApiErrorData(error.response?.data);

        return Promise.reject(error);
    }
);

export default apiClient;