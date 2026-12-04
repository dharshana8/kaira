# KAIRA – Milestone 8 Phase 2.1: Centralized Attendance Mutation Foundation Report

**Date:** 2026-12-04  
**Project:** `D:\kaira\backend`  
**Scope:** Centralized `ArtisanAttendance` mutation foundation (`ArtisanAttendance` schema update, `attendanceMutation.service.js`, Phase 1 refactoring)  
**Status:** Complete — Awaiting Approval for Correction Model & APIs

---

## 1. Files Created and Modified

### Created
- [attendanceMutation.service.js](file:///d:/kaira/backend/src/services/attendanceMutation.service.js) — Sole authorized application-level writer for `ArtisanAttendance` (`createGuardedAttendance`, `updateGuardedAttendance`, `acquireResolutionLock`, `renewResolutionLock`, `releaseResolutionLock`)
- [attendanceMutationFoundation.test.js](file:///d:/kaira/backend/tests/attendanceMutationFoundation.test.js) — Isolated tests for stale `__v` rejection, `resolutionLock` + `fencingToken` lifecycle, and static bypass-prevention check

### Modified
- [artisanAttendance.model.js](file:///d:/kaira/backend/src/models/artisanAttendance.model.js) — Added `lastCorrectionOperationId`, `resolutionLockEpoch`, and `resolutionLock` (`correctionId`, `operationId`, `fencingToken`, `acquiredAt`, `renewedAt`, `leaseExpiresAt`) while preserving all existing indexes, validation, and `shiftPolicySnapshot` immutability hooks
- [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js) — Refactored `checkInArtisan()`, `checkOutArtisan()`, `startArtisanBreak()`, and `endArtisanBreak()` to route all `ArtisanAttendance` writes through `attendanceMutation.service.js`

---

## 2. Mutation Service Design

- **`createGuardedAttendance(data, { session })`**: Wraps `ArtisanAttendance.create([data], ...)` and maps `E11000` duplicate-key errors to `409 Conflict`.
- **`updateGuardedAttendance({ attendanceId, expectedVersion, extraFilter, setFields, pushFields, actorId, now, session, conflictMessage })`**:
  - Rejects any attempt to include `shiftPolicySnapshot` or `shiftPolicySnapshot.*` (`400`).
  - Atomically requires `__v: expectedVersion` AND `($or: [{ resolutionLock: null }, { 'resolutionLock.leaseExpiresAt': { $lt: now } }])`, incrementing `__v` by `1`.
  - Returns `409 Conflict` (`"Attendance record is temporarily locked for conflict resolution."`) when locked, or `conflictMessage` (`409`) on `__v` / state mismatch.
- **`acquireResolutionLock` / `renewResolutionLock` / `releaseResolutionLock`**:
  - `acquireResolutionLock`: Atomically increments `resolutionLockEpoch` via pipeline update and sets `fencingToken: newEpoch` when `__v` matches and no unexpired lock is held.
  - `renewResolutionLock`: Extends `leaseExpiresAt` only if `operationId`, `fencingToken`, and `leaseExpiresAt >= now` match (`409` otherwise).
  - `releaseResolutionLock`: Clears `resolutionLock: null` only if `operationId` and `fencingToken` match.

---

## 3. Phase 1 Integration

1. `checkInArtisan()` → calls `createGuardedAttendance(...)`.
2. `checkOutArtisan()` → calls `updateGuardedAttendance({ attendanceId, expectedVersion: openSession.__v, extraFilter: { status: openSession.status }, ... })`.
3. `startArtisanBreak()` → calls `updateGuardedAttendance({ attendanceId, expectedVersion: openSession.__v, extraFilter: { status: 'CHECKED_IN' }, pushFields: ... })`.
4. `endArtisanBreak()` → calls `updateGuardedAttendance({ attendanceId, expectedVersion: openSession.__v, extraFilter: { status: 'ON_BREAK' }, ... })`.

All existing Phase 1 API contracts and validations remain unchanged.

---

## 4. Concurrency, Fencing & Security Measures

- **Optimistic Concurrency**: Every update requires `__v: expectedVersion` and increments `__v` by `1`.
- **Fencing-Token Ownership**: Every lock acquisition monotonically increments `resolutionLockEpoch`, preventing stale lock owners from renewing or releasing a newer owner's lock.
- **Bypass Prevention (Honest Scope)**: Application-level writes are centralized in `attendanceMutation.service.js` and verified by an automated static scan across `src/**/*.js` banning `ArtisanAttendance.create|findOneAndUpdate|updateOne|updateMany|bulkWrite|collection.` outside `attendanceMutation.service.js`.

---

## 5. Tests Executed & Results

- **Foundation + Phase 1 Combined Run** (`node --test tests/attendanceMutationFoundation.test.js tests/attendancePhase1.test.js`):
  - **12/12** passed (`0` failed, `0` skipped, `duration_ms 30998.9541`):
    - `attendanceMutationFoundation.test.js`: **3/3** passed (stale `__v` → `409`, `resolutionLock` + `fencingToken` takeover/renewal/release, static `src/` bypass scan).
    - `attendancePhase1.test.js`: **9/9** passed (concurrent check-in, concurrent break-start, concurrent break-end, concurrent checkout vs break-start, overnight resolution, RBAC, snapshot immutability).
- **Full Regression Suite** (`npm test`):
  - **Tests**: `138`
  - **Suites**: `30`
  - **Passed**: `138`
  - **Failed**: `0`
  - **Skipped**: `0`
  - **Duration**: `63981.5875 ms`

---

## 6. Known Limitations

- Mongoose hooks and static `src/` scans enforce application-level boundaries; direct out-of-band MongoDB shell/driver writes outside the Node.js application cannot be prevented by Mongoose.
- `AttendanceCorrectionRequest` model, correction endpoints, and `reconcileIncompleteCorrections()` are not implemented yet (awaiting approval to proceed).
