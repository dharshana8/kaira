# KAIRA – Milestone 8: Artisan Attendance & Work Tracking
## Phase 1 Implementation Report

**Date:** 2026-12-04  
**Project:** `D:\kaira\backend`  
**Phase:** Milestone 8 – Phase 1 (Models, Shift Policy, Check-In/Out & Break Tracking)  
**Architecture Reference:** [MILESTONE8_ATTENDANCE_ARCHITECTURE.md](file:///d:/kaira/backend/MILESTONE8_ATTENDANCE_ARCHITECTURE.md) (`v1.2`)  
**Status:** Complete

---

## 1. Files Created and Modified

### Created
- [shiftPolicy.model.js](file:///d:/kaira/backend/src/models/shiftPolicy.model.js) — `ShiftPolicy` schema (`cluster` unique, `shiftStartTime`, `shiftEndTime`, `crossesMidnight`, `earlyCheckInBufferMinutes`, `graceMinutes`, `standardWorkMinutes`, `fullDayThresholdMinutes`, `halfDayThresholdMinutes`, `maxBreakMinutes`, `timezone`)
- [artisanAttendance.model.js](file:///d:/kaira/backend/src/models/artisanAttendance.model.js) — `ArtisanAttendance` schema with `shiftPolicySnapshot`, `breaks[]`, working-duration & break metrics, `{ artisan, attendanceDate }` unique index, and partial unique single-open-session index (`status` in `['CHECKED_IN', 'ON_BREAK']`)
- [attendanceCalculations.js](file:///d:/kaira/backend/src/utils/attendanceCalculations.js) — Timezone-aware `Intl.DateTimeFormat` helpers, `validateShiftPolicyPayload`, `resolveAttendanceDateAndShiftWindow` (v1.2 overnight resolution), `computeLateness`, and `computeCheckoutMetrics`
- [attendance.service.js](file:///d:/kaira/backend/src/services/attendance.service.js) — `upsertShiftPolicy`, `getShiftPolicy`, `checkInArtisan`, `checkOutArtisan`, `startArtisanBreak`, `endArtisanBreak`, `listMyAttendance`, `listAttendanceRecords`, `getAttendanceById`
- [attendance.controller.js](file:///d:/kaira/backend/src/controllers/attendance.controller.js) — HTTP handlers for Phase 1 endpoints
- [attendance.routes.js](file:///d:/kaira/backend/src/routes/attendance.routes.js) — `/api/attendance` router with `authenticate` & `authorizeRoles`
- [attendancePhase1.test.js](file:///d:/kaira/backend/tests/attendancePhase1.test.js) — Isolated Phase 1 integration test suite (`kaira_m8_phase1_test`)

### Modified
- [app.js](file:///d:/kaira/backend/src/app.js) — Mounted `app.use('/api/attendance', attendanceRoutes)`

---

## 2. Models and APIs Implemented

- `PUT /api/attendance/shift-policy/:clusterId` (`SUPER_ADMIN`, `CLUSTER_MANAGER` own cluster)
- `GET /api/attendance/shift-policy/:clusterId` (`SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` own cluster, `FINANCE_MANAGER`, `QUALITY_INSPECTOR`)
- `POST /api/attendance/check-in` (`ARTISAN` only; resolves artisan from JWT)
- `POST /api/attendance/check-out` (`ARTISAN` only; closes open break if `ON_BREAK`, computes metrics from `shiftPolicySnapshot`)
- `POST /api/attendance/breaks/start` (`ARTISAN` only)
- `POST /api/attendance/breaks/end` (`ARTISAN` only)
- `GET /api/attendance/my` (`ARTISAN` only)
- `GET /api/attendance` (`SUPER_ADMIN`, `CLUSTER_MANAGER` own cluster, `FINANCE_MANAGER`, `QUALITY_INSPECTOR`)
- `GET /api/attendance/:id` (`SUPER_ADMIN`, `CLUSTER_MANAGER` own cluster, `ARTISAN` own record, `FINANCE_MANAGER`, `QUALITY_INSPECTOR`)

---

## 3. Attendance State Transitions & Concurrency

- `check-in` creates `CHECKED_IN` (`approvalStatus: 'PENDING'`); blocked (`409`) if any open session (`CHECKED_IN` / `ON_BREAK`) exists or if `{ artisan, attendanceDate }` already exists.
- `breaks/start` atomically transitions `CHECKED_IN → ON_BREAK` (blocked `400` if `totalBreakMinutes >= maxBreakMinutes`, `409` if already `ON_BREAK`).
- `breaks/end` atomically transitions `ON_BREAK → CHECKED_IN`, updating `totalBreakMinutes`, `excessBreakMinutes`, and `isBreakExceeded`.
- `check-out` atomically closes `CHECKED_IN` or `ON_BREAK` (auto-closing any open break) and classifies the day as `PRESENT`, `HALF_DAY`, or `CHECKED_OUT` using `shiftPolicySnapshot`.

---

## 4. Overnight Date-Resolution Implementation

Implemented in `resolveAttendanceDateAndShiftWindow()` ([attendanceCalculations.js](file:///d:/kaira/backend/src/utils/attendanceCalculations.js)):
- When `crossesMidnight === true` (`shiftEndTime <= shiftStartTime`), evaluates:
  1. Previous business date window `[shiftStart(D_prev) - earlyCheckInBufferMinutes, shiftEnd(D_local))`
  2. Current business date window `[shiftStart(D_local) - earlyCheckInBufferMinutes, shiftEnd(D_local + 1 day))`
- Verified for `22:00–06:00` (`Asia/Kolkata`, `earlyCheckInBufferMinutes: 120`, `graceMinutes: 15`):
  - `Dec 5 01:00` → `attendanceDate: '2026-12-04'`, `isLate: true`, `lateByMinutes: 180`
  - `Dec 5 21:30` → `attendanceDate: '2026-12-05'`, `isLate: false`, `lateByMinutes: 0`
  - `Dec 5 07:00` & `Dec 5 14:00` → rejected with HTTP `400`

---

## 5. Automated Test Cases & Results

- **Phase 1 Suite** ([attendancePhase1.test.js](file:///d:/kaira/backend/tests/attendancePhase1.test.js)): **6/6** passed (`0` failed, `0` skipped):
  1. `ShiftPolicy` validation (`crossesMidnight`, thresholds, timezone)
  2. Normal shift check-in, late arrival, `shiftPolicySnapshot` immutability, check-out & overtime
  3. Overnight shift (`22:00–06:00`) deterministic date resolution (`01:00`, `21:30`, `07:00`, `14:00`) & duplicate overnight check-in (`409`)
  4. Concurrent check-ins (`[201, 409]`) & single-open-session enforcement
  5. Multiple breaks, duplicate break start (`409`), break end without open break (`400`), checkout while `ON_BREAK`, `maxBreakMinutes` / `excessBreakMinutes`
  6. RBAC (`401`/`403`), artisan isolation, spoofing protection, cross-cluster denial

- **Full Regression Suite** (`npm test`):
  - **Tests**: `132`
  - **Suites**: `29`
  - **Passed**: `132`
  - **Failed**: `0`
  - **Skipped**: `0`
  - **Duration**: `59678.7489 ms`

---

## 6. Known Limitations & Remaining Risks

- **Phase 1 Scope**: Correction requests (`MISSED_CHECK_OUT`, `BREAK_ADJUSTMENT`), manager manual entries/approvals, task work logs, and productivity reports are deferred to Phases 2–4.
- **24-Hour Checkout Window**: Open sessions older than 24 hours cannot self-checkout (`400`) and will require Phase 2's `MISSED_CHECK_OUT` correction workflow.
- **Standalone MongoDB**: Unique indexes and atomic `findOneAndUpdate` protect single-document state transitions without multi-document replica-set transactions.
