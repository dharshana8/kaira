# KAIRA (Kottravai Cluster ERP)

ERP system for managing village-level artisan manufacturing clusters — covering authentication, clusters, artisans, customers, products & recipes, orders, raw-material inventory, procurement, batch production, and artisan attendance & correction workflows.

---

## 1. Repository Structure

```text
kaira/
├── README.md                  # This project overview and documentation
├── backend/                   # Node.js (ESM) + Express 5 + MongoDB (Mongoose 9) API
│   ├── server.js              # Server entrypoint & graceful shutdown
│   ├── .env.example           # Environment & Google OAuth configuration template
│   ├── package.json           # Scripts & dependencies (incl. google-auth-library)
│   ├── docs/                  # Milestone 6 architecture & RBAC notes
│   ├── scripts/               # Seed scripts (e.g. seedSuperAdmin.js)
│   ├── src/
│   │   ├── app.js             # Express app wiring & /api/* route registration
│   │   ├── config/            # db.js & env.js validation
│   │   ├── controllers/       # Route handlers per domain
│   │   ├── middleware/        # JWT auth, RBAC, error handling, login rate limiting
│   │   ├── models/            # Mongoose schemas & immutability/index guards
│   │   ├── routes/            # Express routers per module
│   │   ├── services/          # Business logic, state transitions & concurrency locks
│   │   └── utils/             # AppError, JWT, validation, transaction fallback, attendance math
│   └── tests/                 # Node built-in test runner suites (32 suites)
├── client/                    # React 18 + Vite frontend
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js         # Proxies /api -> http://localhost:5000 (port 5173)
│   └── src/
│       ├── App.jsx            # Protected routing & module routes
│       ├── api/client.js      # Axios instance with Bearer token & 401 expiry event
│       ├── context/           # AuthContext (JWT session + Google OAuth PKCE/code flow)
│       ├── components/        # DashboardLayout & AppSidebarNav (collapsible cluster rail)
│       └── pages/             # Login, Overview, operational modules, Copilot, ML Insights
└── ml_service/                # Python FastAPI + pandas + scikit-learn baselines
    ├── requirements.txt
    ├── app/
    │   ├── main.py            # FastAPI health and analysis endpoints
    │   ├── schemas.py         # Bounded request validation
    │   └── forecasting.py     # Explainable ML baselines
    └── tests/                 # Forecast and API tests
```

---

## 2. What Has Been Implemented

### A. Backend (`backend/`)

The backend combines **Milestones 1–7**, **Google OAuth 2.0 authentication**, and **Milestone 8 (Attendance & Correction Workflows)** integrated from `origin/main` (`edd348d`).

#### Roles (`USER_ROLES` in `backend/src/models/user.model.js`)
- `SUPER_ADMIN` — Full cross-cluster administration
- `CLUSTER_MANAGER` — Scoped to assigned cluster operations
- `ARTISAN` — Self-service profile, assigned tasks/batches, progress logging, check-in/out, breaks, and attendance correction requests (default registration role)
- `QUALITY_INSPECTOR` — Read access to production, QC inspections, and delivery history; can approve or reject QC batches
- `FINANCE_MANAGER` — Read-only access to orders, customers, inventory, procurement, production, attendance; authorized to approve Purchase Orders

#### Implemented API Modules (mounted in `backend/src/app.js`)

1. **Health & Core Infrastructure (`/api/health`)**
   - `GET /api/health` — Reports server & MongoDB connection state.
   - Centralized `AppError`, 404 handler, error middleware, environment validation (`src/config/env.js`), and `runWithTransactionFallback` (`src/utils/transaction.js`) for standalone MongoDB compatibility.

