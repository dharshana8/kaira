# KAIRA – Milestone 8: Artisan Attendance & Work Tracking Architecture

**Status:** Revised Architecture Specification (Application code not implemented yet)  
**Target Codebase:** `D:\kaira\backend`  
**Stack:** Node.js (ES Modules), Express.js, MongoDB + Mongoose, JWT Authentication, RBAC

---

## Revision History
| Version | Date | Summary of Changes |
|---|---|---|
| `1.0` | 2026-12-04 | Initial Milestone 8 architecture specification. |
| `1.1` | 2026-12-04 | Refined midnight crossover & single-open-session rules; unified `ShiftPolicy` working-hours/overtime calculations & historical snapshots; clarified multi-break limits, checkout-on-break, and break corrections; added manager-on-behalf work-log ownership & cross-cluster rules; hardened correction self-approval & concurrency guards; defined `ProductionProgress` attribution, rework non-double-counting, and missing work-log handling; expanded automated test cases. |
| `1.2` | 2026-12-04 | Defined deterministic overnight shift check-in `attendanceDate` resolution using `earlyCheckInBufferMinutes`, shift windows, grace periods, and explicit rejection outside eligible windows; added valid/invalid overnight check-in test scenarios. |

---

## 1. Requirements and Scope

### 1.1 Objective
Build an **Artisan Attendance & Work Tracking** module integrated with the existing KAIRA backend (`User`, `Artisan`, `Cluster`, `ArtisanAssignment`, `ProductionTask`, `ProductionProgress`) to track artisan working time, breaks, punctuality, attendance corrections/approvals, task-level time logs, and productivity metrics.

### 1.2 Architectural Boundaries (Non-Duplication)
- **Strict Separation of Time vs. Output**:
  - **Attendance & Work Tracking (Milestone 8)** records *working time*: check-in, check-out, breaks, late/early flags, and task-wise time spent.
  - **Production Progress (`ProductionProgress`, Milestone 7)** remains the single source of truth for *production output* (`goodQuantityDelta`, `rejectedQuantityDelta`, `reworkedQuantityDelta`). Milestone 8 **never** mutates `ProductionBatch`, `ProductionPlan`, `ArtisanAssignment`, `ProductionTask`, or `ProductionProgress` records.
- **Reuse of Existing Infrastructure**:
  - `authenticate` & `authorizeRoles` (`src/middleware/auth.middleware.js`)
  - `assertClusterAccess` (`src/services/cluster.service.js`)
  - `validateObjectId`, `parsePagination` (`src/utils/validation.js`)
  - `AppError` (`src/utils/appError.js`)
  - `runWithTransactionFallback`, `round4` (`src/utils/transaction.js`)
- **Out of Scope**:
  - Payroll calculation & wage disbursement (Milestone 9 / Finance).
  - Quality Inspection & `QC_APPROVED` / `REWORK_REQUIRED` transitions (Milestone 10).
  - Biometric/IoT hardware integrations (API accepts server-timestamped check-ins with optional `source` metadata).

---

## 2. User Roles and Permissions

Using existing `USER_ROLES` (`src/models/user.model.js`):

| Capability | `SUPER_ADMIN` | `CLUSTER_MANAGER` | `ARTISAN` | `FINANCE_MANAGER` | `QUALITY_INSPECTOR` |
|---|---|---|---|---|---|
| Check-in / Check-out / Break Start & End | No (corrections only) | No (manages approvals) | **Yes (Own only)** | No | No |
| Task Work Log Start / Stop | **Yes (All clusters, explicit artisan)** | **Yes (Own cluster, explicit artisan)** | **Yes (Own assigned tasks)** | No | No |
| View Attendance Records & History | **All clusters** | **Own cluster only** | **Own records only** | **Read-only (All)** | **Read-only (All)** |
| Submit Attendance Correction Request | No | No | **Yes (Own records only)** | No | No |
| Approve Daily Attendance / Review Corrections | **All clusters (non-self)** | **Own cluster (non-self)** | No | No | No |
| Mark Absent / On-Leave / Configure Shift Policy | **All clusters** | **Own cluster only** | No | No | No |
| Cluster Attendance Reports & Analytics | **All clusters** | **Own cluster only** | **Own summary only** | **Read-only (All)** | **Read-only (All)** |
| Artisan Productivity Metrics | **All clusters** | **Own cluster only** | **Own metrics only** | **Read-only (All)** | **Read-only (All)** |

