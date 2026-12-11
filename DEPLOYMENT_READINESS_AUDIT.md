# KAIRA / KOTTRAVAI ERP — Deployment Readiness Audit

**Prepared:** December 2026  
**Auditor:** Senior DevOps Engineer / Deployment Architect  
**Scope:** Backend (Render), Frontend (Vercel), ML Service (Render), Database (MongoDB Atlas)  
**Type:** Audit only. No files were modified, created, or deleted during this audit.

---

## A. Project Architecture Discovered

```
kaira/
├── backend/          Node.js 20+, Express 5, Mongoose 9, ESM
│   ├── server.js     Entry point
│   ├── src/app.js    Express factory (createApp)
│   ├── src/config/   env.js (validation), db.js (Mongoose)
│   ├── src/routes/   18 route files, all mounted in app.js
│   ├── src/services/ 26 service files
│   ├── src/models/   28 Mongoose models
│   └── scripts/      seedSuperAdmin.js, migrateAttendanceCorrectionIndex.js
├── client/           React 18.3, Vite 6.4, React Router 7
│   ├── vite.config.js  VITE_API_TARGET proxy for dev; production uses VITE_API_BASE_URL
│   └── src/api/client.js  Axios base: VITE_API_BASE_URL || '/api'
├── ml_service/       Python, FastAPI 0.115, uvicorn 0.34, scikit-learn 1.6
│   ├── app/main.py   FastAPI app, two endpoints: GET /health, POST /analyze
│   └── requirements.txt  6 packages, no model files, no external APIs
└── .github/          GitHub Actions directory (modernize workflow only)
```

**Communication pattern:**  
Browser → Vercel (static) → `VITE_API_BASE_URL` → Render backend → MongoDB Atlas  
Render backend → `ML_SERVICE_URL` → Render ML service (HTTP, internal)

---

## B. Backend Deployment Readiness

### Framework and Runtime
| Item | Finding | Status |
|---|---|---|
| Framework | Express 5.3.0, Node.js ESM (`"type": "module"`) | ✅ READY |
| Entry point | `backend/server.js` | ✅ READY |
| Install command | `npm install` | ✅ READY |
| Build command | None required (pure Node, no transpilation) | ✅ READY |
| Start command | `npm start` → `node server.js` | ✅ READY |
| PORT binding | `app.listen(env.port)` reads `process.env.PORT` | ✅ READY |
| Bind address | `app.listen(port)` with no explicit host — defaults to `0.0.0.0` on Node.js | ✅ READY |
| Health check | `GET /api/health` → `200` when DB connected, `503` when disconnected | ✅ READY |
| File uploads | None detected — no multer, formidable, or diskStorage | ✅ READY |
| Local filesystem paths | None found in source code | ✅ READY |
| Graceful shutdown | SIGINT/SIGTERM handlers close server and disconnect Mongoose | ✅ READY |

### CORS Configuration
| Item | Finding | Status |
|---|---|---|
| Config location | `backend/src/config/env.js` → `CORS_ORIGIN` env var | ✅ READY |
| Default value | `*` if `CORS_ORIGIN` is unset | ⚠️ NEEDS CONFIGURATION |
| Production requirement | Must be set to your Vercel URL (e.g. `https://kaira.vercel.app`) | Action required |
| Multi-origin support | Comma-separated list is split into array automatically | ✅ READY |

### Rate Limiting
| Item | Finding | Status |
|---|---|---|
| Login | 10 requests per 15 minutes | ✅ READY |
| Attendance code | 20 failed attempts per 10 minutes | ✅ READY |
| Render proxy header | `app.set('trust proxy', 1)` is **NOT set** in `app.js` | ⚠️ BLOCKED |
| Impact | Without `trust proxy`, `express-rate-limit` reads the wrong IP from behind Render's load balancer — rate limiting will apply globally instead of per-client IP, potentially blocking all users simultaneously after a few attempts | Must fix before deployment |

