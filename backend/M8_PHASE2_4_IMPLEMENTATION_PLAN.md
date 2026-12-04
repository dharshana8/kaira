# KAIRA – Milestone 8 Phase 2.4 Implementation Plan
## Conflict Resolution, Recovery Completion & Final QA

**Date:** 2026-12-04  
**Project:** `D:\kaira\backend`  
**Architecture Reference:** [MILESTONE8_PHASE2_CORRECTIONS_ARCHITECTURE.md](file:///d:/kaira/backend/MILESTONE8_PHASE2_CORRECTIONS_ARCHITECTURE.md) (`v1.13`)  
**Mode:** Read-only planning (no source code, tests, or DB records modified)

---

## 1. Existing Implementation Inventory (Verified)

- **[artisanAttendance.model.js](file:///d:/kaira/backend/src/models/artisanAttendance.model.js)**: `lastCorrectionOperationId`, `resolutionLockEpoch`, `resolutionLock` (`correctionId`, `operationId`, `fencingToken`, `acquiredAt`, `renewedAt`, `leaseExpiresAt`), `shiftPolicySnapshot` immutability hooks.
- **[attendanceMutation.service.js](file:///d:/kaira/backend/src/services/attendanceMutation.service.js)**: `createGuardedAttendance`, `updateGuardedAttendance`, `acquireResolutionLock`, `renewResolutionLock`, `releaseResolutionLock`.
- **[attendanceCorrection.model.js](file:///d:/kaira/backend/src/models/attendanceCorrection.model.js)**: `CORRECTION_SYNC_STATES` (`SYNC_PENDING_*`, `SYNCED`, `SYNC_ABORTED`, `SYNC_CONFLICT`, `MANUAL_INTERVENTION_REQUIRED`), `activeOperation`, `conflictDetectedAt`, `conflictReason`, and all 6 indexes.
- **[attendanceCorrection.service.js](file:///d:/kaira/backend/src/services/attendanceCorrection.service.js)**: `submitCorrection`, `listMyCorrections`, `listCorrections`, `getCorrectionById`, `getAttendanceCorrectionHistory`, `cancelCorrection`, `approveCorrection`, `rejectCorrection`, and `reconcileIncompleteCorrections()` (covering `SYNC_PENDING_SUBMIT`, `SYNC_PENDING_APPROVE`, `SYNC_PENDING_REJECT`, `SYNC_PENDING_CANCEL`).

---

## 2. Missing Implementation

1. **`attendanceCorrection.model.js`**: Add `pendingResolution` subdocument and immutable `conflictResolution` subdocument (`originalOperation`, `conflictDetectedAt`, `conflictReason`, `resolvedBy`, `resolvedAt`, `resolutionAction`, `resolutionNotes`, `observedAttendanceVersion`, `resultingSyncState`).
2. **`attendanceCorrection.service.js`**:
   - `resolveConflict(correctionId, payload, requester)` (`CANCEL_CORRECTION` and `CONFIRM_EXTERNAL_SYNC` per `v1.13` §10.3).
   - Extend `reconcileIncompleteCorrections()` to handle `SYNC_PENDING_RESOLVE` and orphaned `resolutionLock` cleanup.
3. **`attendanceCorrection.controller.js` & `attendance.routes.js`**:
   - `POST /api/attendance/corrections/:id/resolve-conflict` (`SUPER_ADMIN`, `CLUSTER_MANAGER`).
   - `POST /api/attendance/corrections/:id/reconcile` (`SUPER_ADMIN`, `CLUSTER_MANAGER`).

---

## 3. Conflict-Resolution State Machine (`v1.13` §10.3)

```text
SYNC_CONFLICT ──(atomic claim: SYNC_CONFLICT)──▶ SYNC_PENDING_RESOLVE
  ├──(Replica Set tx: valid CONFIRM_EXTERNAL_SYNC / consistent CANCEL_CORRECTION)──▶ SYNCED
  ├──(Standalone: valid evidence under fencingToken)────────────────────────────────▶ MANUAL_INTERVENTION_REQUIRED
  └──(409: __v mismatch / lock held / invalid proof)────────────────────────────────▶ revert to SYNC_CONFLICT
```
- **Standalone MongoDB**: Never writes `SYNCED` or `appliedAt` during conflict resolution; always routes verified resolution to `MANUAL_INTERVENTION_REQUIRED` with `conflictResolution` preserved.
- **Permitted Actions**: `CANCEL_CORRECTION` and `CONFIRM_EXTERNAL_SYNC` only (mandatory `resolutionNotes` >= 10 chars, `expectedAttendanceVersion`, non-self `SUPER_ADMIN` / own-cluster `CLUSTER_MANAGER`).

---

## 4. Recovery Architecture

- `reconcileIncompleteCorrections()` queries `SYNC_PENDING_SUBMIT`, `SYNC_PENDING_APPROVE`, `SYNC_PENDING_REJECT`, `SYNC_PENDING_CANCEL`, and `SYNC_PENDING_RESOLVE`.
- **Concurrency & Multi-Instance Safety**: Protected by atomic `findOneAndUpdate` filters (`{ _id, syncState, 'activeOperation.operationId': opId }` / `'pendingResolution.fencingToken'`) and `updateGuardedAttendance()` (`__v` + `resolutionLock`).
- **Triggering**: Exposed via `POST /api/attendance/corrections/:id/reconcile` (`SUPER_ADMIN`, `CLUSTER_MANAGER`). Automatic `server.js` startup execution across multiple horizontal instances is **not** enabled without a distributed lease; manual/scheduled endpoint invocation is recommended.

---

## 5. Required Source Files & API Changes

- **Modify**: `src/models/attendanceCorrection.model.js`, `src/services/attendanceCorrection.service.js`, `src/controllers/attendanceCorrection.controller.js`, `src/routes/attendance.routes.js`, `tests/attendancePhase2.test.js`.
- **New Endpoints**:
  - `POST /api/attendance/corrections/:id/resolve-conflict` (`SUPER_ADMIN`, `CLUSTER_MANAGER`)
  - `POST /api/attendance/corrections/:id/reconcile` (`SUPER_ADMIN`, `CLUSTER_MANAGER`)

---

## 6. Outstanding Automated Tests (`tests/attendancePhase2.test.js`, `kaira_m8_phase2_test`)

1. **Audit Gaps (Phase 2.1–2.3)**:
   - Incomplete `CANCEL` (`SYNC_PENDING_CANCEL`) recovery + idempotency.
   - Post-Step-2 `SYNC_PENDING_SUBMIT` recovery (`lastCorrectionOperationId === opId` → `SYNCED`).
   - Explicit standalone compensation test.
   - `BREAK_ADJUSTMENT` approval on active (`CHECKED_IN`, `checkOutTime === null`) session.
   - `BREAK_ADJUSTMENT` concurrent approve/reject, stale `__v` compensation, interrupted `SYNC_PENDING_APPROVE`/`SYNC_PENDING_REJECT` recovery, and self-approval/cross-cluster denial.
2. **Phase 2.4 Conflict Resolution & Recovery**:
   - `CONFIRM_EXTERNAL_SYNC` on standalone (`MANUAL_INTERVENTION_REQUIRED`, never `SYNCED`/`appliedAt`) vs invalid proof (`409`, retains `SYNC_CONFLICT`).
   - `CANCEL_CORRECTION` across `SUBMIT`/`APPROVE`/`REJECT`/`CANCEL` on standalone (`MANUAL_INTERVENTION_REQUIRED`, `originalOperation` + `conflictResolution` preserved).
   - `SYNC_PENDING_RESOLVE` recovery, concurrent resolution (`[200, 409]`), repeated resolution (`409`), stale `expectedAttendanceVersion` (`409`), non-self & cross-cluster `403`.
   - Full `npm test` regression (`144+` tests passing).

---

## 7. Security Risks & Deployment Limitations

- **Standalone MongoDB**: No native multi-document ACID transactions; conflict resolution routes to `MANUAL_INTERVENTION_REQUIRED` rather than `SYNCED`. Full automatic `SYNCED` conflict resolution requires a MongoDB Atlas Replica Set.
- **Milestone 7**: Zero Milestone 7 collections are imported or modified.

---

## 8. Recommended Implementation Sequence & Final Recommendation

1. Add `pendingResolution` & immutable `conflictResolution` to `attendanceCorrection.model.js`.
2. Implement `resolveConflict()`, `SYNC_PENDING_RESOLVE` recovery, and `POST /resolve-conflict` + `POST /reconcile`.
3. Add all Phase 2.4 + audit-gap tests in `tests/attendancePhase2.test.js` and run `npm test`.
4. Generate Phase 2.4 Final QA Report.

**Recommendation:** **APPROVED TO PROCEED** with Phase 2.4 implementation upon your confirmation.
