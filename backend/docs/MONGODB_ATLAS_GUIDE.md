# MongoDB Atlas Integration, Migration & Backup Guide

## 1. Compatibility Summary
- **Connection Strings (`mongodb+srv://`)**: [env.js](../src/config/env.js#L32) explicitly accepts both `mongodb://` and `mongodb+srv://` URIs.
- **Connection & Health Checks**: [db.js](../src/config/db.js) uses Mongoose `connectDB()` with `serverSelectionTimeoutMS: 5000` and exposes live state via `GET /api/health`.
- **Transactions**: [transaction.js](../src/utils/transaction.js) uses `runWithTransactionFallback()`, which automatically executes multi-document transactions on MongoDB Atlas replica sets and falls back safely on standalone local MongoDB.
- **Local Assumptions**: None in application code. Only `backend/.env` defaults to `mongodb://127.0.0.1:27017/kottravai` for local development.

## 2. Connecting to MongoDB Atlas
1. Create an Atlas cluster, database user (readWrite on target database), and IP access list entry.
2. Copy the `mongodb+srv://...` connection string into `backend/.env` as `MONGODB_URI=` (never commit `backend/.env`).
3. Verify health by starting the backend and calling `GET /api/health` (`database: "connected"`).

## 3. Safe Backup & Migration Procedure (Non-Destructive)
1. **Backup local database first**:
   ```bash
   mongodump --uri="mongodb://127.0.0.1:27017/kottravai" --out=./backup-$(date +%Y%m%d)
   ```
2. **Restore into Atlas (without `--drop` to avoid overwriting existing data)**:
   ```bash
   mongorestore --uri="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/kottravai" ./backup-YYYYMMDD/kottravai
   ```
3. **Verify indexes**: Mongoose creates schema indexes automatically on startup (`OrderCounter`, `PurchaseOrderCounter`, `ArtisanAttendance` partial unique index, `User.email` unique index).

## 4. Super Admin Bootstrap on a New Atlas Database
1. Set `SUPER_ADMIN_NAME`, `SUPER_ADMIN_EMAIL`, and `SUPER_ADMIN_PASSWORD` in `backend/.env`.
2. Run inside `backend/`:
   ```bash
   npm run seed:super-admin
   ```
   - `seedSuperAdmin.js` checks `User.findOne({ role: 'SUPER_ADMIN' })` and skips creation if a Super Admin already exists (never creates duplicates).