### MongoDB Connection
| Item | Finding | Status |
|---|---|---|
| Connection function | `connectDB(uri)` in `backend/src/config/db.js` | ✅ READY |
| URI source | `process.env.MONGODB_URI` via `loadEnv()` | ✅ READY |
| Atlas `mongodb+srv://` | Accepted by `validateEnv()` | ✅ READY |
| `serverSelectionTimeoutMS` | Set to 5000ms — appropriate for Atlas | ✅ READY |
| Localhost dependency | None in production code path | ✅ READY |

### Authentication
| Item | Finding | Status |
|---|---|---|
| JWT implementation | `jsonwebtoken`, secret from `JWT_SECRET` env var | ✅ READY |
| Minimum secret length | Enforced at ≥ 32 characters in `validateEnv()` | ✅ READY |
| Token expiry | `JWT_EXPIRES_IN` env var, defaults to `1d` | ✅ READY |
| Google OAuth | Credentials read from env — `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | ⚠️ NEEDS CONFIGURATION |

---

## C. Frontend Deployment Readiness

### Framework and Build
| Item | Finding | Status |
|---|---|---|
| Framework | React 18.3.1, Vite 6.4.4 | ✅ READY |
| Build command | `npm run build` → `vite build` | ✅ READY |
| Output directory | `dist/` (Vite default, not overridden in `vite.config.js`) | ✅ READY |
| Vercel framework preset | Vite | ✅ READY |

### API Communication
| Item | Finding | Status |
|---|---|---|
| Axios base URL | `import.meta.env.VITE_API_BASE_URL \|\| '/api'` in `src/api/client.js` | ✅ READY |
| Hardcoded localhost URLs | **None found** in any `src/**/*.{js,jsx}` file | ✅ READY |
| Dev proxy | `VITE_API_TARGET` → proxied to backend in dev mode only (vite.config.js) | ✅ READY |
| Production API calls | In production, `VITE_API_BASE_URL` must be set to the full Render backend URL (e.g. `https://kaira-backend.onrender.com/api`) | ⚠️ NEEDS CONFIGURATION |

### SPA Routing
| Item | Finding | Status |
|---|---|---|
| Router | React Router 7 (`BrowserRouter`) | ✅ READY |
| `vercel.json` SPA rewrite | **Not present** | ⚠️ BLOCKED |
| Impact | Without a `vercel.json` rewrite rule, direct navigation to any route other than `/` (e.g. `/overview`, `/attendance`) returns a 404 from Vercel's CDN | Must add `vercel.json` before deployment |

### Environment Variables
| Variable | Purpose | Required for Production |
|---|---|---|
| `VITE_API_BASE_URL` | Full backend API URL (e.g. `https://kaira-backend.onrender.com/api`) | Yes |
| `VITE_API_TARGET` | Dev proxy only — not used in production build | No |

---

## D. ML Service Deployment Readiness

### Framework and Runtime
| Item | Finding | Status |
|---|---|---|
| Framework | FastAPI 0.115.6 | ✅ READY |
| ASGI server | uvicorn 0.34.0 | ✅ READY |
| Entry point | `ml_service/app/main.py` → `app` object | ✅ READY |
| Start command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` | ✅ READY |
| Install command | `pip install -r requirements.txt` | ✅ READY |
| External APIs | None — purely algorithmic (linear regression, pandas) | ✅ READY |
| Model files | None — no trained model files; models are fit at runtime per request | ✅ READY |
| System dependencies | None beyond standard Python packages | ✅ READY |
| Health check | `GET /health` → `{"status": "ok", "service": "kaira-ml"}` | ✅ READY |

### Python Version
| Item | Finding | Status |
|---|---|---|
| `runtime.txt` | **Not present** | ⚠️ NEEDS CONFIGURATION |
| `Pipfile` / `pyproject.toml` | **Not present** | ⚠️ NEEDS CONFIGURATION |
| `requirements.txt` pin | Exact versions pinned (e.g. `pandas==2.2.3`) | ✅ READY |
| Recommendation | Add `runtime.txt` containing `python-3.12` to Render `ml_service/` root to ensure consistent Python version | Should add |

### Endpoints Exposed
| Endpoint | Method | Purpose |
|---|---|---|
| `/health` | GET | Health check — returns service name and ok status |
| `/analyze` | POST | Accepts `AnalyzeRequest` JSON; returns demand forecast, sales forecast, inventory prediction, production optimization |

### Backend → ML Communication
- Backend reads `ML_SERVICE_URL` env var (default: `http://127.0.0.1:8000`)
- In production, set `ML_SERVICE_URL` on the backend service to the internal Render URL of the ML service (e.g. `https://kaira-ml.onrender.com`)
- Calls are made in `backend/src/services/mlInsights.service.js` with a 10-second timeout (`ML_TIMEOUT_MS = 10000`)
- No authentication between backend and ML service — relies on network isolation

