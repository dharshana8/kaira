# KAIRA – Milestone 8 Phase 1: Final Code Audit Report

**Date:** 2026-12-04  
**Scope:** Milestone 8 Phase 1 (`ShiftPolicy`, `ArtisanAttendance`, `attendanceCalculations`, `attendance.service`, `attendance.controller`, `attendance.routes`, `tests/attendancePhase1.test.js`)  
**Mode:** Read-only code & MongoDB index audit (no source code modified)

---

## Executive Summary & Approval Decision

- **Overall Status:** **SAFE TO APPROVE WITH MINOR FOLLOW-UP ITEMS (NEEDS ATTENTION)**
- **Critical/High-Severity Blockers:** **0**
- **Medium/Low Findings:** 2 non-blocking items (`shiftPolicySnapshot` Mongoose-level `immutable: true` and `checkOutArtisan` vs `startArtisanBreak` optimistic version check) plus 5 missing concurrency/edge-case tests.

---

## Area-by-Area Audit Findings

### 1. Shift Policy Snapshot — **NEEDS ATTENTION**
- **Inspected:** `buildShiftPolicySnapshot()` in [attendanceCalculations.js](file:///d:/kaira/backend/src/utils/attendanceCalculations.js), `upsertShiftPolicy()`, `checkInArtisan()`, `checkOutArtisan()` in [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js), and `artisanAttendanceSchema` in [artisanAttendance.model.js](file:///d:/kaira/backend/src/models/artisanAttendance.model.js).
- **Verified:**
  - `checkInArtisan()` persists an embedded `shiftPolicySnapshot` at check-in.
  - `upsertShiftPolicy()` updates only `ShiftPolicy` and never alters existing `ArtisanAttendance` records.
  - `checkOutArtisan()`, `startArtisanBreak()`, and `endArtisanBreak()` compute metrics exclusively from `openSession.shiftPolicySnapshot`.
  - `assertNoProtectedBodyFields()` blocks client-supplied `shiftPolicySnapshot` on check-in (`403`).
- **Gap:** `shiftPolicySnapshot` in `artisanAttendance.model.js` lacks `immutable: true` at the Mongoose schema level. While no Phase 1 endpoint exposes an update to it, adding `immutable: true` in Phase 2 will prevent accidental programmatic mutations during correction handling.

### 2. Concurrency and State Transitions — **NEEDS ATTENTION**
- **Inspected:** `checkInArtisan()`, `checkOutArtisan()`, `startArtisanBreak()`, `endArtisanBreak()` in [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js).
- **Verified:**
  - **Duplicate/Concurrent Check-Ins:** Protected by both `{ artisan: 1, attendanceDate: 1 }` and single-open-session partial unique index, plus `E11000 → 409` handling.
  - **Simultaneous Break Start:** `findOneAndUpdate({ _id, status: 'CHECKED_IN' }, { $set: { status: 'ON_BREAK' }, $push: { breaks: ... } })` ensures only one open break can be created (`409` on race).
  - **Simultaneous Break End:** `findOneAndUpdate({ _id, status: 'ON_BREAK' }, { $set: { status: 'CHECKED_IN', ... } })` ensures a break cannot be closed twice (`409` on race).
- **Gap (Low/Medium Race Condition):** In `checkOutArtisan()`, the filter matches `{ _id: openSession._id, status: { $in: ['CHECKED_IN', 'ON_BREAK'] } }` without checking `__v` (or exact `status` + `breaks.length`). If `checkOutArtisan()` reads `openSession` while `CHECKED_IN`, and a simultaneous `startArtisanBreak()` pushes a new break and sets `ON_BREAK` before `checkOutArtisan()`'s `findOneAndUpdate` executes, `checkOutArtisan()`'s update would still match `ON_BREAK` and overwrite `breaks` with its stale snapshot. Adding optimistic `__v` matching (or matching exact `status` + `breaks` count) is recommended.

### 3. 24-Hour Checkout Restriction — **PASS**
- **Inspected:** `checkOutArtisan()` and `MAX_CONTINUOUS_SESSION_MS` (`24 * 60 * 60 * 1000`) in [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js).
- **Verified:**
  - Valid overnight shifts (e.g., `22:00–06:00` = 8h, or extended shifts up to 24h) check out cleanly without rejection.
  - Sessions open `> 24` hours are consistently rejected (`400`: `"Open session exceeds 24 hours. Please submit a MISSED_CHECK_OUT correction request."`) and remain blocked from new check-ins (`409`) by the single-open-session index.
  - **Phase 2 Resolution:** Phase 2's `AttendanceCorrectionRequest` (`requestType: 'MISSED_CHECK_OUT'`) will allow artisans to submit the actual checkout time, and manager approval will close the stale session, recalculate worked hours, and unblock future check-ins.

### 4. Timezone and Calculations — **PASS**
- **Inspected:** `getLocalDateString()`, `addDaysToDateString()`, `zonedDateTimeToUtc()`, `resolveAttendanceDateAndShiftWindow()`, `computeLateness()`, and `computeCheckoutMetrics()` in [attendanceCalculations.js](file:///d:/kaira/backend/src/utils/attendanceCalculations.js).
- **Verified:**
  - All date resolutions and duration calculations use `policy.timezone` / `snapshot.timezone` via `Intl.DateTimeFormat`.
  - Overnight boundaries check `[shiftStart(D_prev) - earlyCheckInBufferMinutes, shiftEnd(D_local))` and `[shiftStart(D_local) - earlyCheckInBufferMinutes, shiftEnd(D_local + 1 day))`, rejecting out-of-window times with `400`.
  - Lateness is computed strictly from `shiftStart + graceMinutes`, never from `earlyCheckInBufferMinutes`.
  - Overtime uses `snapshot.standardWorkMinutes`, and excess breaks use `snapshot.maxBreakMinutes`.

### 5. Authorization — **PASS**
- **Inspected:** [attendance.routes.js](file:///d:/kaira/backend/src/routes/attendance.routes.js) and [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js).
- **Verified:**
  - `authenticate` + `authorizeRoles(...)` applied to all `/api/attendance` routes.
  - `ARTISAN` identity is always resolved from `Artisan.findOne({ user: requester._id })` via `resolveActiveArtisan()` / `listMyAttendance()`; client-supplied `artisan`, `user`, and `cluster` fields are rejected (`403`).
  - `CLUSTER_MANAGER` is strictly scoped by `assertClusterAccess(cluster, requester)` (`403` on cross-cluster reads/writes).
  - `FINANCE_MANAGER` and `QUALITY_INSPECTOR` have read-only `GET` access and receive `403` on all write endpoints.

### 6. Database Integrity — **PASS**
- **Inspected:** [artisanAttendance.model.js](file:///d:/kaira/backend/src/models/artisanAttendance.model.js) and live MongoDB index inspection on `kaira_m8_phase1_test`.
- **Verified:**
  - Both unique indexes exist in MongoDB:
    1. `artisan_1_attendanceDate_1` (`unique: true`)
    2. `artisan_1` (`unique: true`, `partialFilterExpression: { status: { $in: ['CHECKED_IN', 'ON_BREAK'] } }`)
  - Duplicate-key errors (`E11000`) are caught in `checkInArtisan()` (and `errorHandler` in [error.middleware.js](file:///d:/kaira/backend/src/middleware/error.middleware.js)) and return HTTP `409`.
  - No Milestone 7 models (`ProductionProgress`, `ProductionBatch`, `ProductionPlan`, `ArtisanAssignment`, `ProductionTask`) are imported or modified anywhere in Phase 1.

### 7. Test Quality — **NEEDS ATTENTION**
- **Inspected:** [attendancePhase1.test.js](file:///d:/kaira/backend/tests/attendancePhase1.test.js).
- **Verified:** All 6 tests execute real HTTP requests against Express and real MongoDB (`kaira_m8_phase1_test`). `mock.timers` is used only to control `Date` for deterministic overnight/duration scenarios, not to mock database operations.
- **Missing Test Cases:**
  1. Concurrent `POST /api/attendance/breaks/start` (`Promise.all` → `[200, 409]`).
  2. Concurrent `POST /api/attendance/breaks/end` (`Promise.all` → `[200, 409]`).
  3. Concurrent `POST /api/attendance/check-out` + `POST /api/attendance/breaks/start` race condition.
  4. Stale session `> 24` hours checkout rejection (`400`).
  5. Inactive/suspended artisan (`employmentStatus !== 'ACTIVE'`) check-in denial (`403`).

---

## Conclusion

Phase 1 is **safe to approve** to proceed to Phase 2, with the two minor hardening items (`immutable: true` on `shiftPolicySnapshot` and `__v`/state-matched `findOneAndUpdate` in `checkOutArtisan()`) and the five additional concurrency/edge-case tests recommended before or alongside Phase 2.