- **Identity & Cluster Enforcement**:
  - For `ARTISAN` requests, `artisan` and `cluster` are always resolved server-side from `Artisan.findOne({ user: req.user._id })`. Client-supplied `artisan`, `cluster`, or `user` IDs are ignored or rejected.
  - Only `Artisan` records with `employmentStatus === 'ACTIVE'` (and `User.isActive === true`) can check in or have work logs started.

---

## 3. Attendance Workflow & Midnight Crossover

### 3.1 Single Open Session & Midnight Crossover Rules
1. **At Most One Open Session**:
   - An artisan can **never** have more than one open attendance session (`status` in `['CHECKED_IN', 'ON_BREAK']`) at any time, enforced by a partial unique index `{ artisan: 1 }` with `partialFilterExpression: { status: { $in: ['CHECKED_IN', 'ON_BREAK'] } }`.
2. **Preventing Check-In While Earlier Session Is Open**:
   - On `POST /api/attendance/check-in`, the server first checks for any existing open session (`status: { $in: ['CHECKED_IN', 'ON_BREAK'] }`) regardless of date.
   - If an open session exists (e.g., from yesterday or an ongoing overnight shift), check-in is rejected with **`409 Conflict`** identifying the open session's `attendanceDate` and instructing the user to check out first (or submit a `MISSED_CHECK_OUT` correction).
3. **Previous-Day Checkout Recovery**:
   - `POST /api/attendance/check-out` locates the artisan's single open session (`CHECKED_IN` or `ON_BREAK`), whether started today or on a previous day.
   - If the open session is within the maximum continuous session window (e.g., `<= 24 hours` from `checkInTime`), checkout succeeds, auto-closes any open break/work log, and calculates hours against the session's `shiftPolicySnapshot`.
   - If an unclosed session exceeds `24 hours` (forgotten checkout from days earlier), direct self-checkout is blocked (`400`) and the artisan must submit an `AttendanceCorrectionRequest` (`MISSED_CHECK_OUT`) for manager review.
4. **Overnight Shift Check-In Date Resolution (`crossesMidnight`)**:
   - `ShiftPolicy.crossesMidnight` is `true` when `shiftEndTime <= shiftStartTime` (e.g., `22:00` to `06:00`).
   - `attendanceDate` is always anchored to the **shift-start business date** in `shiftPolicy.timezone`.
   - When `crossesMidnight === false`, `attendanceDate` is always the local calendar date $D_{\text{local}}$ of the server timestamp $T$.
   - When `crossesMidnight === true`, the server evaluates two candidate shift windows in `shiftPolicy.timezone` using `earlyCheckInBufferMinutes` (default `120` min before `shiftStartTime`):
     1. **Previous Business Date Shift ($D_{\text{prev}} = D_{\text{local}} - 1\text{ day}$)**:
        - Eligible check-in window: `[shiftStart(D_prev) - earlyCheckInBufferMinutes, shiftEnd(D_local))` (e.g., for `22:00–06:00` with `120`-min buffer: `Dec 4 20:00` to `Dec 5 06:00`, exclusive of `06:00`).
        - If $T$ falls in this window (e.g., `Dec 5 01:00` in `Asia/Kolkata`), `attendanceDate` resolves to **`2026-12-04`** ($D_{\text{prev}}$), and `isLate` / `lateByMinutes` are evaluated against `Dec 4 22:00 + graceMinutes` (so `01:00` is `180` minutes late).
     2. **Current Business Date Shift ($D_{\text{local}}$)**:
        - Eligible check-in window: `[shiftStart(D_local) - earlyCheckInBufferMinutes, shiftEnd(D_local + 1 day))` (e.g., `Dec 5 20:00` to `Dec 6 06:00`).
        - If $T$ falls in this window (e.g., `Dec 5 21:45`), `attendanceDate` resolves to **`2026-12-05`** ($D_{\text{local}}$).
     3. **Outside Both Eligible Windows**:
        - Early-morning or daytime check-ins **after** `shiftEnd(D_local)` and **before** `shiftStart(D_local) - earlyCheckInBufferMinutes` (e.g., `Dec 5 07:00` or `14:00` on a `22:00–06:00` shift) are **never** blindly assigned to $D_{\text{prev}}$ or $D_{\text{local}}$; they are rejected with **`400 Bad Request`** (`Check-in timestamp is outside eligible overnight shift window`). Exceptional cases require manager manual entry or correction.
   - **Duplicate & Open-Session Protection**:
     - The single-open-session check (`409`) runs first, followed by `{ artisan, attendanceDate }` uniqueness (`409`) — so checking in at `Dec 4 22:30`, checking out at `Dec 5 02:00`, and attempting a second check-in at `Dec 5 03:00` (which also resolves to `2026-12-04`) is blocked as a duplicate for `2026-12-04`.
   - For `crossesMidnight: true`, `shiftEnd` is always computed on `attendanceDate + 1 calendar day` for early-departure and overtime calculations.