---

## E. MongoDB Atlas Migration Readiness

### Current Configuration
| Item | Finding | Status |
|---|---|---|
| Local URI variable | `MONGODB_URI` in `.env` | ✅ READY |
| Atlas format accepted | `validateEnv()` accepts `mongodb+srv://` | ✅ READY |
| Connection string env var | `MONGODB_URI` — same variable name, just change the value | ✅ READY |

### Collections / Models
28 Mongoose models map to these collections:

| Collection | Key Unique Constraints |
|---|---|
| `users` | `email` (unique), `googleId` (sparse unique) |
| `clusters` | `clusterCode` (unique) |
| `artisans` | `user` (unique), `artisanCode` (unique) |
| `artisanassignments` | Partial unique: (batch+artisan) where status is active |
| `artisanattendances` | (artisan+attendanceDate) unique; partial unique on open session |
| `attendancecorrectionrequests` | Partial unique: one PENDING per attendance |
| `dailyattendancecodes` | (cluster+workingDate) unique |
| `customers` | `customerCode` (unique), `email` (sparse unique) |
| `deliveryrecords` | `deliveryNumber` (unique), `order` (unique) |
| `inventories` | (cluster+rawMaterial) unique |
| `inventorymovements` | No unique constraint |
| `inventoryreservations` | No unique constraint |
| `orders` | `orderNumber` (unique) |
| `paymentrecords` | (artisan+cluster+periodStart+periodEnd+type) unique |
| `paymentproductionallocations` | `productionProgress` (unique) |
| `productcategories` | `categoryCode` (unique) |
| `products` | `productCode` (unique) |
| `productrecipes` | No unique constraint |
| `productionplans` | `planNumber` (unique); partial unique on active order |
| `productionbatches` | `batchNumber` (unique) |
| `productionprogresses` | Partial unique: (batch+submissionKey) when submissionKey exists |
| `productiontasks` | No unique constraint |
| `purchaseorders` | `purchaseOrderNumber` (unique) |
| `purchaseordercounters` | No unique constraint |
| `rawmaterials` | No unique constraint (check service for code uniqueness) |
| `shiftpolicies` | No unique constraint |
| `suppliers` | No unique constraint |
| `users` | As above |
| `wagerates` | No unique constraint |
| `qcinspections` | `inspectionNumber` (unique) |

### Migration Notes
| Item | Finding | Status |
|---|---|---|
| Schema changes required | None — Mongoose syncs indexes on connect | ✅ READY |
| Seed script | `backend/scripts/seedSuperAdmin.js` — idempotent, safe to run on Atlas | ✅ READY |
| Index migration script | `backend/scripts/migrateAttendanceCorrectionIndex.js` — may be needed for existing data | Check if running against existing data |
| Admin accounts preserved | Yes — `seedSuperAdmin.js` skips creation if a SUPER_ADMIN already exists | ✅ READY |
| `mongodump` / `mongorestore` | Standard commands work with both local and Atlas; use `--uri` flag | ✅ READY |