2. **Authentication & Google OAuth 2.0 (`/api/auth`)**
   - `POST /api/auth/register` — Local registration (defaults to `ARTISAN`; privileged roles require an authenticated `SUPER_ADMIN`).
   - `POST /api/auth/login` — Rate-limited email/password login returning JWT (`bcryptjs` + `jsonwebtoken`).
   - `GET /api/auth/me` — Authenticated user profile (excludes password).
   - `GET /api/auth/google/config` — Public Google Sign-In readiness (`enabled`, `codeFlowEnabled`, `clientId`, `redirectUri`; never exposes `clientSecret`).
   - `POST /api/auth/google` — Verifies Google authorization `code` (via `google-auth-library` `OAuth2Client`) or `idToken`, enforces verified email and optional `GOOGLE_ALLOWED_DOMAINS`, auto-creates new `ARTISAN` users or links existing local accounts (`authProvider`: `'local' | 'google' | 'both'`).

3. **Clusters & Artisans (`/api/clusters`, `/api/artisans`)**
   - Cluster CRUD, status toggling, cluster-scoped artisan listing (`GET /api/clusters/:id/artisans`), and `assertClusterAccess` enforcement.
   - Artisan creation (automatically provisioning linked `ARTISAN` `User` records), profile updates, status management, and self-access isolation.

4. **Customers, Categories, Raw Materials & Products (`/api/customers`, `/api/product-categories`, `/api/raw-materials`, `/api/products`)**
   - Customer directory, active status management, search/filtering/pagination, and customer order history lookup.
   - Product categories and raw material master catalog.
   - Products with Bill-of-Materials recipes (`POST/GET/PUT /api/products/:id/recipe`) including wastage percentage validation.

5. **Customer Orders (`/api/orders`)**
   - Order creation with sequential order numbers (`OrderCounter`), updates, status transitions (`PENDING` → `CONFIRMED` → `PROCESSING`, etc.), cancellation, and `GET /api/orders/:id/material-requirements`.
   - Captures `materialPlanSnapshot` atomically when transitioning `PENDING -> CONFIRMED`.

6. **Inventory & Procurement (`/api/inventory`, `/api/suppliers`, `/api/purchase-orders`)** — *Milestone 6*
   - **Inventory (`/api/inventory`)**: Opening stock initialization, `IN`/`OUT` adjustments (`PATCH /api/inventory/:id/adjust`), low-stock alerts (`/low-stock`, `/alerts/low-stock`), cluster summaries, immutable `InventoryMovement` audit ledger, and order material checks (`GET /api/inventory/order/:orderId/material-check`).
   - **Order Reservations**: Idempotent reservation (`/orders/:orderId/reserve`), consumption (`/orders/:orderId/consume`), and release (`/orders/:orderId/release`, plus automatic release on order cancellation).
   - **Suppliers (`/api/suppliers`)**: Supplier CRUD and status toggling.
   - **Purchase Orders (`/api/purchase-orders`)**: PO creation (`PurchaseOrderCounter`), editing while `DRAFT`, status transitions, approval (`SUPER_ADMIN` / `FINANCE_MANAGER`), cancellation, and partial/full goods receipt (`POST /api/purchase-orders/:id/receive`) with duplicate `receiptReference` protection.

7. **Production Planning & Workflow (`/api/production`)** — *Milestone 7*
   - **Production Plans (`/plans`)**: Plan creation, quantity revisions with audit history (`PATCH /plans/:id/revise-quantity`), status transitions, and plan-level raw-material allocation (`POST /plans/:id/allocate-materials`).
   - **Production Batches (`/batches`)**: `ORIGINAL`, `REWORK`, and `REPLACEMENT` batches, batch-level material allocation and atomic conditional consumption (`POST /batches/:id/consume-materials`), and order status synchronization (`Order` moves to `PROCESSING` on batch start; plan moves to `QC_PENDING` when all non-cancelled batches finish).
   - **Artisan Assignments & Tasks (`/assignments`, `/tasks`)**: Assignment creation, reassignment (`PATCH /assignments/:id/reassign`), task creation, and status tracking.
   - **Append-Only Progress Ledger (`/batches/:id/progress`)**: Records `goodQuantityDelta`, `rejectedQuantityDelta`, and `reworkedQuantityDelta` with duplicate `submissionKey` protection and optimistic concurrency; `GET /api/production/reports/summary` provides cluster production summaries.
   - QC status transitions are available only through the Quality Control module.