### 3.2 Standard Daily Flow
1. **Check-In (`POST /api/attendance/check-in`)**: Validates active artisan, no open session, no existing record for `attendanceDate`, captures `shiftPolicySnapshot`, computes `isLate` / `lateByMinutes`, sets `status = 'CHECKED_IN'`.
2. **Breaks (`POST /api/attendance/breaks/start`, `POST /api/attendance/breaks/end`)**: Multiple breaks allowed per shift within `maxBreakMinutes`; only one open break at a time.
3. **Task Work Logs (`POST /api/attendance/work-logs/start`, `POST /api/attendance/work-logs/:id/stop`)**: Tracks time spent on Milestone 7 tasks/assignments while `CHECKED_IN`.
4. **Check-Out (`POST /api/attendance/check-out`)**: Closes open break (if `ON_BREAK`) and auto-closes any `IN_PROGRESS` work log, computes durations, and classifies day (`PRESENT`, `HALF_DAY`, or `CHECKED_OUT`).
5. **Correction & Approval**: Artisan submits `AttendanceCorrectionRequest`; another authorized `CLUSTER_MANAGER` (same cluster) or `SUPER_ADMIN` reviews and approves.

---

## 4. Database Schema and Relationships

### 4.1 `ShiftPolicy` (`src/models/shiftPolicy.model.js`)
Defines authoritative shift schedule, break limits, and working-hour thresholds per cluster.
- `cluster`: ObjectId ref `Cluster`, required, unique
- `shiftStartTime`: String (`HH:mm`, default `'09:00'`)
- `shiftEndTime`: String (`HH:mm`, default `'17:30'`)
- `crossesMidnight`: Boolean (derived: `shiftEndTime <= shiftStartTime`, default `false`)
- `earlyCheckInBufferMinutes`: Number (minutes before `shiftStartTime` when check-in is accepted for that shift, default `120`, min `0`, max `240`)
- `graceMinutes`: Number (default `15`, min `0`, max `120`)
- `standardWorkMinutes`: Number (authoritative expected **net** working minutes per shift for overtime baseline, default `480`, min `60`, max `960`)
- `fullDayThresholdMinutes`: Number (minimum `netWorkedMinutes` to classify as `PRESENT`, default `450`, `<= standardWorkMinutes`)
- `halfDayThresholdMinutes`: Number (minimum `netWorkedMinutes` to classify as `HALF_DAY`, default `240`, `< fullDayThresholdMinutes`)
- `maxBreakMinutes`: Number (maximum allowed break minutes per shift, default `60`, min `0`, max `180`)
- `timezone`: String (default `'Asia/Kolkata'`)
- `updatedBy`: ObjectId ref `User`

### 4.2 `ArtisanAttendance` (`src/models/artisanAttendance.model.js`)
One record per artisan per business date (`attendanceDate`).
- `artisan`: ObjectId ref `Artisan`, required
- `user`: ObjectId ref `User`, required
- `cluster`: ObjectId ref `Cluster`, required
- `attendanceDate`: String (`YYYY-MM-DD`, required)
- `shiftPolicySnapshot`: Embedded subdocument (immutable snapshot captured at creation: `shiftStartTime`, `shiftEndTime`, `crossesMidnight`, `graceMinutes`, `standardWorkMinutes`, `fullDayThresholdMinutes`, `halfDayThresholdMinutes`, `maxBreakMinutes`, `timezone`)
- `checkInTime`: Date
- `checkOutTime`: Date
- `status`: Enum `['CHECKED_IN', 'ON_BREAK', 'CHECKED_OUT', 'ABSENT', 'ON_LEAVE', 'HALF_DAY', 'PRESENT']`
- `approvalStatus`: Enum `['PENDING', 'APPROVED', 'CORRECTION_REQUESTED', 'REJECTED']`, default `'PENDING'`
- `breaks`: Subdocument array `[{ startTime: Date, endTime: Date, durationMinutes: Number, breakType: Enum(['LUNCH', 'TEA', 'PERSONAL', 'OTHER']), notes: String }]`
- `totalBreakMinutes`: Number (default `0`, min `0`)
- `excessBreakMinutes`: Number (default `0`, min `0`)
- `isBreakExceeded`: Boolean (default `false`)
- `grossMinutes`: Number (default `0`, min `0`)
- `netWorkedMinutes`: Number (default `0`, min `0`)
- `overtimeMinutes`: Number (default `0`, min `0`)
- `isLate`: Boolean (default `false`)
- `lateByMinutes`: Number (default `0`, min `0`)
- `isEarlyDeparture`: Boolean (default `false`)
- `earlyDepartureMinutes`: Number (default `0`, min `0`)
- `source`: Enum `['WEB', 'MOBILE', 'MANAGER_ENTRY']`, default `'WEB'`
- `approvedBy`: ObjectId ref `User`, default `null`
- `approvedAt`: Date, default `null`
- `remarks`: String (max 500)
- `createdBy` / `updatedBy`: ObjectId ref `User`
- **Indexes**:
  - `{ artisan: 1, attendanceDate: 1 }` (`unique: true`)
  - `{ artisan: 1 }` (`unique: true`, `partialFilterExpression: { status: { $in: ['CHECKED_IN', 'ON_BREAK'] } }`) — guarantees at most one open session per artisan across all dates
  - `{ cluster: 1, attendanceDate: 1, status: 1 }`
  - `{ cluster: 1, approvalStatus: 1, attendanceDate: -1 }`