### Safe Migration Procedure (reference only — do not execute now)
```bash
# 1. Dump local database
mongodump --uri="mongodb://127.0.0.1:27017/kottravai" --out=./dump

# 2. Restore to Atlas (replace URI with your Atlas connection string)
mongorestore --uri="mongodb+srv://<user>:<pass>@cluster0.xxx.mongodb.net/kottravai" \
  --drop ./dump/kottravai
```

---

## F. All Required Environment Variable Names

### Backend (Render) — Required
| Variable | Purpose | Required |
|---|---|---|
| `NODE_ENV` | Set to `production` | Yes |
| `PORT` | Render sets this automatically — do not set manually | Auto |
| `MONGODB_URI` | MongoDB Atlas connection string (`mongodb+srv://...`) | Yes |
| `JWT_SECRET` | Minimum 32-character random string for signing JWTs | Yes |
| `CORS_ORIGIN` | Your Vercel frontend URL (e.g. `https://kaira.vercel.app`) | Yes |

### Backend (Render) — Optional
| Variable | Purpose | Required |
|---|---|---|
| `JWT_EXPIRES_IN` | Token expiry duration (default: `1d`) | No |
| `GOOGLE_CLIENT_ID` | Google OAuth Client ID — required for Google Sign-In | If using Google auth |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Client Secret | If using Google auth |
| `GOOGLE_REDIRECT_URI` | Must match Vercel URL: `https://kaira.vercel.app/auth/google/callback` | If using Google auth |
| `GOOGLE_ALLOWED_DOMAINS` | Restrict Google login to specific email domains (blank = any) | No |
| `GEMINI_API_KEY` | Gemini AI Copilot — backend only, never exposed to frontend | No |
| `GEMINI_MODEL` | Gemini model name (default: `gemini-3.5-flash-lite`) | No |
| `ML_SERVICE_URL` | Internal URL of your Render ML service | Yes if using ML insights |
| `GOOGLE_TTS_API_KEY` | Google Cloud TTS — blank uses free Edge TTS fallback | No |
| `SUPER_ADMIN_NAME` | Used only during first-run seed script | Seed only |
| `SUPER_ADMIN_EMAIL` | Used only during first-run seed script | Seed only |
| `SUPER_ADMIN_PASSWORD` | Used only during first-run seed script | Seed only |

### Frontend (Vercel)
| Variable | Purpose | Required |
|---|---|---|
| `VITE_API_BASE_URL` | Full backend API URL: `https://kaira-backend.onrender.com/api` | Yes |

### ML Service (Render)
| Variable | Purpose | Required |
|---|---|---|
| `PORT` | Render sets this automatically | Auto |

---

## G. Exact Deployment Commands and Settings

### Render — Backend Service
```
Service Type:    Web Service
Root Directory:  backend
Runtime:         Node
Build Command:   npm install
Start Command:   npm start
Node Version:    20 (set in Render environment)
Health Check Path: /api/health
```

### Render — ML Service
```
Service Type:    Web Service
Root Directory:  ml_service
Runtime:         Python
Build Command:   pip install -r requirements.txt
Start Command:   uvicorn app.main:app --host 0.0.0.0 --port $PORT
Python Version:  3.12 (add runtime.txt with content: python-3.12)
Health Check Path: /health
```

### Vercel — Frontend
```
Root Directory:   client
Framework Preset: Vite
Build Command:    npm run build
Output Directory: dist
Install Command:  npm install
```

**Vercel SPA routing — `vercel.json` (must be created at `client/vercel.json`):**
```json
{
  "rewrites": [
    { "source": "/((?!api/).*)", "destination": "/index.html" }
  ]
}
```
> Note: This audit does not create this file. Add it before deploying.

### Post-deployment seed command (run once)
After the backend is deployed and `MONGODB_URI` points to Atlas, run:
```bash
# From Render Shell or locally with MONGODB_URI pointing to Atlas:
node scripts/seedSuperAdmin.js
```

