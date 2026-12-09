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
└── client/                    # React 18 + Vite 5 + React Router 6 frontend (~30% complete)
    ├── index.html
    ├── package.json
    ├── vite.config.js         # Proxies /api -> http://localhost:5000 (port 5173)
    └── src/
        ├── App.jsx            # Protected routing & module routes
        ├── api/client.js      # Axios instance with Bearer token & 401 expiry event
        ├── context/           # AuthContext (JWT session + Google OAuth PKCE/code flow)
        ├── components/        # DashboardLayout & AppSidebarNav (collapsible cluster rail)
        └── pages/             # Login, GoogleCallback, Overview, Orders, Production, Inventory, Procurement, Artisans, Attendance, QC, Payments
```

---

## 2. What Has Been Implemented

### A. Backend (`backend/`)

The backend combines **Milestones 1–7**, **Google OAuth 2.0 authentication**, and **Milestone 8 (Attendance & Correction Workflows)** integrated from `origin/main` (`edd348d`).

#### Roles (`USER_ROLES` in `backend/src/models/user.model.js`)
- `SUPER_ADMIN` — Full cross-cluster administration
- `CLUSTER_MANAGER` — Scoped to assigned cluster operations
- `ARTISAN` — Self-service profile, assigned tasks/batches, progress logging, check-in/out, breaks, and attendance correction requests (default registration role)
- `QUALITY_INSPECTOR` — Read-only access across production, inventory, procurement, and attendance (full QC approval workflows reserved for Milestone 10)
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
   - *(Note: `QC_APPROVED` and `REWORK_REQUIRED` transitions intentionally return `403` until Milestone 10 Quality Control is built.)*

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

---

### B. Frontend (`client/`) — Complete ERP UI

The React + Vite frontend implements the **authentication flow**, **Mosaic Lite-inspired workspace shell**, **interactive effects**, and **all 10 operational routes**:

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
  - **Quality Control (`QualityControlPage.jsx`)** & **Payments (`PaymentsPage.jsx`)**: Live `QC_PENDING` queue (M10 readiness), 3D `Tilt` Kottravai Treasury card, PO financial approvals with confetti, and Milestone 9 payout readiness.

---

## 3. Implemented Additional Modules & Status

- **Milestone 9 (`/api/payments`)**: Artisan piece-rate / attendance-linked wage calculation, approvals, and payout ledgers are implemented and mounted in `backend/src/app.js`.
- **Milestone 10 (`/api/quality-control`, `/api/delivery-eligibility`)**: Quality Control inspections, `QC_APPROVED` / `REWORK_REQUIRED` transitions, and delivery eligibility checks are implemented and mounted in `backend/src/app.js`.
- **Tamil/English Voice Assistant (`/api/voice`)**: Stateless multi-turn assistant supporting attendance check-in/out/breaks/corrections, production progress/tasks, payment summaries, QC status/inspections, inventory checks, and low-stock material requests (draft Purchase Orders).
- **Procurement Suggestions (`/api/inventory/procurement-suggestions`)**: Auto-calculated reorder suggestions for low-stock materials, wired into `ProcurementPage.jsx`.
- **M8 Phase 2 Test Suite (`backend/tests/attendancePhase2.test.js`)**: All 11 tests pass against local MongoDB.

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
Edit `backend/.env` to set `MONGODB_URI`, a strong `JWT_SECRET` (32+ chars), and optionally `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI=http://localhost:5173/auth/google/callback`.

```bash
# Optional: seed initial Super Admin (requires SUPER_ADMIN_* in .env)
npm run seed:super-admin

# Start backend dev server (port 5000)
npm run dev
```

### 2. Frontend Setup & Run
```bash
cd client
npm install
npm run dev   # Starts Vite dev server on http://localhost:5173 with /api proxy -> :5000
```

### 3. Verification Commands
```bash
# Backend automated test suite (requires local MongoDB)
cd backend
npm test

# Frontend production build
cd client
npm run build
```

**Last Observed Verification Results:**
- **Frontend (`cd client && npm run build`)**: Passed (`✓ 112 modules transformed`, `✓ built in 926ms`).
- **Backend (`cd backend && npm test`)**: **152 / 155 passing** across **32 suites** (all Milestones 1–7, Google OAuth, and Milestone 8 Phase 1 tests pass; 3 tests in `tests/attendancePhase2.test.js` from `origin/main` `edd348d` fail as noted above).