### 4.3 `AttendanceCorrectionRequest` (`src/models/attendanceCorrection.model.js`)
Immutable-after-review audit trail for attendance adjustments.
- `attendance`: ObjectId ref `ArtisanAttendance`, required
- `artisan`: ObjectId ref `Artisan`, required
- `cluster`: ObjectId ref `Cluster`, required
- `attendanceDate`: String (`YYYY-MM-DD`, required)
- `requestType`: Enum `['MISSED_CHECK_IN', 'MISSED_CHECK_OUT', 'TIME_ADJUSTMENT', 'BREAK_ADJUSTMENT', 'STATUS_CORRECTION']`
- `requestedCheckInTime`: Date
- `requestedCheckOutTime`: Date
- `requestedBreaks`: Optional array of `{ startTime: Date, endTime: Date, breakType: String, notes: String }` (used for `BREAK_ADJUSTMENT`)
- `requestedStatus`: Enum `['PRESENT', 'HALF_DAY', 'ON_LEAVE', 'ABSENT']`
- `previousSnapshot`: Mixed (immutable snapshot of `checkInTime`, `checkOutTime`, `breaks`, `totalBreakMinutes`, `netWorkedMinutes`, `status`, `approvalStatus` before review)
- `reason`: String (required, 5–500 chars)
- `status`: Enum `['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']`, default `'PENDING'`
- `requestedBy`: ObjectId ref `User`, required
- `reviewedBy`: ObjectId ref `User`, default `null`
- `reviewedAt`: Date, default `null`
- `reviewNotes`: String (max 500)
- **Indexes**:
  - `{ attendance: 1 }` (`unique: true`, `partialFilterExpression: { status: 'PENDING' }`) — prevents concurrent duplicate pending requests
  - `{ attendance: 1, createdAt: -1 }`
  - `{ cluster: 1, status: 1, createdAt: -1 }`
  - `{ artisan: 1, createdAt: -1 }`

### 4.4 `ArtisanWorkLog` (`src/models/artisanWorkLog.model.js`)
Task-wise time tracking linked to Milestone 7 production entities.
- `attendance`: ObjectId ref `ArtisanAttendance`, required
- `artisan`: ObjectId ref `Artisan`, required
- `cluster`: ObjectId ref `Cluster`, required
- `attendanceDate`: String (`YYYY-MM-DD`, required)
- `productionPlan`: ObjectId ref `ProductionPlan`, required
- `productionBatch`: ObjectId ref `ProductionBatch`, required
- `artisanAssignment`: ObjectId ref `ArtisanAssignment`, default `null`
- `productionTask`: ObjectId ref `ProductionTask`, default `null`
- `startTime`: Date, required
- `endTime`: Date, default `null`
- `durationMinutes`: Number (default `0`, min `0`)
- `status`: Enum `['IN_PROGRESS', 'COMPLETED', 'AUTO_CLOSED']`, default `'IN_PROGRESS'`
- `startedBy`: ObjectId ref `User`, required (tracks whether artisan or manager initiated)
- `stoppedBy`: ObjectId ref `User`, default `null` (tracks who stopped; `null` if `AUTO_CLOSED` on checkout)
- `notes`: String (max 500)
- **Indexes**:
  - `{ artisan: 1, status: 1 }` (`unique: true`, `partialFilterExpression: { status: 'IN_PROGRESS' }`) — guarantees at most one active task timer per artisan
  - `{ attendance: 1, startTime: 1 }`
  - `{ productionTask: 1 }`, `{ productionBatch: 1, artisan: 1 }`