---

## H. Issues That MUST Be Fixed Before Deployment

### BLOCKER 1 — `trust proxy` not set
**File:** `backend/src/app.js`  
**Problem:** Render (and all cloud platforms) route traffic through a reverse proxy. Without `app.set('trust proxy', 1)`, `express-rate-limit` reads the proxy's IP address instead of the client's real IP. This means all users share one rate-limit counter — a few failed login attempts from one user can lock out the entire application.  
**Fix:** Add `app.set('trust proxy', 1)` near the top of `createApp()`, after `app.disable('x-powered-by')`.  
**Status:** ⚠️ BLOCKED

---

### BLOCKER 2 — Vercel SPA routing not configured
**File:** `client/vercel.json` (does not exist)  
**Problem:** React Router 7 uses `BrowserRouter`. Vercel serves static files from `dist/`. Any URL that isn't a physical file (e.g. `https://kaira.vercel.app/overview`) returns a 404 on first load or page refresh, because Vercel does not know to serve `index.html` for all routes.  
**Fix:** Create `client/vercel.json` with the rewrite rule shown in Section G.  
**Status:** ⚠️ BLOCKED

---

### BLOCKER 3 — `CORS_ORIGIN` must be set to Vercel URL
**File:** `backend/.env` (production environment)  
**Problem:** `CORS_ORIGIN` defaults to `*` if unset. While this won't break the application, it's a security risk. More importantly, if set incorrectly, it will reject all cross-origin requests from the Vercel frontend.  
**Fix:** Set `CORS_ORIGIN=https://kaira.vercel.app` (your actual Vercel domain) on the Render backend.  
**Status:** ⚠️ NEEDS CONFIGURATION

---

### BLOCKER 4 — `VITE_API_BASE_URL` must be set to Render backend URL
**File:** `client/.env.example` documents `VITE_API_BASE_URL=/api`  
**Problem:** The default `/api` only works when Vite's dev proxy is active (local development). In a Vercel production build, there is no proxy. The Axios client will call `https://kaira.vercel.app/api/...` which does not exist.  
**Fix:** Set `VITE_API_BASE_URL=https://kaira-backend.onrender.com/api` in Vercel environment variables.  
**Status:** ⚠️ BLOCKED

---

### BLOCKER 5 — Google OAuth redirect URI must be updated
**File:** `backend/.env` → `GOOGLE_REDIRECT_URI`  
**Problem:** The current value is `http://localhost:5173/auth/google/callback`. Google will reject OAuth flows that use a redirect URI not registered in Google Cloud Console.  
**Fix:**  
1. Add `https://kaira.vercel.app/auth/google/callback` as an authorized redirect URI in Google Cloud Console.  
2. Set `GOOGLE_REDIRECT_URI=https://kaira.vercel.app/auth/google/callback` on Render.  
**Status:** ⚠️ NEEDS CONFIGURATION (only blocks Google Sign-In, not email/password login)

---

### BLOCKER 6 — ML service `ML_SERVICE_URL` must point to Render ML service
**File:** `backend/src/config/env.js` — default `http://127.0.0.1:8000`  
**Problem:** The default points to localhost. On Render, the Node.js and Python services run on separate containers.  
**Fix:** Set `ML_SERVICE_URL=https://kaira-ml.onrender.com` on the Render backend service.  
**Status:** ⚠️ NEEDS CONFIGURATION (only blocks ML Insights feature)

---

## I. Issues That Can Be Fixed After Initial Deployment

### POST-DEPLOYMENT 1 — Python version not pinned
**File:** `ml_service/runtime.txt` (does not exist)  
**Problem:** Render will select a default Python version. `pandas==2.2.3` and `scikit-learn==1.6.1` require Python 3.9+. Without pinning, future Render platform updates could cause unexpected breakage.  
**Fix:** Add `ml_service/runtime.txt` containing `python-3.12`.  
**Status:** ⚠️ LOW RISK — service will likely work without it, but should be added