8. **Artisan Attendance & Corrections (`/api/attendance`)** — *Milestone 8 (from GitHub `edd348d`)*
   - **Shift Policies (`/shift-policy/:clusterId`)**: Per-cluster schedule (`shiftStartTime`, `shiftEndTime`, `crossesMidnight` detection, `earlyCheckInBufferMinutes`, `graceMinutes`, `standardWorkMinutes`, `fullDayThresholdMinutes`, `halfDayThresholdMinutes`, `maxBreakMinutes`, `timezone`).
   - **Daily Attendance (`/check-in`, `/check-out`, `/breaks/start`, `/breaks/end`, `/my`, `/`, `/:id`)**:
     - Enforces at most one open session (`CHECKED_IN` / `ON_BREAK`) via partial unique index.
     - Deterministic timezone-aware overnight shift `attendanceDate` resolution and immutable `shiftPolicySnapshot` stored on check-in.
     - Multi-break tracking with `maxBreakMinutes` enforcement, auto-closing open breaks on checkout, and 24-hour self-checkout limit.
   - **Attendance Corrections (`/corrections/*`, `/:attendanceId/corrections`)**:
     - `MISSED_CHECK_OUT` and `BREAK_ADJUSTMENT` correction requests by artisans with immutable `previousSnapshot` and one-pending-per-attendance uniqueness.
     - Non-self manager/admin approval (`approve`), `reject`, artisan `cancel`, centralized guarded writer (`attendanceMutation.service.js`) with `__v` optimistic concurrency and leased `resolutionLock` fencing tokens.
     - Crash recovery & conflict resolution endpoints (`POST /corrections/:id/resolve-conflict`, `POST /corrections/:id/reconcile`).

9. **Payroll & Payments (`/api/payments`)** — *Milestone 9*
   - Effective-dated DAILY and HOURLY wage rates calculated from approved attendance.
   - PIECE_RATE wages use M7 progress entries capped to QC-approved batch quantities, with a unique allocation ledger preventing duplicate payout and preserving batch/inspection traceability.
   - Bulk payroll generation, payment history and summaries, CSV export, pending-only cancellation, and `PENDING → APPROVED → PAID` workflow.

10. **Quality Control (`/api/quality-control`)** — *Milestone 10*
   - Append-only inspection records with quantities, structured defects, inspector and date filters, and per-batch history.
   - Batch approval/rework and plan approval guarded by batch QC state; final approval synchronizes order completion.

11. **Delivery & Dispatch (`/api/deliveries`)** — *Milestone 10*
   - Delivery records can only be created from QC-eligible orders.
   - Carrier/tracking assignment, scheduling, dispatch, in-transit, delivered/failed outcomes, rescheduling, and an audit history.

12. **AI Copilot (`/api/copilot`)** — *Milestone 11*
   - `GET /insights` returns read-only summaries computed from cluster-scoped orders, inventory, production, payroll and QC records, with financial and operational fields filtered by role.
   - `POST /chat` answers natural-language questions with Gemini using only the verified insight snapshot; it supports bounded in-session history, request throttling, and explicit upstream timeout/rate-limit errors.
   - Gemini is optional and configured only on the backend with `GEMINI_API_KEY` and `GEMINI_MODEL`. No Copilot operation can modify ERP records.

13. **ML Insights (`/api/ml-insights`)** — *Milestone 12*
   - Authenticated, cluster-scoped demand and completed-sales estimates from up to 12 complete months of order data; sales values are actual completed-order totals, not order-book projections.
   - Inventory warnings combine available stock, dated ISSUE movements, and known unreserved requirements from open orders. Consumption is not inferred when fewer than five movement days across 14 days are available.
   - Production priorities are rule-based on order priority and due dates; optional advisory workload balancing uses assignment counts only. No records are changed.
   - A separate FastAPI service uses scikit-learn linear regression for explainable, non-seasonal baselines and reports insufficient history. It does not claim model accuracy.