---

## 5. API Endpoint Specifications (`/api/attendance`)

Mounted in `src/app.js` as `app.use('/api/attendance', attendanceRoutes);`. All routes require `authenticate`.

| Method | Path | Description | Allowed Roles |
|---|---|---|---|
| `POST` | `/api/attendance/check-in` | Artisan daily check-in | `ARTISAN` |
| `POST` | `/api/attendance/check-out` | Artisan daily check-out (auto-closes open break/work log) | `ARTISAN` |
| `POST` | `/api/attendance/breaks/start` | Start a break on active attendance | `ARTISAN` |
| `POST` | `/api/attendance/breaks/end` | End active break | `ARTISAN` |
| `GET` | `/api/attendance/my` | Artisan's own attendance history (paginated, date filters) | `ARTISAN` |
| `GET` | `/api/attendance` | List attendance records (cluster-scoped for manager) | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |
| `GET` | `/api/attendance/:id` | Get single attendance record with breaks & work logs | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` (own), `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |
| `POST` | `/api/attendance/manual` | Manager marks `ABSENT` / `ON_LEAVE` / manual entry | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `PATCH` | `/api/attendance/:id/approve` | Approve daily attendance record (non-self) | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `POST` | `/api/attendance/:id/corrections` | Submit attendance correction request | `ARTISAN` (own) |
| `GET` | `/api/attendance/corrections` | List correction requests | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` (own) |
| `PATCH` | `/api/attendance/corrections/:correctionId/review` | Approve or reject correction request (non-self) | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `POST` | `/api/attendance/work-logs/start` | Start task-wise work timer (explicit `artisan` required for manager/admin) | `ARTISAN`, `CLUSTER_MANAGER`, `SUPER_ADMIN` |
| `POST` | `/api/attendance/work-logs/:logId/stop` | Stop active task work timer | `ARTISAN` (own), `CLUSTER_MANAGER`, `SUPER_ADMIN` |
| `GET` | `/api/attendance/work-logs` | List task work logs (filtered by batch/task/artisan/date) | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` (own), `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |
| `PUT` | `/api/attendance/shift-policy/:clusterId` | Create/update cluster `ShiftPolicy` | `SUPER_ADMIN`, `CLUSTER_MANAGER` (own cluster) |
| `GET` | `/api/attendance/shift-policy/:clusterId` | View cluster `ShiftPolicy` | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` (own cluster) |
| `GET` | `/api/attendance/reports/cluster-summary` | Cluster-wise daily/monthly attendance & punctuality report | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |
| `GET` | `/api/attendance/reports/analytics` | Attendance trends, absenteeism, overtime & break analytics | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |
| `GET` | `/api/attendance/reports/productivity` | Artisan productivity metrics (hours vs. `ProductionProgress`) | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` (own), `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |

---

## 6. Attendance State Machine

```text
(None) ──check-in──▶ CHECKED_IN ◀──break-end── ON_BREAK
                         │                        │
                     check-out                check-out (auto-ends break)
                         ▼                        ▼
                    CHECKED_OUT ──(auto-classify / approve)──▶ PRESENT | HALF_DAY

(None) ──manager manual entry──▶ ABSENT | ON_LEAVE
```
- **Allowed Transitions**:
  - `CHECKED_IN`: `['ON_BREAK', 'CHECKED_OUT']`
  - `ON_BREAK`: `['CHECKED_IN', 'CHECKED_OUT']`
  - `CHECKED_OUT`: `['PRESENT', 'HALF_DAY']`
  - `ABSENT`, `ON_LEAVE`: `['PRESENT', 'HALF_DAY']` (only via approved `AttendanceCorrectionRequest`)
  - `PRESENT`, `HALF_DAY`: modifiable only via approved `AttendanceCorrectionRequest`
- **Approval State (`approvalStatus`)**:
  - `PENDING` → `APPROVED` (non-self manager/admin approval)
  - `PENDING` / `APPROVED` → `CORRECTION_REQUESTED` (on correction submission) → `APPROVED` / `REJECTED` (on correction review)

---

## 7. Working Hours Calculation Rules

All calculations use the record's immutable **`shiftPolicySnapshot`** captured at creation. Updating a cluster's `ShiftPolicy` **never** retroactively alters historical `ArtisanAttendance` records.