### POST-DEPLOYMENT 2 — `GEMINI_MODEL` regex is strict
**File:** `backend/src/config/env.js` line 60  
**Problem:** `GEMINI_MODEL` must match `/^[A-Za-z0-9._-]{1,100}$/`. Future Gemini model names could contain characters like `/` (e.g. `models/gemini-1.5-pro`) which would cause `validateEnv()` to throw on startup.  
**Status:** LOW RISK — current default `gemini-3.5-flash-lite` passes. Monitor if updating model.

### POST-DEPLOYMENT 3 — No ML service authentication
**Problem:** The ML service has no API key or bearer token protection. Any party with network access to the ML service URL can call `POST /analyze`.  
**Mitigation:** Render's private networking (if both services are in the same Render region) limits exposure. Can be hardened with a shared secret header later.  
**Status:** LOW RISK for MVP

### POST-DEPLOYMENT 4 — `JWT_EXPIRES_IN` defaults to 1 day
**Problem:** Sessions expire after 24 hours. For a team ERP used across a full work week, users will need to log in every day.  
**Fix:** Consider setting `JWT_EXPIRES_IN=7d` or `30d` depending on team preference.  
**Status:** UX decision, not a blocker

---

## J. Recommended Deployment Order

```
1. Provision MongoDB Atlas cluster
   └─ Create database user, whitelist Render IP range (or allow 0.0.0.0/0 during setup)
   └─ Run mongodump on local, mongorestore to Atlas (if migrating existing data)

2. Deploy ML Service on Render
   └─ Root: ml_service/
   └─ Build: pip install -r requirements.txt
   └─ Start: uvicorn app.main:app --host 0.0.0.0 --port $PORT
   └─ Health check: /health
   └─ Note the service URL (e.g. https://kaira-ml.onrender.com)

3. Deploy Backend on Render
   └─ Root: backend/
   └─ Build: npm install
   └─ Start: npm start
   └─ Set all required env vars (MONGODB_URI, JWT_SECRET, CORS_ORIGIN, ML_SERVICE_URL)
   └─ Health check: /api/health
   └─ Run seed script: node scripts/seedSuperAdmin.js
   └─ Note the service URL (e.g. https://kaira-backend.onrender.com)

4. Deploy Frontend on Vercel
   └─ Root: client/
   └─ Framework: Vite
   └─ Build: npm run build, Output: dist
   └─ Set VITE_API_BASE_URL=https://kaira-backend.onrender.com/api
   └─ Add vercel.json with SPA rewrite rule
   └─ Note the deployment URL (e.g. https://kaira.vercel.app)

5. Update Backend CORS_ORIGIN to the Vercel URL and redeploy backend

6. Update Google Cloud Console with the Vercel OAuth redirect URI

7. Run end-to-end checklist (Section K)
```

---

## K. End-to-End Testing Checklist

### Admin Login
- [ ] `POST /api/auth/login` with seeded admin credentials returns 200 and a JWT
- [ ] Token is stored in `localStorage.kottravai_token`
- [ ] `GET /api/auth/me` returns the SUPER_ADMIN profile
- [ ] No CORS errors in browser console
- [ ] Redirect to `/overview` after login works without 404

### Team Member Login
- [ ] Register a new ARTISAN, CLUSTER_MANAGER, FINANCE_MANAGER, QUALITY_INSPECTOR
- [ ] Each role can log in and receives a role-appropriate dashboard
- [ ] Google Sign-In button (if configured) redirects to Google and returns to Vercel URL

### Role-Based Access
- [ ] ARTISAN cannot access `/api/clusters` (403)
- [ ] ARTISAN can access `GET /api/attendance/my` (200)
- [ ] QUALITY_INSPECTOR cannot access `POST /api/payments` (403)
- [ ] FINANCE_MANAGER can access `PATCH /api/payments/:id/approve` (200)