---

### B. Frontend (`client/`) — Complete ERP UI

The React + Vite frontend implements the **authentication flow**, **Mosaic Lite-inspired workspace shell**, **interactive effects**, and the operational module routes:

- **Authentication & Session (`src/context/AuthContext.jsx`, `src/pages/Login.jsx`, `src/pages/GoogleCallback.jsx`)**
  - Dual-mode Sign In / Register form (`/api/auth/login`, `/api/auth/register`).
  - Real Google OAuth 2.0 authorization-code redirect flow (`/api/auth/google/config` → Google OAuth consent → `/auth/google/callback` → `POST /api/auth/google`), with CSRF `state` verification and setup guidance banner when server credentials are absent.
  - Persistent JWT handling (`kottravai_token` in `localStorage`) and automatic `401` session expiration handling (`src/api/client.js`).
- **Workspace Shell & Interactive Effects (`src/components/DashboardLayout.jsx`, `src/components/AppSidebarNav.jsx`, `src/components/ConfettiCannon.jsx`, `src/components/Tilt.jsx`, `src/components/ErpUI.jsx`)**
  - Collapsible dark-forest/brass sidebar with keyboard shortcut (`[`), mobile drawer, sticky top navigation bar, cluster workspace switcher (`/api/clusters`), and low-stock badge counter (`/api/inventory/low-stock`).
  - Smooth page transitions, responsive tables/modals/forms (`src/styles/erp.css`), realistic canvas confetti burst on sign-in and payment approvals (`ConfettiCannon.jsx`), and pointer-driven 3D `Tilt` glare card (`Tilt.jsx`).
- **Operational Pages (`src/pages/*`, wired in `src/App.jsx`)**
  - **Overview (`Overview.jsx`)**: Role-aware live KPIs, operations pulse bar chart, and attention queue.
  - **Orders (`OrdersPage.jsx`)** & **Customers (`CustomersPage.jsx`)**: Order creation, status transitions, material availability checks, stock reserve/consume/release, customer CRUD, and order history.
  - **Production (`ProductionPage.jsx`)**: Plans, Batches, Material allocation/consumption, Artisan assignments, Tasks, and append-only Progress logging.
  - **Inventory (`InventoryPage.jsx`)**: Cluster stock levels, low-stock alerts, opening stock & IN/OUT adjustments, Movement Ledger, Raw Materials, and Products.
  - **Procurement (`ProcurementPage.jsx`)**: Purchase Orders (create, submit, approve with confetti, goods receipt, cancel) and Suppliers.
  - **Artisans & Clusters (`ArtisansPage.jsx`)**: Artisan registration, skills/employment status, and Cluster governance.
  - **Attendance (`AttendancePage.jsx`)**: Milestone 8 Artisan check-in/out & breaks, correction requests, manager approvals/rejections, and cluster Shift Policy editor.
  - **Quality Control (`QualityControlPage.jsx`)**: QC queue, inspection history and defect summaries, approval/rework workflows, and delivery eligibility.
  - **Payments (`PaymentsPage.jsx`)**: Wage-rate configuration, attendance/piece-rate payroll, bulk generation, cancellation, CSV export, and payment approvals.
  - **Delivery (`DeliveryPage.jsx`)**: Eligible order queue, delivery lifecycle actions, and delivery history.
  - **AI Copilot (`CopilotPage.jsx`)**: Role-filtered live business insight cards, low-stock and defect summaries, suggested questions, and a Gemini-backed read-only chat.
  - **ML Insights (`MLInsightsPage.jsx`)**: Actual-vs-estimated sales chart, per-product demand estimates, inventory warnings, ranked production priorities, and advisory workload suggestions with empty/error states.