1. **Relationship Between Policy Thresholds**:
   - `standardWorkMinutes`: Authoritative expected net working minutes for a standard shift (e.g. `480`), used as the **overtime baseline**.
   - `fullDayThresholdMinutes`: Minimum `netWorkedMinutes` for `PRESENT` classification (e.g. `450`, always `<= standardWorkMinutes`).
   - `halfDayThresholdMinutes`: Minimum `netWorkedMinutes` for `HALF_DAY` classification (e.g. `240`, always `< fullDayThresholdMinutes`).
   - `maxBreakMinutes`: Maximum permitted break minutes per shift (e.g. `60`).
2. **Durations**:
   - `grossMinutes = max(0, round((checkOutTime - checkInTime) / 60000))`
   - `totalBreakMinutes = sum(b.durationMinutes for b in breaks)`
   - `excessBreakMinutes = max(0, totalBreakMinutes - snapshot.maxBreakMinutes)`
   - `isBreakExceeded = excessBreakMinutes > 0`
   - `netWorkedMinutes = max(0, grossMinutes - totalBreakMinutes)`
3. **Late Arrival & Early Departure (Supporting `crossesMidnight`)**:
   - `shiftStart = zonedDateTime(attendanceDate, snapshot.shiftStartTime, snapshot.timezone)`
   - `shiftEndDate = snapshot.crossesMidnight ? addDays(attendanceDate, 1) : attendanceDate`
   - `shiftEnd = zonedDateTime(shiftEndDate, snapshot.shiftEndTime, snapshot.timezone)`
   - `isLate = checkInTime > addMinutes(shiftStart, snapshot.graceMinutes)`
   - `lateByMinutes = isLate ? round((checkInTime - shiftStart) / 60000) : 0`
   - `isEarlyDeparture = checkOutTime < shiftEnd`
   - `earlyDepartureMinutes = isEarlyDeparture ? round((shiftEnd - checkOutTime) / 60000) : 0`
4. **Authoritative Overtime**:
   - `overtimeMinutes = max(0, netWorkedMinutes - snapshot.standardWorkMinutes)`
5. **Day Classification on Checkout**:
   - `netWorkedMinutes >= snapshot.fullDayThresholdMinutes` → `PRESENT`
   - `netWorkedMinutes >= snapshot.halfDayThresholdMinutes` → `HALF_DAY`
   - `< snapshot.halfDayThresholdMinutes` → `CHECKED_OUT` (requires manager review/approval)

---

## 8. Break Management Rules

1. **Multiple Breaks**: Artisans may take multiple breaks per shift (`LUNCH`, `TEA`, `PERSONAL`, `OTHER`), provided only one break is open (`endTime === null`) at any time.
2. **Maximum Break Duration Enforcement**:
   - `POST /api/attendance/breaks/start` is rejected (`400`) if `totalBreakMinutes >= shiftPolicySnapshot.maxBreakMinutes` (no new break can start once the allowance is exhausted).
   - `POST /api/attendance/breaks/end` **always succeeds** so an artisan is never trapped in `ON_BREAK` status; if the completed break pushes `totalBreakMinutes > maxBreakMinutes`, `excessBreakMinutes` and `isBreakExceeded = true` are recorded for manager review.
3. **Checkout While on Break**:
   - Permitted. `POST /api/attendance/check-out` when `status === 'ON_BREAK'` atomically closes the open break (`endTime = checkOutTime`), updates `totalBreakMinutes` / `excessBreakMinutes`, and completes checkout.
4. **Manager Corrections & Audit**:
   - Artisans cannot directly edit or delete breaks. Break adjustments require an `AttendanceCorrectionRequest` (`BREAK_ADJUSTMENT`) with `requestedBreaks[]`, preserving the original `breaks[]` in `previousSnapshot`.

---

## 9. Work-Log Ownership & Production Task Integration

1. **Actor & Ownership Rules**:
   - **`ARTISAN`**: Resolves `artisan` from `req.user._id`; sets `startedBy = req.user._id` (and `stoppedBy = req.user._id` on stop). Cannot pass another artisan's ID.
   - **`CLUSTER_MANAGER` / `SUPER_ADMIN`**: May start or stop work logs on behalf of an artisan **only** when `artisan` ID is explicitly provided in the payload (`validateObjectId(artisan)`).
     - `CLUSTER_MANAGER` is strictly validated via `assertClusterAccess(artisanDoc.cluster, req.user)` — cross-cluster work-log creation/stopping returns `403`.
     - Server verifies the target artisan has an active `CHECKED_IN` attendance session (not `ON_BREAK` or `CHECKED_OUT`).
     - `ArtisanWorkLog.artisan` records the worker; `startedBy` / `stoppedBy` record the acting manager/admin user ID for full accountability.