### MongoDB Read/Write
- [ ] `GET /api/health` returns `{"database":"connected"}` (not 503)
- [ ] Creating a cluster succeeds and the record appears in Atlas
- [ ] Data persists across backend restarts

### Attendance
- [ ] Cluster manager sets a daily attendance code for the cluster
- [ ] ARTISAN submits the daily code and gets a 201 response
- [ ] Duplicate submission returns 409
- [ ] `GET /api/attendance/today` returns the correct status for the ARTISAN

### Payments
- [ ] Wage rate is created for an artisan
- [ ] Payment record is generated and appears in PENDING status
- [ ] Finance manager approves payment and status moves to APPROVED

### Inventory
- [ ] Opening stock is initialized for a raw material
- [ ] `GET /api/inventory/low-stock` returns items below reorder level
- [ ] Adjust IN increases quantityOnHand; Adjust OUT decreases it

### Production
- [ ] Production plan is created from a CONFIRMED order
- [ ] Batch transitions: PLANNED → READY → IN_PROGRESS → PRODUCTION_COMPLETED → QC_PENDING
- [ ] Artisan records progress on their batch
- [ ] Assignment status updates are reflected on the batch

### Quality Control
- [ ] QC inspector creates an inspection record for a QC_PENDING batch
- [ ] Batch is approved, status moves to QC_APPROVED
- [ ] Plan auto-advances to QC_APPROVED when all batches pass

### Tamil Voice Assistant
- [ ] Voice assistant FAB appears on all dashboard pages
- [ ] Microphone permission is requested in the browser
- [ ] Speech is transcribed (verify in conversation history)
- [ ] `POST /api/voice/message` with Tamil text returns a Tamil response
- [ ] `POST /api/voice/tts` returns `null` audioContent (Edge TTS fallback plays in browser)
- [ ] Attendance code flow: says "வருகை பதிவு", receives code prompt, submits code

### ML Service Communication
- [ ] `GET https://kaira-ml.onrender.com/health` returns `{"status":"ok"}`
- [ ] Backend's `GET /api/ml-insights/analyze` proxies correctly and returns forecast data
- [ ] ML service errors (503 timeout) are handled gracefully by the backend

---

## Security Summary

| Check | Finding | Status |
|---|---|---|
| `.env` excluded from Git (backend) | Yes — in `backend/.gitignore` | ✅ SECURE |
| `.env` excluded from Git (client) | Yes — in `client/.gitignore` | ✅ SECURE |
| `.env` excluded from Git (ml_service) | No `.gitignore` entry for `.env`, but no `.env` file exists in ml_service | ✅ N/A |
| Secrets accidentally committed | Audit only found a placeholder `AIza...your_key_here` in a markdown report file (not a real key) | ✅ CLEAN |
| JWT secret minimum length enforced | Yes — `validateEnv()` throws if < 32 chars | ✅ SECURE |
| Default admin credentials hardcoded | No — read from `SUPER_ADMIN_*` env vars only | ✅ SECURE |
| Database credentials in frontend | No — Axios `baseURL` is `/api` or env var, never a MongoDB URI | ✅ SECURE |
| CORS unrestricted in production | Will be `*` if `CORS_ORIGIN` not set — must be configured | ⚠️ ACTION REQUIRED |
| Rate limiting behind proxy | Broken without `trust proxy` setting — see BLOCKER 1 | ⚠️ MUST FIX |
| File uploads / temp storage | None — no ephemeral storage risk | ✅ SECURE |
| ML service authentication | None — network isolation is the only protection | ⚠️ LOW RISK |
| `x-powered-by` header | Disabled via `app.disable('x-powered-by')` | ✅ SECURE |
| Gemini API key exposure | Backend-only env var, never referenced in frontend code | ✅ SECURE |

---

*End of audit. Total blockers before deployment: 4 (trust proxy, vercel.json, VITE_API_BASE_URL, CORS_ORIGIN). Total configuration items: 3 (Google OAuth redirect, ML_SERVICE_URL, SUPER_ADMIN seed).*