---

## 3. Additional Integrations & Limitations

- **Tamil/English Voice Assistant (`/api/voice`)**: Stateless voice workflows cover attendance, production, payments, QC, inventory, and low-stock procurement requests. The global assistant UI is in `client/src/components/VoiceAssistant.jsx`; speech output uses browser TTS.
- **Procurement Suggestions (`/api/inventory/procurement-suggestions`)**: Low-stock reorder suggestions appear in Procurement and can be used to draft a purchase order. Verify the selected cluster and supplier pricing before submitting.
- **AI Copilot**: Configure `GEMINI_API_KEY` in the backend environment to enable natural-language answers; verified insight summaries remain available without a Gemini key. The default model is `gemini-3.5-flash-lite`.
- **ML Insights**: Configure `ML_SERVICE_URL` and start the private FastAPI service; short or sparse histories return explicit insufficient-data results.

---

## 4. Local Setup, Running & Testing

### Prerequisites
- **Node.js** (v20+ recommended; uses ES modules and `node --test`)
- **MongoDB** running locally on `mongodb://127.0.0.1:27017` (or configured via `MONGODB_URI`)

### 1. Backend Setup & Run
```bash
cd backend
npm install
cp .env.example .env   # Windows PowerShell: Copy-Item .env.example .env
```
Edit `backend/.env` to set `MONGODB_URI`, a strong `JWT_SECRET` (32+ chars), and `ML_SERVICE_URL=http://127.0.0.1:8000`. Optionally configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=http://localhost:5173/auth/google/callback`, and `GEMINI_API_KEY`.

### 2. ML Service Setup & Run
```powershell
cd ml_service
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Keep the ML service bound to loopback for local development. In a deployment, expose it only on a private network; the ML service is intended to be called through the authenticated Node API.

### 3. Backend Run
```bash
# Optional: seed initial Super Admin (requires SUPER_ADMIN_* in .env)
npm run seed:super-admin

# Start backend dev server (port 5000)
npm run dev
```

### 4. Frontend Setup & Run
```bash
cd client
npm install
npm run dev   # Starts Vite dev server on http://localhost:5173 with /api proxy -> :5000
```

### 5. Verification Commands
```bash
# Backend automated test suite (requires local MongoDB)
cd backend
npm test

# Python ML service tests
cd ml_service
python -m pytest -q

# Frontend production build
cd client
npm run build
```

### M12 API
- `GET /api/ml-insights?horizonDays=30|60|90&cluster=<id>` — Authenticated, role- and cluster-scoped forecasts and recommendations. The cluster parameter is optional; the server enforces the requester's data scope.
- `GET http://127.0.0.1:8000/health` — ML service health.
- `POST http://127.0.0.1:8000/analyze` — Internal ML analysis endpoint called by the backend; request data is validated and bounded.

The internal `/analyze` request accepts `horizonDays`, `asOfDate`, `demandHistory` (per-product monthly quantities), `salesHistory` (monthly completed-order totals), `inventoryItems` (available stock, reorder targets, dated daily issues, and known unreserved order requirements), and `production` (`workItems` and current `artisans`). It returns `demandForecast`, `salesForecast`, `inventoryPrediction`, and `productionPlan`, including explicit `sufficientData` and explanatory method/reason fields. Pydantic rejects unsupported horizons, duplicate history periods, invalid quantities, and oversized histories.

**Forecast limitations:** Demand and sales use ordinary least-squares linear regression over monthly buckets, require at least three observed months, and do not model seasonality, holidays, promotions, or sudden market changes. Inventory usage requires a minimum dated history; order-only requirements are reported separately. Production rankings do not include skill match, artisan capacity, or automatic assignment.

**Latest verification:** serial backend suite `node --test --test-concurrency=1 tests/*.test.js` — **215/215 passed**; Python ML tests — **7/7 passed**; frontend production build passed (Vite emitted its existing large-chunk advisory); `git diff --check` passed.