2. **Milestone 7 Validation & Auto-Close**:
   - `ProductionBatch` must belong to the same `cluster` and not be `CANCELLED` or `QC_APPROVED`.
   - `ProductionTask` (if provided) must belong to the same `cluster` and `productionBatch` and be assigned to `artisan`.
   - Partial unique index `{ artisan: 1, status: 1 }` (`status: 'IN_PROGRESS'`) blocks overlapping task timers (`409`).
   - `check-out` automatically closes any `IN_PROGRESS` work log (`status: 'AUTO_CLOSED'`, `endTime: checkOutTime`, `stoppedBy: null`).

---

## 10. Correction & Approval Security

1. **Self-Approval Prevention**:
   - `PATCH /api/attendance/corrections/:correctionId/review`: Rejects (`403`) if `correction.requestedBy.toString() === req.user._id.toString()` OR `attendance.user.toString() === req.user._id.toString()`.
   - `PATCH /api/attendance/:id/approve`: Rejects (`403`) if `attendance.user.toString() === req.user._id.toString()`, AND for `source === 'MANAGER_ENTRY'`, rejects (`403`) if `attendance.createdBy.toString() === req.user._id.toString()` (another authorized manager or `SUPER_ADMIN` must approve manual entries).
2. **Immutable Correction History & Snapshots**:
   - `previousSnapshot` is captured at submission and never overwritten.
   - Once a correction reaches `APPROVED` or `REJECTED`, it is immutable (enforced by service checks and Mongoose `pre('findOneAndUpdate')` / `pre('deleteOne')` guards).
3. **Concurrent Submissions & Approvals**:
   - Partial unique index `{ attendance: 1 }` (`status: 'PENDING'`) ensures concurrent duplicate submissions fail with `409 Conflict`.
   - `review` uses atomic `AttendanceCorrectionRequest.findOneAndUpdate({ _id: correctionId, status: 'PENDING' }, ...)` so two simultaneous approvals result in one `200` and one `409 Conflict`.

---

## 11. Productivity Calculation Methodology

All productivity queries read `ArtisanAttendance`, `ArtisanWorkLog`, and Milestone 7 `ProductionProgress` **read-only** (never modifying Milestone 7 counters):

1. **Artisan Attribution**:
   - `ProductionProgress` records are grouped strictly by `ProductionProgress.artisan` within `[startDate, endDate]`.
2. **Preventing Double-Counting of Rework**:
   - In Milestone 7, `goodQuantityDelta` on a `REWORK` batch already represents newly accepted good units, while `reworkedQuantityDelta` is a tracking counter on that rework batch.
   - Therefore:
     - `totalGoodUnits = sum(goodQuantityDelta)` (**never** add `reworkedQuantityDelta` to `totalGoodUnits`)
     - `totalRejectedUnits = sum(rejectedQuantityDelta)`
     - `totalReworkedUnits = sum(reworkedQuantityDelta)` (reported separately as a rework metric)
     - `Quality Yield % = (totalGoodUnits + totalRejectedUnits) > 0 ? round4((totalGoodUnits / (totalGoodUnits + totalRejectedUnits)) * 100) : 0`
3. **Missing or Incomplete Work-Log Handling**:
   - Work logs still in `IN_PROGRESS` status are **excluded** from `taskLoggedMinutes` (surfaced separately as `activeUnclosedWorkLogs`).
   - If an artisan has `netWorkedMinutes > 0` and `ProductionProgress` output but `taskLoggedMinutes === 0`, **Units per Worked Hour** (`round4(totalGoodUnits / (netWorkedMinutes / 60))`) is still computed from `ArtisanAttendance.netWorkedMinutes`, while `taskUtilizationPercent` is `0` and `daysWithoutWorkLogs` is reported.
4. **Effect of Corrected Attendance**:
   - Productivity reports read `ArtisanAttendance.netWorkedMinutes`, which updates **only** when an `AttendanceCorrectionRequest` is `APPROVED`. `PENDING` or `REJECTED` corrections have zero effect on productivity reports.

---

## 12. Validation and Security Rules

- **Server-Side Timestamps**: `checkInTime`, `checkOutTime`, break times, and work-log times use server `new Date()`.
- **Mass-Assignment Protection**: Explicit field whitelists on all endpoints; computed/protected fields (`artisan`, `user`, `cluster`, `shiftPolicySnapshot`, `approvedBy`, `approvalStatus`, `netWorkedMinutes`, `startedBy`) cannot be injected by clients.
- **Cross-Cluster Isolation**: `CLUSTER_MANAGER` access gated by `assertClusterAccess(cluster, req.user)` (`403` on mismatch).
- **ObjectId & Input Validation**: `validateObjectId` on all IDs; date ranges validated (`endDate >= startDate`).

