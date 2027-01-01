### Component Patterns
**Architecture:** Functional components, React Hooks (`/src/hooks`).
**State Management:** React Context API + Local State (`localStorage` 5-run ring buffers for temporary tailored CVs, generated messages, and Interview Recon history/curation via `userScopedStorage.js`). Supabase Client for auth; React Query (`@tanstack/react-query`) for server state (`useProfile`, `useCvVersions`, etc.).
**Data Fetching:** React Query relying on a centralized Axios instance (`/src/services/apiClient.js`) and `/src/services/dataService.js` for Node.js API interactions.
**Styling:** Modern CSS (global `App.css` + page-scoped stylesheets in `/src/styles/`) compatible with Vite.
**Folder Structure:** `/src/components` (Reusable UI: `EditableCVField`, `CVDesignPreview`, `CvVersionDropdown`, `TailoredCvModal`, `NewCvVersionModal`, `SaveTailoredVersionModal`, `recon/ReconCard`), `/src/pages` (`CVEditorPage`, `CandidateDataPage`, `TailorPage`, `ReconPage`, etc.), `/src/hooks` (`useCvVersions`, `useTailor`, `useProfile`, `useReconCuration`), `/src/utils` (`jobInputNormalizer`, `tailoredCvMapper`, `reconRelevance`, `reconClipboard`, `reconHistoryCache`).

### Key UI Flows
**CV Versioning:** `CVEditorPage` integrates `CvVersionDropdown` in the top toolbar (up to 10 versions, 1 default, Clone/Import PDF/Blank); `CandidateDataPage` exposes a `CV` sub-tab (`CvVersionsSection`) to switch the active default CV; `TailorPage` lets users pick any saved CV version or upload a PDF.
**CV Tailoring Studio:** Compact above-the-fold layout, URL fetch + JSON paste auto-normalization, Deep/Fast modes + Tailoring Focus, live step progress & fallback badges, and a 3-tab `TailoredCvModal` (Overview & Report / Isolated Section Editor / 6-Theme Designs & PDF) with explicit `Save Version` promotion from temporary browser cache.

### Build & Deployment
**Build Directory:** `dist` (generated via Vite).
**Environment Variables:** Prefix frontend vars with `VITE_` (e.g., `VITE_API_URL`, `VITE_SUPABASE_URL`).
**Deployment:** Any static host supporting SPA routing (rewrite all routes to `/index.html`).

### Interaction Rules
**Auth State:** Managed via Supabase Auth.
**API Calls:** Centralized Axios instance (`apiClient.js`) pointing to the Node.js backend.
**Rich Text:** React Quill used for rich text editing via shared `EditableCVField`.
