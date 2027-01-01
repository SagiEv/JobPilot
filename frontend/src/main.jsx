import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App.jsx'
import './App.css'
import './styles/application-detail.css'
import './styles/application-search.css'
import './styles/interview-insights.css'
import './styles/recon.css'
import './styles/search-page.css'
import './styles/integration-gating.css'
import './styles/onboarding.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // Data fresh for 5 mins
      gcTime: 1000 * 60 * 30, // Keep inactive tab caches warm for 30 mins (prevents spinner reloads on tab return)
      refetchOnWindowFocus: false,
      retry: 1
    },
  },
})

import { JobProvider } from './components/JobProvider';
import { ToastProvider } from './components/ToastProvider';
import { AiHealthProvider } from './components/AiHealthProvider';
import { ConfirmProvider } from './components/ConfirmProvider';
import ErrorBoundary from './components/ErrorBoundary';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ToastProvider>
            <AiHealthProvider>
              <ConfirmProvider>
                <JobProvider>
                  <App />
                </JobProvider>
              </ConfirmProvider>
            </AiHealthProvider>
          </ToastProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
