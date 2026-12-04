# KAIRA – Milestone 8 Phase 2.1 Codebase Inspection & Implementation-Readiness Report

**Date:** 2026-12-04  
**Project:** `D:\kaira\backend`  
**Architecture Reference:** [MILESTONE8_PHASE2_CORRECTIONS_ARCHITECTURE.md](file:///d:/kaira/backend/MILESTONE8_PHASE2_CORRECTIONS_ARCHITECTURE.md) (`v1.13`)  
**Mode:** Read-only inspection (no source code modified, no DB records altered)

---

## 1. Existing Architecture (Verified)
- **Models**: [shiftPolicy.model.js](file:///d:/kaira/backend/src/models/shiftPolicy.model.js) (`ShiftPolicy`), [artisanAttendance.model.js](file:///d:/kaira/backend/src/models/artisanAttendance.model.js) (`ArtisanAttendance` with `shiftPolicySnapshot` immutability hooks, `{ artisan, attendanceDate }` unique index, and partial unique single-open-session index).
- **Utilities**: [attendanceCalculations.js](file:///d:/kaira/backend/src/utils/attendanceCalculations.js) (`computeCheckoutMetrics`, `resolveAttendanceDateAndShiftWindow`, etc.), [transaction.js](file:///d:/kaira/backend/src/utils/transaction.js) (`runWithTransactionFallback`), [validation.js](file:///d:/kaira/backend/src/utils/validation.js), [appError.js](file:///d:/kaira/backend/src/utils/appError.js).
- **Service / Controller / Routes**: [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js), [attendance.controller.js](file:///d:/kaira/backend/src/controllers/attendance.controller.js), [attendance.routes.js](file:///d:/kaira/backend/src/routes/attendance.routes.js) mounted at `/api/attendance` in [app.js](file:///d:/kaira/backend/src/app.js).
- **Middleware**: `authenticate`, `authorizeRoles` ([auth.middleware.js](file:///d:/kaira/backend/src/middleware/auth.middleware.js)), `errorHandler` ([error.middleware.js](file:///d:/kaira/backend/src/middleware/error.middleware.js)).

---

## 2. Attendance Mutation Inventory (Verified)
A full search across `src/**/*.js` confirmed **only 4** `ArtisanAttendance` write sites exist, all inside [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js):
1. `checkInArtisan()` (line 201): `ArtisanAttendance.create(...)`
2. `checkOutArtisan()` (line 283): `ArtisanAttendance.findOneAndUpdate({ _id, status, __v }, { $set: ..., $inc: { __v: 1 } })`
3. `startArtisanBreak()` (line 350): `ArtisanAttendance.findOneAndUpdate({ _id, status: 'CHECKED_IN', __v }, { $set: ..., $push: ..., $inc: { __v: 1 } })`
4. `endArtisanBreak()` (line 411): `ArtisanAttendance.findOneAndUpdate({ _id, status: 'ON_BREAK', __v }, { $set: ..., $inc: { __v: 1 } })`

No other controller or service in `src/` mutates `ArtisanAttendance`.

---

## 3. Centralized Writer Implementation Status
- **Status**: `src/services/attendanceMutation.service.js` **does not exist yet** (`Test-Path` = `False`).
- **Introduction Plan**: Create `src/services/attendanceMutation.service.js` as the sole authorized writer for `ArtisanAttendance` (`createGuardedAttendance`, `updateGuardedAttendance`, `acquireResolutionLock`, `renewResolutionLock`, `releaseResolutionLock`), and route all 4 Phase 1 mutations in `attendance.service.js` plus all Phase 2 correction mutations through it.

---

## 4. Files Requiring Modification / Creation in Phase 2.1
- **Create**:
  - `src/models/attendanceCorrection.model.js` (`AttendanceCorrectionRequest` with `CORRECTION_SYNC_STATES` including `SYNC_ABORTED`, `activeOperation`, `previousSnapshot`, `requestedChanges`, indexes)
  - `src/services/attendanceMutation.service.js` (centralized guarded writer)
  - `src/services/attendanceCorrection.service.js` (Phase 2.1 submission, listing, details, cancellation)
  - `src/controllers/attendanceCorrection.controller.js`
  - `tests/attendancePhase2.test.js` (isolated `kaira_m8_phase2_test` DB)
- **Modify**:
  - [artisanAttendance.model.js](file:///d:/kaira/backend/src/models/artisanAttendance.model.js): Add `lastCorrectionOperationId`, `resolutionLockEpoch`, `resolutionLock`, and `resolutionLock` Mongoose `pre` guard (keeping `shiftPolicySnapshot` hooks intact).
  - [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js): Wire `checkInArtisan`, `checkOutArtisan`, `startArtisanBreak`, `endArtisanBreak` through `attendanceMutation.service.js`.
  - [attendance.routes.js](file:///d:/kaira/backend/src/routes/attendance.routes.js): Mount `/corrections/my`, `/corrections`, `/corrections/:id`, `/corrections/:id/cancel` **before** `GET /:id`.

---

## 5. Potential Compatibility Issues
- **Route Ordering**: `GET /api/attendance/:id` is currently registered in `attendance.routes.js`. Static `/corrections/my` and `/corrections` routes **must** be placed above `/:id` or Express will treat `"corrections"` as `:id` (`400 Invalid attendance ID format`).
- **Phase 1 `__v` Locking**: Phase 1 already uses `__v` + `$inc: { __v: 1 }` in `checkOutArtisan`, `startArtisanBreak`, and `endArtisanBreak`; `attendanceMutation.service.js` must preserve this exact behavior so all 9 Phase 1 tests continue passing.

---

## 6. Security & Concurrency Risks
- **Bypass Risk**: Mongoose `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])` hooks do not intercept `bulkWrite` or `ArtisanAttendance.collection.*`; static/CI grep checks must enforce that only `attendanceMutation.service.js` writes to `ArtisanAttendance`.
- **Two-Document Consistency**: Standalone MongoDB lacks multi-document ACID transactions; Phase 2.1 submission must use `runWithTransactionFallback` + `SYNC_PENDING_SUBMIT` + `activeOperation` + compensating delete/`SYNC_ABORTED` on failure.

---

## 7. Required Automated Tests (Missing Today)
Existing [attendancePhase1.test.js](file:///d:/kaira/backend/tests/attendancePhase1.test.js) (9/9 passing) covers Phase 1 & Phase 1.1. Phase 2.1 must add:
1. Mutation bypass prevention (direct Mongoose update while `resolutionLock` held → `409`; static check for no `bulkWrite`/`collection.*` outside `attendanceMutation.service.js`).
2. Concurrent submission (`[201, 409]`) & submission vs. Phase 1 checkout race (`__v` mismatch → `409`).
3. Unauthorized correction submission/view/cancel (`401`/`403` cross-artisan, cross-cluster, read-only roles).
4. Standalone compensation & recovery (`SYNC_PENDING_SUBMIT` → `SYNC_ABORTED` vs `SYNCED`).
5. Full `npm test` regression (`135/135` existing tests remain passing).

---

## 8. Recommended Implementation Sequence
1. Update `ArtisanAttendance` schema (`lastCorrectionOperationId`, `resolutionLockEpoch`, `resolutionLock`, `pre` lock guard).
2. Implement `attendanceMutation.service.js` and wire `attendance.service.js` Phase 1 mutations through it; run `attendancePhase1.test.js` (`9/9`) to confirm zero regression.
3. Implement `AttendanceCorrectionRequest` model + `attendanceCorrection.service.js` (submission, listing, details, cancel) + controller + routes (static before `/:id`).
4. Add `tests/attendancePhase2.test.js` and run full `npm test`.

---

## 9. Blockers
- **None.** All Phase 1 & Phase 1.1 prerequisites are in place and passing (`135/135`). Ready for Phase 2.1 implementation upon approval.