---

## 13. Automated Testing Strategy

Isolated `node:test` integration suites using dedicated test database (`kaira_m8_test`):
1. **Midnight Crossover, Overnight Date Resolution & Single Open Session**:
   - Block new check-in (`409`) when previous day's `CHECKED_IN`/`ON_BREAK` session is still open.
   - Verify previous-day checkout recovery within 24h and rejection (`400`) beyond 24h (requiring `MISSED_CHECK_OUT` correction).
   - **Valid overnight check-in after midnight**: Shift `22:00–06:00` (`Asia/Kolkata`), `earlyCheckInBufferMinutes: 120`, `graceMinutes: 15`; artisan checks in at `2026-12-05T01:00:00+05:30` → resolves `attendanceDate` to `'2026-12-04'`, marks `isLate: true`, `lateByMinutes: 180`, and computes `shiftEnd` as `2026-12-05 06:00`.
   - **Valid overnight pre-shift buffer check-in**: Artisan checks in at `2026-12-05T21:30:00+05:30` → resolves `attendanceDate` to `'2026-12-05'`, `isLate: false`, `lateByMinutes: 0`.
   - **Invalid early-morning check-in outside shift window**: Artisan checks in at `2026-12-05T07:00:00+05:30` (after `06:00` shift end and before `20:00` buffer) → rejected (`400`), not assigned to `'2026-12-04'` or `'2026-12-05'`.
   - **Duplicate overnight check-in after checkout**: Artisan checks in `2026-12-04 22:10`, checks out `2026-12-05 02:00`, then attempts check-in `2026-12-05 03:00` → resolves to `'2026-12-04'` and fails (`409`) due to existing record for `'2026-12-04'`.
2. **Shift Calculations & Policy Snapshot Immutability**:
   - Verify `overtimeMinutes` uses `standardWorkMinutes` (not `fullDayThresholdMinutes`).
   - Update cluster `ShiftPolicy` and verify historical `ArtisanAttendance` records retain original `shiftPolicySnapshot` and unchanged calculations.
3. **Break Management**:
   - Multiple breaks allowed; `breaks/start` blocked (`400`) once `totalBreakMinutes >= maxBreakMinutes`.
   - Checkout while `ON_BREAK` closes open break and completes checkout.
   - `BREAK_ADJUSTMENT` correction updates breaks only on approval and preserves `previousSnapshot`.
4. **Work-Log Ownership & Cross-Cluster Security**:
   - `CLUSTER_MANAGER` starts/stops work log for same-cluster `CHECKED_IN` artisan (`startedBy`/`stoppedBy` = manager, `artisan` = worker).
   - Block cross-cluster manager (`403`), missing `artisan` ID (`400`), and target artisan not `CHECKED_IN` (`400`).
5. **Correction Approval Security & Concurrency**:
   - Block self-approval of correction requests and manager-created manual entries (`403`).
   - Verify finalized corrections are immutable.
   - Concurrent `POST /corrections` returns `[201, 409]`; concurrent `PATCH /review` returns `[200, 409]`.
6. **Productivity Calculations & Non-Mutation**:
   - Verify `ProductionProgress.artisan` attribution, `reworkedQuantityDelta` not double-counted in `totalGoodUnits`, `IN_PROGRESS` work logs excluded, missing work logs handled gracefully, only `APPROVED` corrections reflected, and Milestone 7 counters untouched.
7. **Full Regression**: Execute `npm test` after every phase.

---

## 14. Implementation Phases

- **Phase 1 – Models, Shift Policy & Core Check-In/Out**: `ShiftPolicy`, `ArtisanAttendance` (with single-open-session index and `shiftPolicySnapshot`), midnight crossover, check-in/out, and break management.
- **Phase 2 – Correction & Approval Workflow**: `AttendanceCorrectionRequest`, non-self approval guards, atomic review, manual entries, and audit snapshots.
- **Phase 3 – Production Task Work Logs**: `ArtisanWorkLog`, artisan/manager ownership rules, Milestone 7 validation, and auto-close on checkout.
- **Phase 4 – Reports, Analytics & Productivity**: Cluster summaries, punctuality/overtime/break analytics, and `ProductionProgress` productivity aggregations.
- **Phase 5 – API Hardening & Final QA Audit**: Full `/api/attendance` integration, concurrency/edge-case tests, and `npm test` regression verification.
