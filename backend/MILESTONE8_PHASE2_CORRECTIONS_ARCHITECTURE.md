# KAIRA – Milestone 8: Artisan Attendance & Work Tracking
## Phase 2 – Attendance Corrections Architecture Specification

**Version:** `1.13`  
**Date:** 2026-12-04  
**Status:** Revised Architecture Specification (Pending Review & Approval — No Source Code Implemented)  
**Target Codebase:** `D:\kaira\backend`  
**Stack:** Node.js (ES Modules), Express.js, MongoDB + Mongoose, JWT Authentication, RBAC

---

## 1. Executive Summary

Milestone 8 Phase 1 & Phase 1.1 established `ShiftPolicy`, `ArtisanAttendance`, timezone-aware overnight date resolution, break tracking, single-open-session enforcement, `shiftPolicySnapshot` immutability, and optimistic concurrency (`135/135` tests passing).

**Phase 2 – Attendance Corrections** extends the approved Phase 1 implementation to support:
1. **`MISSED_CHECK_OUT`** corrections (recovering sessions whose elapsed time exceeds Phase 1's 24-hour self-checkout limit, as well as forgotten same-day/overnight checkouts).
2. **`BREAK_ADJUSTMENT`** corrections (correcting break start/end times, adding missed breaks, or removing invalid breaks).
3. **Controlled Manager/Admin Review & Approval** with strict non-self-approval, immutable submission snapshots, two-document optimistic concurrency, standalone MongoDB crash recovery, and automatic metric recalculation using the stored `shiftPolicySnapshot`.

---

## 2. Existing System Integration Analysis

| Existing Module | Integration Point | Phase 2 Usage / Constraint |
|---|---|---|
| [artisanAttendance.model.js](file:///d:/kaira/backend/src/models/artisanAttendance.model.js) | `ArtisanAttendance`, `ATTENDANCE_APPROVAL_STATUSES`, `BREAK_TYPES` | Already includes `approvalStatus`, `approvedBy`, `approvedAt`, `__v`, and Phase 1.1 `shiftPolicySnapshot` immutability hooks. Phase 2 adds `lastCorrectionOperationId: { type: String, default: null }`, `resolutionLockEpoch: { type: Number, default: 0 }` (monotonic fencing counter), and `resolutionLock: { correctionId, operationId, fencingToken, acquiredAt, renewedAt, leaseExpiresAt }` (default `null`), and **never** touches `shiftPolicySnapshot`. |
| `attendanceMutation.service.js` *(Planned Phase 2.1)* | Centralized Guarded Attendance Writer | **Sole authorized writer** for all `ArtisanAttendance` mutations across Phase 1 (`attendance.service.js` integrated in Phase 2.1; untouched now) and Phase 2. Enforces `resolutionLock` + `__v` checks on every write and prohibits direct `bulkWrite` / `collection.*` bypasses. |
| [attendanceCalculations.js](file:///d:/kaira/backend/src/utils/attendanceCalculations.js) | `computeCheckoutMetrics()`, `addDaysToDateString()`, `zonedDateTimeToUtc()` | Reused directly during `MISSED_CHECK_OUT` and `BREAK_ADJUSTMENT` approval using the stored `attendance.shiftPolicySnapshot`. |
| [attendance.routes.js](file:///d:/kaira/backend/src/routes/attendance.routes.js) | `/api/attendance` router | **Critical Route Ordering:** Static routes (`/corrections/my`, `/corrections`, `/corrections/:id`, `/:attendanceId/corrections`) **must** be registered **before** `GET /api/attendance/:id` so Express never matches `"corrections"` as `:id`. |
| [auth.middleware.js](file:///d:/kaira/backend/src/middleware/auth.middleware.js) | `authenticate`, `authorizeRoles` | Enforces JWT identity and role guards on all correction endpoints. |
| [cluster.service.js](file:///d:/kaira/backend/src/services/cluster.service.js) | `assertClusterAccess(cluster, requester)` | Enforces cluster isolation for `CLUSTER_MANAGER`. |
| [transaction.js](file:///d:/kaira/backend/src/utils/transaction.js) | `runWithTransactionFallback(work, standaloneFallback)` | Used for multi-document correction approval + attendance updates, paired with explicit compensating rollbacks and idempotent crash recovery on standalone MongoDB. |
| Milestone 7 Production Models | `ProductionBatch`, `ProductionProgress`, etc. | **Zero coupling / zero mutation.** Phase 2 never modifies Milestone 7 production collections. |

---

## 3. Data Model and Schema Definitions

### 3.1 `AttendanceCorrectionRequest` (`src/models/attendanceCorrection.model.js`)

```text
CORRECTION_REQUEST_TYPES = ['MISSED_CHECK_OUT', 'BREAK_ADJUSTMENT']
CORRECTION_STATUSES      = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']
CORRECTION_SYNC_STATES   = [
  'SYNC_PENDING_SUBMIT',
  'SYNC_PENDING_APPROVE',
  'SYNC_PENDING_REJECT',
  'SYNC_PENDING_CANCEL',
  'SYNC_PENDING_RESOLVE',
  'SYNCED',
  'SYNC_ABORTED',
  'SYNC_CONFLICT',
  'MANUAL_INTERVENTION_REQUIRED',
]
```

| Field | Type & Constraints | Description |
|---|---|---|
| `artisan` | `ObjectId` ref `Artisan`, required, `immutable: true` | Artisan whose attendance is being corrected |
| `user` | `ObjectId` ref `User`, required, `immutable: true` | User account linked to `artisan` |
| `cluster` | `ObjectId` ref `Cluster`, required, `immutable: true` | Cluster from `ArtisanAttendance.cluster` |
| `attendance` | `ObjectId` ref `ArtisanAttendance`, required, `immutable: true` | Target attendance record |
| `attendanceDate` | `String` (`YYYY-MM-DD`), required, `immutable: true` | Copied from `ArtisanAttendance.attendanceDate` |
| `requestType` | `String` enum `CORRECTION_REQUEST_TYPES`, required, `immutable: true` | `'MISSED_CHECK_OUT'` or `'BREAK_ADJUSTMENT'` |
| `reason` | `String`, required, trim, `5..500` chars, `immutable: true` | Mandatory artisan justification |
| `previousSnapshot` | Embedded subdocument, required, `immutable: true` | **Captured once at submission and never overwritten:** `{ checkInTime, checkOutTime, status, approvalStatus, breaks, totalBreakMinutes, excessBreakMinutes, isBreakExceeded, grossMinutes, netWorkedMinutes, overtimeMinutes, isLate, lateByMinutes, isEarlyDeparture, earlyDepartureMinutes, attendanceVersionAtSubmission }` |
| `attendanceVersionAfterCorrectionRequest` | `Number`, default `null` | Expected `ArtisanAttendance.__v` (`attendanceVersionAtSubmission + 1`) after Submission Step 3 sets `CORRECTION_REQUESTED`; used by Approval, Rejection, and Cancellation |
| `activeOperation` | Embedded subdocument, default `null` | Durable operation context persisted **before** any `ArtisanAttendance` write: `{ operationId: String (UUID), action: 'SUBMIT' \| 'APPROVE' \| 'REJECT' \| 'CANCEL', expectedBeforeVersion: Number, expectedAfterVersion: Number, startedAt: Date }` |
| `conflictDetectedAt` | `Date`, default `null` | Timestamp when `syncState` entered `'SYNC_CONFLICT'` |
| `conflictReason` | `String`, trim, maxlength `300`, default `null` | Machine/human-readable reason for `SYNC_CONFLICT` |
| `pendingResolution` | Embedded subdocument, default `null` | Temporary durable state during `SYNC_PENDING_RESOLVE` on standalone MongoDB: `{ resolutionOperationId: String (UUID), fencingToken: Number, resolutionAction, resolutionNotes, expectedAttendanceVersion, confirmInterveningUpdates, resolvedBy, startedAt }` |
| `conflictResolution` | Embedded subdocument, default `null`, `immutable: true` (once set) | Immutable audit record preserving `originalOperation` (`activeOperation` copy), `conflictDetectedAt`, `conflictReason`, `resolvedBy`, `resolvedAt`, `resolutionAction`, `resolutionNotes`, `observedAttendanceVersion`, `resultingSyncState` |
| `requestedChanges` | Embedded subdocument, required, `immutable: true` | For `MISSED_CHECK_OUT`: `{ checkOutTime: Date }`. For `BREAK_ADJUSTMENT`: `{ breaks: [{ startTime: Date, endTime: Date, breakType: BREAK_TYPES, notes?: String }] }` |
| `status` | `String` enum `CORRECTION_STATUSES`, default `'PENDING'` | Lifecycle state |
| `syncState` | `String` enum `CORRECTION_SYNC_STATES`, default `'SYNC_PENDING_SUBMIT'` | Tracks two-document synchronization state for standalone MongoDB crash detection & idempotent recovery |
| `submittedAt` | `Date`, default `Date.now`, `immutable: true` | Submission timestamp |
| `submittedBy` | `ObjectId` ref `User`, required, `immutable: true` | User who submitted (`req.user._id`) |
| `reviewedAt` | `Date`, default `null` | Review decision timestamp |
| `reviewedBy` | `ObjectId` ref `User`, default `null` | Manager/Admin who approved or rejected |
| `reviewerComments` | `String`, trim, maxlength `500` | Optional on approval; **required** (`5..500` chars) on rejection |
| `cancelledAt` | `Date`, default `null` | Set when artisan cancels a `PENDING` request |
| `cancelledBy` | `ObjectId` ref `User`, default `null` | Set when artisan cancels |
| `appliedAt` | `Date`, default `null` | Set once `ArtisanAttendance` recalculation is persisted (`null` on `APPROVED` flags unapplied crash state for recovery) |
| `createdAt`, `updatedAt` | Mongoose `timestamps: true` | Standard audit timestamps |

### 3.2 Indexes on `AttendanceCorrectionRequest`
1. `{ attendance: 1 }` — **`unique: true`, `partialFilterExpression: { status: 'PENDING' }`**  
   Guarantees at most **one `PENDING` correction request per attendance record** at any time.
2. `{ syncState: 1, updatedAt: 1 }` — Fast startup/on-demand detection of incomplete two-document operations (`syncState` in `['SYNC_PENDING_SUBMIT', 'SYNC_PENDING_APPROVE', 'SYNC_PENDING_REJECT', 'SYNC_PENDING_CANCEL', 'SYNC_PENDING_RESOLVE']`).
3. `{ status: 1, appliedAt: 1 }` — Fast lookup for unapplied `APPROVED` records (`status: 'APPROVED', appliedAt: null`).
4. `{ artisan: 1, createdAt: -1 }` — Fast artisan self-history listing.
5. `{ cluster: 1, status: 1, createdAt: -1 }` — Fast manager pending-review queue.
6. `{ attendance: 1, createdAt: -1 }` — Chronological correction audit history per attendance record.

---

## 4. State Machines

### 4.1 `AttendanceCorrectionRequest.status`
```text
(Submitted) ──▶ PENDING ──(Manager/Admin Approve)──▶ APPROVED  [Terminal]
                   │
                   ├──(Manager/Admin Reject)───────▶ REJECTED  [Terminal]
                   │
                   └──(Artisan Cancel)─────────────▶ CANCELLED [Terminal]
```
- `APPROVED`, `REJECTED`, and `CANCELLED` are **strictly terminal**. (On standalone MongoDB, only an internal pre-`appliedAt` compensating rollback may revert an unapplied `APPROVED` claim back to `PENDING` if the `ArtisanAttendance` update fails immediately.)

### 4.2 `ArtisanAttendance.approvalStatus` Interaction
```text
PENDING / APPROVED ──(Correction Submitted)──▶ CORRECTION_REQUESTED
                                                  │
        ┌──(Correction Approved)──────────────────┴──(Correction Rejected / Cancelled)──┐
        ▼                                                                                ▼
    APPROVED                                                        Restored to pre-request approvalStatus
                                                                    from previousSnapshot.approvalStatus
```

---

## 5. Missed Check-Out Workflow (`MISSED_CHECK_OUT`)

1. **Eligibility**:
   - Target `ArtisanAttendance` must have `checkInTime !== null`, `checkOutTime === null`, and `status` in `['CHECKED_IN', 'ON_BREAK']`.
   - If `checkOutTime !== null`, `MISSED_CHECK_OUT` is rejected (`400`, checkout already recorded).
2. **Separated Time Limits & Exact Timestamp Comparisons**:
   - **Limit A — Maximum Actual Attendance-Session Duration (`maxCorrectionSessionHours`, configurable, default `24 hours`)**:
     - Compares **`requestedChanges.checkOutTime - attendance.checkInTime <= maxCorrectionSessionHours * 3600000`**.
     - **Why this supports >24h recovery**: Phase 1 self-checkout checks elapsed wall-clock time (`now - checkInTime > 24h`) to block forgotten checkouts. Phase 2 `MISSED_CHECK_OUT` checks the **actual worked session duration** (`requestedCheckOutTime - checkInTime`). Thus, an 8-hour shift checked in 3 days ago (`now - checkInTime = 72h`, `requestedCheckOutTime - checkInTime = 8h <= 24h`) is **fully eligible** for recovery.
     - **Genuine Sessions > `maxCorrectionSessionHours`**: Sessions whose actual duration genuinely exceeds `24h` are rejected (`400`) on standard artisan submission unless `maxCorrectionSessionHours` is configured higher in policy or handled by `SUPER_ADMIN` override (see Section 14).
   - **Limit B — Maximum Correction Submission Age (`maxCorrectionAgeDays`, configurable, default `30 days`)**:
     - Compares **`submittedAt - attendance.checkInTime <= maxCorrectionAgeDays * 86400000`**.
     - Prevents stale backdated submissions after payroll/reporting cutoffs.
3. **Timestamp Ordering & Overnight Rules**:
   - `requestedChanges.checkOutTime <= now` (no future timestamps at submission or approval).
   - `requestedChanges.checkOutTime > attendance.checkInTime`.
   - If `attendance.breaks` has an open break (`endTime === null`), `requestedCheckOutTime >= openBreak.startTime` (and `>= max(closedBreak.endTime)`).
   - Overnight shifts (`crossesMidnight: true`): `attendanceDate` remains anchored to the shift-start date, and `computeCheckoutMetrics()` uses `attendance.shiftPolicySnapshot` (`attendanceDate + 1 day` for `shiftEnd`) automatically.
4. **Duplicate & Post-Correction Behavior**:
   - Partial unique index blocks a second `PENDING` request (`409`).
   - Once `APPROVED`, `checkOutTime` is populated and `status` becomes `PRESENT`, `HALF_DAY`, or `CHECKED_OUT`; subsequent `MISSED_CHECK_OUT` requests on that record fail (`400`).

---

## 6. Break Adjustment Workflow (`BREAK_ADJUSTMENT`)

1. **Supported Operations**:
   - `requestedChanges.breaks` supplies the **complete corrected break list** for the session (supporting editing break start/end, adding missed breaks, or removing invalid breaks).
2. **Eligibility**:
   - Allowed while `CHECKED_IN` or after checkout (`CHECKED_OUT`, `PRESENT`, `HALF_DAY`), provided `checkInTime !== null`.
   - Blocked if `status === 'ON_BREAK'` (`400`, end active break or submit `MISSED_CHECK_OUT` first).
   - Subject to `submittedAt - attendance.checkInTime <= maxCorrectionAgeDays * 86400000`.
3. **Break Timestamp & Overlap Validation**:
   - Each break requires valid `startTime`, `endTime`, and `breakType` (`BREAK_TYPES`), with `endTime > startTime`.
   - **Session Bounds**: `startTime >= attendance.checkInTime`; if `attendance.checkOutTime !== null`, `endTime <= attendance.checkOutTime`; if `checkOutTime === null`, `endTime <= now`.
   - **No Overlapping Breaks**: Sorted by `startTime`, every adjacent pair must satisfy `b[i].endTime <= b[i+1].startTime` (`400` on overlap).
4. **Recalculation on Approval**:
   - Recomputes `durationMinutes` per break, `totalBreakMinutes`, `excessBreakMinutes`, `isBreakExceeded`.
   - If `attendance.checkOutTime !== null`, re-runs `computeCheckoutMetrics()` using `attendance.shiftPolicySnapshot` to update `grossMinutes`, `netWorkedMinutes`, `overtimeMinutes`, and `status`.

---

## 7. Authorization Matrix

| Action / Endpoint | `ARTISAN` | `CLUSTER_MANAGER` | `SUPER_ADMIN` | `FINANCE_MANAGER` | `QUALITY_INSPECTOR` |
|---|---|---|---|---|---|
| Submit Correction (`POST /corrections`) | **Own attendance only** | No (`403`) | No (`403`) | No (`403`) | No (`403`) |
| List My Corrections (`GET /corrections/my`) | **Own only** | No (`403`) | No (`403`) | No (`403`) | No (`403`) |
| List Cluster Corrections (`GET /corrections`) | No (`403`) | **Own cluster only** | **All clusters** | **Read-only (All)** | **Read-only (All)** |
| Get Correction Details (`GET /corrections/:id`) | **Own only** | **Own cluster only** | **All clusters** | **Read-only (All)** | **Read-only (All)** |
| View Attendance Correction History (`GET /:attendanceId/corrections`) | **Own only** | **Own cluster only** | **All clusters** | **Read-only (All)** | **Read-only (All)** |
| Cancel Pending Correction (`PATCH /corrections/:id/cancel`) | **Own `PENDING` only** | No (`403`) | No (`403`) | No (`403`) | No (`403`) |
| Approve / Reject (`PATCH /corrections/:id/approve`, `/reject`) | No (`403`) | **Own cluster (non-self)** | **All clusters (non-self)** | No (`403`) | No (`403`) |
| Reconcile Incomplete Corrections (`POST /corrections/:id/reconcile`) | No (`403`) | **Own cluster** | **All clusters** | No (`403`) | No (`403`) |
| Resolve `SYNC_CONFLICT` (`POST /corrections/:id/resolve-conflict`) | No (`403`) | **Own cluster (non-self)** | **All clusters (non-self)** | No (`403`) | No (`403`) |

- **Strict Self-Approval Prevention**: `approveCorrection` and `rejectCorrection` reject (`403`) whenever `correction.submittedBy.toString() === req.user._id.toString()` OR `correction.user.toString() === req.user._id.toString()`, even if a manager/admin has a linked artisan account.

---

## 8. API Specification (`/api/attendance/corrections`)

Mounted in [attendance.routes.js](file:///d:/kaira/backend/src/routes/attendance.routes.js) **before** `GET /api/attendance/:id` so static segments (`/corrections/my`, `/corrections`) are matched before `:id`.

1. `POST /api/attendance/corrections` (`ARTISAN`) → `201` `{ data: { correction } }`
2. `GET /api/attendance/corrections/my` (`ARTISAN`) → `200` `{ data: { corrections, pagination } }`
3. `GET /api/attendance/corrections` (`SUPER_ADMIN`, `CLUSTER_MANAGER`, `FINANCE_MANAGER`, `QUALITY_INSPECTOR`) → `200` `{ data: { corrections, pagination } }`
4. `GET /api/attendance/corrections/:id` (`SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` own, `FINANCE_MANAGER`, `QUALITY_INSPECTOR`) → `200` `{ data: { correction } }`
5. `GET /api/attendance/:attendanceId/corrections` (`SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` own, `FINANCE_MANAGER`, `QUALITY_INSPECTOR`) → `200` `{ data: { corrections } }`
6. `PATCH /api/attendance/corrections/:id/approve` (`SUPER_ADMIN`, `CLUSTER_MANAGER`) → `200` `{ data: { correction, attendance } }`
7. `PATCH /api/attendance/corrections/:id/reject` (`SUPER_ADMIN`, `CLUSTER_MANAGER`) → `200` `{ data: { correction, attendance } }`
8. `PATCH /api/attendance/corrections/:id/cancel` (`ARTISAN`) → `200` `{ data: { correction, attendance } }`
9. `POST /api/attendance/corrections/:id/reconcile` (`SUPER_ADMIN`, `CLUSTER_MANAGER`) → `200` `{ data: { correction, attendance, reconciled } }`
10. `POST /api/attendance/corrections/:id/resolve-conflict` (`SUPER_ADMIN`, `CLUSTER_MANAGER`) → `200` `{ data: { correction } }`

---

## 9. Immutability and Audit Design

1. **`shiftPolicySnapshot` Immutability Preserved**: Phase 2 `findOneAndUpdate` on `ArtisanAttendance` never includes `shiftPolicySnapshot` in `$set`/`$unset`, keeping Phase 1.1's Mongoose hooks (`immutable: true`, `pre('save')`, `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])`) 100% intact.
2. **Submission Snapshot Immutability**: `previousSnapshot` (including `attendanceVersionAtSubmission`) and `requestedChanges` are captured **once** at submission, marked `immutable: true`, and **never** refreshed at approval. If `attendance.__v` diverges from `attendanceVersionAfterCorrectionRequest`, approval fails with `409 Conflict` and the artisan must cancel/reject and submit a new correction request.
3. **Finalized Correction Immutability**: Mongoose `pre(['findOneAndUpdate', 'updateOne', 'updateMany', 'deleteOne'])` on `AttendanceCorrectionRequest` blocks mutations on `REJECTED`/`CANCELLED` records and blocks any modification to `APPROVED` records other than setting `appliedAt` when `appliedAt === null` (or internal pre-apply rollback).

---

## 10. Concurrency, Two-Document Consistency & Standalone Crash Recovery

### 10.1 Two-Document Consistency, Version Progression & Write-Outcome Handling
- **Precise Definition of `SYNCED` (Historical Application Proof vs. Exact Co-State)**:
  - `syncState === 'SYNCED'` means **historical application proof**: the correction's `activeOperation` was durably applied to `ArtisanAttendance` at `expectedAfterVersion` (proven either by Step 2's atomic `findOneAndUpdate` returning `updatedAttendance`, or by `reconcileIncompleteCorrections()` observing `attendance.lastCorrectionOperationId === op.operationId && attendance.__v >= op.expectedAfterVersion`), and `AttendanceCorrectionRequest` has recorded its resulting state (`attendanceVersionAfterCorrectionRequest = op.expectedAfterVersion` for `SUBMIT`; `appliedAt = now` for `APPROVE`).
  - **Distinction & Consequences**: `SYNCED` does **not** claim that `ArtisanAttendance` remained frozen forever after Step 2 (Exact Co-State). On standalone MongoDB, another legitimate `ArtisanAttendance` mutation may occur after Step 2. Because `SUBMIT` records `attendanceVersionAfterCorrectionRequest = V0 + 1` (not the later `__v`), any subsequent `APPROVE`/`REJECT`/`CANCEL` still detects the intervening `__v` change and fails safely with `409 Conflict` rather than overwriting newer attendance data.
- Every flow modifying both `AttendanceCorrectionRequest` and `ArtisanAttendance` uses `runWithTransactionFallback(work, standaloneFallback)` with explicit `__v` optimistic locking and durable `activeOperation` (`operationId`, `action`, `expectedBeforeVersion`, `expectedAfterVersion`) persisted **before** the `ArtisanAttendance` write:

| Operation | `expectedBeforeVersion` | `expectedAfterVersion` | Expected Resulting Attendance Fields |
|---|---|---|---|
| `SUBMIT` | `V0` (`attendanceVersionAtSubmission`) | `V0 + 1` | `approvalStatus: 'CORRECTION_REQUESTED'`, `lastCorrectionOperationId: operationId` |
| `APPROVE` | `V0 + 1` (`attendanceVersionAfterCorrectionRequest`) | `V0 + 2` | `approvalStatus: 'APPROVED'`, recalculated checkout/break fields, `lastCorrectionOperationId: operationId` |
| `REJECT` | `V0 + 1` (`attendanceVersionAfterCorrectionRequest`) | `V0 + 2` | `approvalStatus: previousSnapshot.approvalStatus`, `lastCorrectionOperationId: operationId` |
| `CANCEL` | `V0 + 1` (`attendanceVersionAfterCorrectionRequest`) | `V0 + 2` | `approvalStatus: previousSnapshot.approvalStatus`, `lastCorrectionOperationId: operationId` |

- **Replica Set vs. Standalone MongoDB**:
  - **Replica Set**: `work(session)` executes both writes inside a native ACID transaction (`syncState: 'SYNCED'`, `activeOperation: null`) — guaranteeing Exact Co-State atomically.
  - **Standalone MongoDB**: Sequential writes do **not** provide cross-document atomicity. `standaloneFallback` persists `syncState` + `activeOperation` (**Step 1**), executes `ArtisanAttendance.findOneAndUpdate({ _id, __v: expectedBeforeVersion }, { $set: { ..., lastCorrectionOperationId: opId }, $inc: { __v: 1 } })` (**Step 2**), and finalizes `AttendanceCorrectionRequest` (**Step 3**). Both live Step 3 and `reconcileIncompleteCorrections()` (§10.2) apply the **same Historical Application Proof semantics**:
    1. **Confirmed Success** (`updatedAttendance !== null` in Step 2): Step 2's atomic return value proves `activeOperation` was applied to `ArtisanAttendance` at `expectedAfterVersion`. Step 3 finalizes `syncState: 'SYNCED'`, `activeOperation: null` (+ `attendanceVersionAfterCorrectionRequest = op.expectedAfterVersion` for `SUBMIT`; `+ appliedAt = now` for `APPROVE`). Even if an unrelated attendance mutation occurs *after* Step 2 and *before* Step 3 writes `SYNCED`, **both** live Step 3 and crash recovery (`lastCorrectionOperationId === op.operationId && attendance.__v >= op.expectedAfterVersion`) produce **`SYNCED`** (identical semantics; no false `appliedAt` because Step 2 did apply `APPROVE`).
    2. **Confirmed Failure** (`updatedAttendance === null` due to `__v` mismatch, or deterministic pre-write validation/`AppError` 4xx):
       - For **`SUBMIT`**: The unapplied `SYNC_PENDING_SUBMIT` correction is **deleted** (or marked `status: 'CANCELLED', syncState: 'SYNC_ABORTED'`), **never** left as `PENDING + SYNCED`.
       - For **`APPROVE` / `REJECT` / `CANCEL`**: The attempted review/cancel was never applied, so `AttendanceCorrectionRequest` reverts to `status: 'PENDING'`, `activeOperation: null`, `appliedAt: null` (clearing review/cancel fields), while `syncState: 'SYNCED'` reflects **only** that the prior `SUBMIT` operation was historically applied (`attendanceVersionAfterCorrectionRequest` remains intact), and throws `409` / `400`.
    3. **Unknown Outcome** (network/socket timeout, `MongoNetworkError`, connection reset, or crash where MongoDB confirmation is lost): **NEVER blindly roll back `AttendanceCorrectionRequest`!** Keep `syncState: 'SYNC_PENDING_*'` and `activeOperation` intact so `reconcileIncompleteCorrections()` inspects `lastCorrectionOperationId` + `__v` to determine whether Step 2 succeeded, preventing double-application and preserving audit history.

### 10.2 Standalone MongoDB Crash Recovery (`reconcileIncompleteCorrections`)
After a server restart (startup sweep) or explicit `POST /api/attendance/corrections/:id/reconcile` call, `reconcileIncompleteCorrections()` queries **all five** incomplete sync states:
`syncState: { $in: ['SYNC_PENDING_SUBMIT', 'SYNC_PENDING_APPROVE', 'SYNC_PENDING_REJECT', 'SYNC_PENDING_CANCEL', 'SYNC_PENDING_RESOLVE'] }`.
(Also clears any orphaned `ArtisanAttendance.resolutionLock` whose `correctionId` is already `'SYNCED'`, `'SYNC_ABORTED'`, or `'MANUAL_INTERVENTION_REQUIRED'` or whose `leaseExpiresAt < now`.)

#### 10.2.1 Shared Historical-Proof Verification for `SUBMIT`, `APPROVE`, `REJECT`, `CANCEL`
`reconcileIncompleteCorrections()` applies the same Historical Application Proof semantics as live §10.1 against `op = correction.activeOperation`:

```text
For all 4 operations (op = correction.activeOperation):

1. Proven Historically Applied:
   attendance.artisan === correction.artisan && attendance.cluster === correction.cluster
   AND attendance.lastCorrectionOperationId === op.operationId
   AND attendance.__v >= op.expectedAfterVersion
     ──▶ Finalize: syncState='SYNCED', activeOperation=null
         (+ attendanceVersionAfterCorrectionRequest=op.expectedAfterVersion for SUBMIT; appliedAt=now for APPROVE)

2. Not Applied Yet (Pre-Operation State Validation + Atomic Conditional Retry):
   Before retrying, recovery MUST validate ALL of:
   - Correction `syncState` matches `SYNC_PENDING_<ACTION>` and `correction.status` matches (`SUBMIT→PENDING`, `APPROVE→APPROVED`, `REJECT→REJECTED`, `CANCEL→CANCELLED`).
   - Ownership matches: `attendance.artisan === correction.artisan` AND `attendance.cluster === correction.cluster`.
   - `attendance.lastCorrectionOperationId !== op.operationId` AND `attendance.__v === op.expectedBeforeVersion`.
   - Operation-specific pre-operation field guards pass (table below).
   ├─ Any precondition fails ──▶ Set syncState='SYNC_CONFLICT', conflictDetectedAt=now, conflictReason='PRECONDITION_MISMATCH'
   ├─ SYNC_PENDING_SUBMIT (all preconditions pass) ──▶ Cancel incomplete submission: status='CANCELLED', syncState='SYNC_ABORTED', activeOperation=null (never SYNCED)
   └─ SYNC_PENDING_APPROVE | REJECT | CANCEL
        ──▶ Execute atomic conditional ArtisanAttendance.findOneAndUpdate(preconditionFilter, update)
            ├─ Matched & updated ──▶ syncState='SYNCED', activeOperation=null (+ appliedAt=now for APPROVE)
            └─ Null (precondition/version race) ──▶ Set syncState='SYNC_CONFLICT', conflictDetectedAt=now, conflictReason='PRECONDITION_MISMATCH'

3. Diverged / Unproven Operation:
   (attendance.lastCorrectionOperationId !== op.operationId && attendance.__v !== op.expectedBeforeVersion)
   OR (attendance.lastCorrectionOperationId === op.operationId && attendance.__v < op.expectedAfterVersion)
   OR ownership mismatch
     ──▶ Set syncState='SYNC_CONFLICT', conflictDetectedAt=now, conflictReason='DIVERGED_BEFORE_OPERATION_WRITE'
```

**Pre-Operation Field Guard & Atomic Filter Matrix (Case 3)**:

| Action | Correction Status Guard | Ownership & Version Guard | Attendance Field Precondition Guard |
|---|---|---|---|
| `SUBMIT` | `status === 'PENDING'` | `artisan`, `cluster`, `__v === expectedBeforeVersion` | `approvalStatus === previousSnapshot.approvalStatus` (`!== 'CORRECTION_REQUESTED'`), `checkInTime !== null` |
| `APPROVE` | `status === 'APPROVED'` | `artisan`, `cluster`, `__v === expectedBeforeVersion` | `approvalStatus === 'CORRECTION_REQUESTED'`; if `MISSED_CHECK_OUT`: `checkOutTime === null && status in ['CHECKED_IN', 'ON_BREAK']`; if `BREAK_ADJUSTMENT`: `checkInTime !== null && status !== 'ON_BREAK'` |
| `REJECT` | `status === 'REJECTED'` | `artisan`, `cluster`, `__v === expectedBeforeVersion` | `approvalStatus === 'CORRECTION_REQUESTED'` |
| `CANCEL` | `status === 'CANCELLED'` | `artisan`, `cluster`, `__v === expectedBeforeVersion` | `approvalStatus === 'CORRECTION_REQUESTED'` |

#### 10.2.2 Distinct Recovery for `SYNC_PENDING_RESOLVE`
`SYNC_PENDING_RESOLVE` is recovered independently of `SUBMIT`/`APPROVE`/`REJECT`/`CANCEL` using `correction.pendingResolution` (including `fencingToken`). **On standalone MongoDB, recovery of `SYNC_PENDING_RESOLVE` NEVER writes `SYNCED`**, eliminating any possibility of a false `SYNCED` state:
1. **Crash after Resolution Claim (before lock or after lease expiry)**:
   - Re-read `ArtisanAttendance`. If `attendance.__v !== pendingResolution.expectedAttendanceVersion` OR `attendance.resolutionLock?.fencingToken > pendingResolution.fencingToken`, release only if we own the current `fencingToken`, and revert `syncState = 'SYNC_CONFLICT'`, `pendingResolution = null` (stale owner rejected).
2. **Crash after Lock Acquisition / Renewal / Version Verification / Proof Validation**:
   - If `attendance.resolutionLock?.operationId === pendingResolution.resolutionOperationId && attendance.resolutionLock?.fencingToken === pendingResolution.fencingToken` (and `leaseExpiresAt >= now`), re-run `CONFIRM_EXTERNAL_SYNC` or `CANCEL_CORRECTION` evidence validation (idempotent).
   - If valid on standalone MongoDB, write `conflictResolution` (preserving `originalOperation` + observed evidence), clear `activeOperation = null` and `pendingResolution = null`, set `syncState = 'MANUAL_INTERVENTION_REQUIRED'` (never `SYNCED`, never `appliedAt`), and release `resolutionLock` matching `fencingToken`.
   - If invalid, expired, or `fencingToken` mismatched, release only if owned and revert `syncState = 'SYNC_CONFLICT'`, `pendingResolution = null`.
3. **Crash after Finalization (before lock release)**:
   - Correction is already `MANUAL_INTERVENTION_REQUIRED` (or `SYNCED` on replica set), excluded from future `SYNC_PENDING_*` queries; orphaned `resolutionLock` is cleared on startup or expires at `leaseExpiresAt`.

### 10.3 `SYNC_CONFLICT` Administrative Resolution Lifecycle & Centralized Mutation Guard
- **Inspection & Resolution Authority**: `SUPER_ADMIN` (all clusters) and `CLUSTER_MANAGER` (own cluster only, strictly non-self) via `POST /api/attendance/corrections/:id/resolve-conflict`.
- **Non-Overwrite Guarantee**: Conflict resolution **never** automatically overwrites `ArtisanAttendance` business fields.

#### 10.3.1 Centralized Guarded Attendance Mutation Service (`attendanceMutation.service.js`)
- **Single Authorized Writer**: All Phase 1 (`checkInArtisan`, `checkOutArtisan`, `startArtisanBreak`, `endArtisanBreak` — wired in Phase 2.1 without altering Phase 1 files now) and Phase 2 (`submit`, `approve`, `reject`, `cancel`, `reconcile`, `resolve-conflict` lock management) mutations **must** go through `attendanceMutation.service.js`.
- **Prohibited Bypass Paths**: Direct `ArtisanAttendance.updateOne`, `updateMany`, `findOneAndUpdate`, `bulkWrite`, and native `ArtisanAttendance.collection.*` operations are **strictly prohibited** outside `attendanceMutation.service.js`.
  - Mongoose `pre(['findOneAndUpdate', 'updateOne', 'updateMany'])` hooks (including pipeline updates) reject any write while an unexpired `resolutionLock` is held unless invoked by lock-management functions.
  - Because MongoDB native `bulkWrite` and `collection.*` bypass Mongoose middleware, they are prohibited by module-boundary rule and automated static/grep checks in CI/tests.

#### 10.3.2 Replica Set vs. Standalone Conflict Resolution Protocol
Automatic cross-document conflict resolution (`syncState = 'SYNCED'`) **requires MongoDB Replica-Set transactions**:

| Aspect | MongoDB Replica Set (`ClientSession`) | Standalone MongoDB (`standaloneFallback`) |
|---|---|---|
| **Atomicity** | Native ACID transaction spanning `ArtisanAttendance` and `AttendanceCorrectionRequest`. | **No cross-document atomicity.** Pre-check / post-check cannot prevent a pause/lease-expiry race before finalization. |
| **Automatic `SYNCED`?** | **Yes** (when `CONFIRM_EXTERNAL_SYNC` is proven or `CANCEL_CORRECTION` is logically consistent, inside the same transaction). | **NEVER.** Standalone resolution never writes `SYNCED` and never sets `appliedAt`. |
| **Resolution Outcome** | `SYNCED` (or `MANUAL_INTERVENTION_REQUIRED` if inconsistent), rolled back to `SYNC_CONFLICT` on tx abort. | **`MANUAL_INTERVENTION_REQUIRED`** with captured `conflictResolution` evidence (or reverted to `SYNC_CONFLICT` on `409` failure). |
| **Stale Owner Guard** | Transaction write-conflict aborts competing writer. | `fencingToken` + `{ syncState: 'SYNC_PENDING_RESOLVE', 'pendingResolution.fencingToken': fencingToken }` prevents stale owner from overwriting a newer resolution attempt (`409`). |

- **Replica Set (`runWithTransactionFallback` session)**: Executes inside a native ACID `ClientSession`: reads `ArtisanAttendance` (`{ session }`), verifies `attendance.__v === expectedAttendanceVersion` (`409` on mismatch), validates proof/consistency, and atomically updates `AttendanceCorrectionRequest` (`{ _id, syncState: 'SYNC_CONFLICT' }`, `{ session }`) to `'SYNCED'` (or `'MANUAL_INTERVENTION_REQUIRED'`). A failed transaction aborts cleanly and leaves `'SYNC_CONFLICT'` recoverable.
- **Standalone MongoDB (`standaloneFallback` + Monotonic `fencingToken`)**:
  1. **Step 1 (Claim Correction)**: Atomically claim `{ _id: id, syncState: 'SYNC_CONFLICT' }` → `$set: { syncState: 'SYNC_PENDING_RESOLVE', pendingResolution: { resolutionOperationId: opId, fencingToken: null, ... } }`. Concurrent resolutions yield `[200, 409]`.
  2. **Step 2 (Acquire Lock & Monotonic Fencing Token)**: `attendanceMutation.acquireResolutionLock()` atomically increments `resolutionLockEpoch` and sets `resolutionLock` (`fencingToken: newEpoch`, `leaseExpiresAt: now + 30000`) matching `{ _id, __v: expectedAttendanceVersion, $or: [{ resolutionLock: null }, { 'resolutionLock.leaseExpiresAt': { $lt: now } }] }`. Persist `pendingResolution.fencingToken = newEpoch`. On `null`, roll back `SYNC_PENDING_RESOLVE → SYNC_CONFLICT` (`409`).
  3. **Step 3 (Lock Renewal During Long Validation)**: `attendanceMutation.renewResolutionLock()` refreshes `leaseExpiresAt` matching `operationId`, `fencingToken`, and `leaseExpiresAt >= now` (`409` if expired/taken over).
  4. **Step 4 (Record Evidence & Route to `MANUAL_INTERVENTION_REQUIRED`)**: Validate proof/consistency. If validation fails (`409`), release lock and revert to `SYNC_CONFLICT`. If validation passes, finalize `AttendanceCorrectionRequest` matching `{ _id, syncState: 'SYNC_PENDING_RESOLVE', 'pendingResolution.resolutionOperationId': opId, 'pendingResolution.fencingToken': fencingToken }` to **`syncState: 'MANUAL_INTERVENTION_REQUIRED'`** (preserving `originalOperation` + captured evidence in `conflictResolution`, **never** writing `SYNCED` or `appliedAt`).
  5. **Step 5 (Release Lock)**: `attendanceMutation.releaseResolutionLock()` clears `resolutionLock: null` matching `operationId` and `fencingToken`.

#### 10.3.3 `CONFIRM_EXTERNAL_SYNC` (Strict Proof & Standalone Boundary)
- **Allowed Scope**: `originalOperation.action` in `['SUBMIT', 'APPROVE', 'REJECT', 'CANCEL']` with matching `correction.status`.
- **Mandatory Proof**:
  1. `attendance.lastCorrectionOperationId === originalOperation.operationId` (if mismatched → `409`, retain `SYNC_CONFLICT`, **never** set `appliedAt` or `SYNCED`).
  2. Resulting attendance fields match the operation (`SUBMIT`: `approvalStatus === 'CORRECTION_REQUESTED'`; `APPROVE`: `approvalStatus === 'APPROVED'` and `checkOutTime`/`breaks` match `requestedChanges`; `REJECT`/`CANCEL`: `approvalStatus === previousSnapshot.approvalStatus`).
  3. **Version Check**: Exact `attendance.__v === originalOperation.expectedAfterVersion` (or `__v > expectedAfterVersion` with `confirmInterveningUpdates === true` and matching resulting fields; otherwise `409`).
- **Topology Outcome**:
  - **Replica Set**: Transitions to `SYNCED` (+ `appliedAt = now` **only** when `status === 'APPROVED'`).
  - **Standalone MongoDB**: Records verified evidence in `conflictResolution` and transitions to **`MANUAL_INTERVENTION_REQUIRED`** (never `SYNCED`, never `appliedAt`).

#### 10.3.4 `CANCEL_CORRECTION` (Operation-Specific Logical Consistency)
Never modifies `ArtisanAttendance`, and **never** sets `SYNCED` if `ArtisanAttendance` remains logically inconsistent (or on standalone MongoDB):
- **Original `SUBMIT`** (`PENDING`): Consistent only if `attendance.approvalStatus !== 'CORRECTION_REQUESTED'`; if still `'CORRECTION_REQUESTED'` → `MANUAL_INTERVENTION_REQUIRED`.
- **Original `APPROVE`** (`APPROVED`): Consistent only if `attendance.lastCorrectionOperationId !== originalOperation.operationId && attendance.approvalStatus in ['PENDING', 'APPROVED']`; if applied or locked → `MANUAL_INTERVENTION_REQUIRED`.
- **Original `REJECT` / `CANCEL`** (`REJECTED` / `CANCELLED`): Consistent only if `attendance.approvalStatus === previousSnapshot.approvalStatus`; if still `'CORRECTION_REQUESTED'` → `MANUAL_INTERVENTION_REQUIRED`.
- **Topology Outcome**: On **Replica Set**, consistent cases set `status = 'CANCELLED', syncState = 'SYNCED'`; on **Standalone MongoDB**, all resolved conflict cases transition to `MANUAL_INTERVENTION_REQUIRED` with `conflictResolution` preserved (never `SYNCED`).

#### 10.3.5 Startup Exclusion & Immutable Audit
- `reconcileIncompleteCorrections()` queries only `SYNC_PENDING_*` states, so `SYNCED`, `SYNC_ABORTED`, and `MANUAL_INTERVENTION_REQUIRED` are all excluded from automatic startup retries.
- `conflictResolution` is `immutable: true` once set, preserving `originalOperation`, `conflictDetectedAt`, `conflictReason`, `resolvedBy`, `resolvedAt`, `resolutionAction`, `resolutionNotes`, `observedAttendanceVersion`, and `resultingSyncState`.

### 10.4 Normal Operations vs. Administrative Conflict Resolution Consistency

| Dimension | Normal Operations (`SUBMIT`, `APPROVE`, `REJECT`, `CANCEL` — §10.1) | Administrative Conflict Resolution (`resolve-conflict` — §10.3) |
|---|---|---|
| **Replica Set (`ClientSession`)** | Atomic two-document ACID transaction → `SYNCED` (or abort to prior state). | Atomic two-document ACID transaction → `SYNCED` (or `MANUAL_INTERVENTION_REQUIRED` if inconsistent; abort to `SYNC_CONFLICT`). |
| **Standalone: `ArtisanAttendance` Write** | Mutates `ArtisanAttendance` in Step 2 with `__v` guard + `lastCorrectionOperationId`. | **Never mutates `ArtisanAttendance` business fields** (acquires/releases `resolutionLock` only). |
| **Standalone: Final `syncState`** | Step 3 writes `SYNCED` after confirmed Step 2 (with documented Step 2→3 concurrent-mutation limitation; crash recovery routes `__v > expectedAfterVersion` to `SYNC_CONFLICT`). | **Never writes `SYNCED` or `appliedAt`**. Routes verified resolution to `MANUAL_INTERVENTION_REQUIRED` (or reverts to `SYNC_CONFLICT` on `409`). |
| **Stale Process Protection** | `__v` match in Step 2; `activeOperation.operationId` match in Step 3. | Monotonic `fencingToken` + `{ syncState: 'SYNC_PENDING_RESOLVE', 'pendingResolution.fencingToken': fencingToken }`. |

---

## 11. Error Handling

Uses `AppError` and centralized `errorHandler`:
- `400`: Invalid IDs/body, missing `reason` or rejection `reviewerComments`, future `checkOutTime`, `checkOutTime <= checkInTime`, `requestedCheckOutTime - checkInTime > maxCorrectionSessionHours`, `submittedAt - checkInTime > maxCorrectionAgeDays`, overlapping/out-of-bounds breaks, ineligible session status.
- `401`: Missing/invalid/expired JWT.
- `403`: Unauthorized role, non-owner artisan, cross-cluster `CLUSTER_MANAGER`, self-approval attempt.
- `404`: Attendance or correction request not found.
- `409`: Duplicate `PENDING` correction (`E11000`), already reviewed/cancelled, stale `attendanceVersion` (`__v` mismatch), concurrent review/cancel race.

---

## 12. Automated Test Plan (`tests/attendancePhase2.test.js`)

Isolated database (`kaira_m8_phase2_test`), real Express HTTP server + MongoDB:
1. **Time-Limit Boundary Tests**:
   - `now - checkInTime = 72h` with `requestedCheckOutTime - checkInTime = 8h` → **succeeds** (`201` / `200`).
   - `requestedCheckOutTime - checkInTime = 24h` (allowed) vs `24h + 1m` (rejected `400`).
   - `submittedAt - checkInTime = 30d` (allowed) vs `30d + 1h` (rejected `400`).
2. **Missed Check-Out & Break Adjustment**:
   - Overnight missed checkout (`22:00–06:00`), future timestamp (`400`), `checkOutTime <= checkInTime` (`400`), post-approval duplicate `MISSED_CHECK_OUT` (`400`).
   - Break edit/add/remove recalculates `totalBreakMinutes`, `excessBreakMinutes`, `netWorkedMinutes`, `status`; overlapping/out-of-bounds breaks rejected (`400`).
3. **Snapshot Immutability & Stale Rejection**:
   - Full `previousSnapshot` captured once at submission; modifying `ArtisanAttendance` while correction is `PENDING` causes approval to fail with `409 Conflict` without overwriting `previousSnapshot`; `shiftPolicySnapshot` remains unchanged.
4. **Authorization & Self-Approval**:
   - Artisan isolation (`403`), cross-cluster `CLUSTER_MANAGER` (`403`), read-only `FINANCE_MANAGER`/`QUALITY_INSPECTOR` (`403`), manager with linked artisan blocked from self-approving (`403`).
5. **Concurrency, Version Progression, Unknown Outcomes & Crash Recovery (Every Document-Write Boundary)**:
   - Submission (`__v`: `0 → 1`) followed by Approval (`__v`: `1 → 2`) and Rejection/Cancellation (`__v`: `1 → 2`) using `attendanceVersionAfterCorrectionRequest`.
   - Unrelated attendance update after submission causes `409 Conflict` on Approval/Rejection/Cancellation without overwriting data.
   - Simultaneous `approve`+`approve` (`[200, 409]`), `approve`+`reject` (`[200, 409]`), `cancel`+`approve` (`[200, 409]`), concurrent submissions (`[201, 409]`).
   - Recovery matrix tests for all 4 operations (`SUBMIT`, `APPROVE`, `REJECT`, `CANCEL`):
     - Matching `lastCorrectionOperationId === op.operationId` AND `attendance.__v >= expectedAfterVersion` with valid `artisan`/`cluster` ownership and historical-operation proof → finalizes `SYNCED` (setting `appliedAt` only when `APPROVE` is proven applied; preserving the distinction between historical application proof and exact current co-state).
     - `operationId` mismatch with `attendance.__v !== expectedBeforeVersion` (or ownership mismatch) → transitions to `SYNC_CONFLICT` (never sets `appliedAt` or `SYNCED`).
     - `operationId` mismatch with `attendance.__v === expectedBeforeVersion` → performs pre-operation field/status/ownership validation and either cancels (`SUBMIT` → `status: 'CANCELLED'`, `syncState: 'SYNC_ABORTED'`, never `SYNCED`) or atomically retries (`APPROVE`/`REJECT`/`CANCEL` → `SYNCED`), or routes to `SYNC_CONFLICT` if preconditions fail.
     - Simulated **unknown database write outcome** (write succeeded on DB, app lost response) → not blindly rolled back; reconciled cleanly without double-application.
     - Simulated **confirmed failure** before modifying attendance → `SUBMIT` deletes/marks `SYNC_ABORTED` (never `PENDING + SYNCED`); `APPROVE`/`REJECT`/`CANCEL` reverts to `PENDING` with `appliedAt: null` (`SYNCED` reflects only prior `SUBMIT`).
     - Live vs. Crash Consistency Tests (Normal Operations — `APPROVE` and `REJECT`/`CANCEL`):
       - Attendance mutation occurring after Step 2 (or between Step 3 read and Step 3 write) and server crash at the exact same boundary → **both** live finalization and startup `reconcileIncompleteCorrections()` follow Historical Application Proof semantics (`SYNCED` when `lastCorrectionOperationId === op.operationId && __v >= expectedAfterVersion`; `SYNC_CONFLICT` when `lastCorrectionOperationId !== op.operationId && __v !== expectedBeforeVersion`).
       - `operationId` mismatch never sets `appliedAt` or `SYNCED` when `__v !== expectedBeforeVersion` (`SYNC_CONFLICT`); repeated recovery is idempotent.
     - Recovery when `__v` matches `expectedBeforeVersion` BUT pre-operation fields (`approvalStatus`, `checkOutTime`, `status`) or `artisan`/`cluster` ownership do not match across all 4 operations → transitions to `SYNC_CONFLICT` (never retries on `__v` alone).
     - Repeated `reconcileIncompleteCorrections()` calls after every scenario are idempotent.
   - `SYNC_CONFLICT` resolution lifecycle tests:
     - Attendance version changes between conflict inspection and resolution → `409` (reverted to `SYNC_CONFLICT`, not silently accepted).
     - Concurrent attendance modification during standalone conflict resolution → `409` without corrupting state.
     - Simulated server crash during `SYNC_PENDING_RESOLVE` at each boundary (after claim, after lock/version verification, after proof validation, after finalization) → startup `reconcileIncompleteCorrections()` discovers `SYNC_PENDING_RESOLVE`, recovers idempotently or reverts to `SYNC_CONFLICT`, and repeated recovery is a no-op.
     - Resolution lock (`resolutionLock`), fencing-token & mutation-guard tests:
       - Attendance update attempted while `resolutionLock` is held → rejected (`409`).
       - Lock expires after initial verification before finalization; second operation takes over expired lock with incremented `fencingToken`; original stale owner's finalization is rejected (`409`, no false `SYNCED`).
       - Lock renewal succeeds while held and fails (`409`) after expiry/takeover; crash during lock renewal recovers cleanly.
       - Simulated crash immediately after correction finalization (`MANUAL_INTERVENTION_REQUIRED`) before lock release; simulated lock expiry and takeover before old process resumes → standalone resolution **never** produces false `SYNCED`, stale owner rejected (`409`), `MANUAL_INTERVENTION_REQUIRED` preserves original `conflictResolution` audit.
       - Replica-set transaction rollback test (when supported) leaves both documents in `SYNC_CONFLICT` / consistent state; repeated startup recovery is idempotent.
       - Concurrent attendance mutation and conflict resolution → one succeeds, other gets `409`.
       - Direct/bypass Mongoose update attempts while locked → rejected (`409`); static guard verifies no `bulkWrite` / `collection.*` bypasses outside `attendanceMutation.service.js`.
       - All Phase 1 and Phase 2 mutation paths respect `attendanceMutation.service.js` lock guard.
     - `CONFIRM_EXTERNAL_SYNC` (Topology-Specific):
       - **`[Replica Set]`** + successful transaction + matching `operationId` + exact `expectedAfterVersion` + matching fields → `SYNCED` (+ `appliedAt` for `APPROVE`).
       - **`[Standalone]`** + valid proof (`operationId` + version + fields) → **`MANUAL_INTERVENTION_REQUIRED`** (never `SYNCED`, never `appliedAt`).
       - **`[Standalone]`** + mismatched `operationId` / wrong fields / unconfirmed intervening updates → `409`, retains `SYNC_CONFLICT` (never sets `appliedAt` or `SYNCED`).
     - `CANCEL_CORRECTION` (Topology-Specific, tested across `SUBMIT`, `APPROVE`, `REJECT`, `CANCEL`):
       - **`[Replica Set]`** + successful transaction + logically consistent state → `SYNCED` (inconsistent → `MANUAL_INTERVENTION_REQUIRED`).
       - **`[Standalone]`** + consistent or inconsistent state → **`MANUAL_INTERVENTION_REQUIRED`** (never `SYNCED`, preserves `originalOperation` + `conflictResolution` audit).
     - Repeated (`409`) and concurrent (`[200, 409]`) resolution requests; startup `reconcileIncompleteCorrections()` skips `SYNCED` and `MANUAL_INTERVENTION_REQUIRED`.
6. **Regression**: Run full `npm test` after every sub-phase; verify Milestone 7 collections untouched.

---

## 13. Implementation Phases

- **Phase 2.1 – Correction Model, Validation & Submission**: `AttendanceCorrectionRequest` model/indexes, validation helpers, `POST /corrections`, `GET /corrections/my`, `GET /corrections`, `GET /corrections/:id`, `PATCH /corrections/:id/cancel` + tests + report.
- **Phase 2.2 – Missed Check-Out Approval Workflow**: `approve` & `reject` for `MISSED_CHECK_OUT`, `__v` optimistic locking, compensating rollback, self-approval & cluster guards + tests + report.
- **Phase 2.3 – Break Adjustment Workflow**: `BREAK_ADJUSTMENT` validation, overlap checks, approval recalculation + tests + report.
- **Phase 2.4 – Correction History, Crash Recovery & Full Integration**: `GET /:attendanceId/corrections`, `reconcileIncompleteCorrections` + `POST /corrections/:id/reconcile` + `POST /corrections/:id/resolve-conflict`, partial-failure recovery tests, concurrency tests, full `npm test` regression + final Phase 2 report.

---

## 14. Risks and Unresolved Business Decisions

1. **`maxCorrectionSessionHours` (default `24h`) & Genuine >24h Shifts**: Business sign-off needed on whether `24h` is the hard cap for `MISSED_CHECK_OUT` or whether `SUPER_ADMIN` should have an explicit override for rare continuous shifts >24h.
2. **`maxCorrectionAgeDays` (default `30 days`)**: Business sign-off needed on the exact submission window (e.g. 7, 15, or 30 days) aligned with payroll cutoffs.
3. **Production Deployment Topology**: Local MongoDB is standalone; production should run as a MongoDB replica set so `runWithTransactionFallback` uses native multi-document ACID transactions rather than compensating rollbacks + `appliedAt` reconciliation.

---

## 15. Architecture Version & Revision History

| Version | Date | Author | Notes |
|---|---|---|---|
| `1.0` | 2026-12-04 | KAIRA Architecture Team | Initial Phase 2 Attendance Corrections Architecture Specification. |
| `1.1` | 2026-12-04 | KAIRA Architecture Team | Separated `maxCorrectionSessionHours` (actual shift duration) from `maxCorrectionAgeDays` (submission age); locked `previousSnapshot` + `attendanceVersion` to submission time with `409` on stale approval; added idempotent standalone MongoDB crash recovery (`appliedAt === null` reconciliation); hardened two-document `__v` optimistic concurrency & compensating rollbacks across submit/reject/cancel/approve; verified `/corrections/my` route ordering before `/:id`. |
| `1.2` | 2026-12-04 | KAIRA Architecture Team | Added `CORRECTION_SYNC_STATES` (`syncState` + `{ syncState, updatedAt }` index) to extend idempotent standalone MongoDB crash recovery across all 4 two-document flows (submission, approval, rejection, cancellation); added `SYNC_CONFLICT` guard against unrelated concurrent attendance changes; expanded crash-boundary test scenarios. |
| `1.3` | 2026-12-04 | KAIRA Architecture Team | Fixed `__v` progression bug by separating immutable `attendanceVersionAtSubmission` from `attendanceVersionAfterCorrectionRequest` (`V0 → V0+1 → V0+2`); added durable `activeOperationId` / `lastCorrectionOperationId` correlation so recovery never infers success from `approvalStatus` alone; defined `SYNC_CONFLICT` administrative resolution (`POST /resolve-conflict`); standardized naming on `reconcileIncompleteCorrections`. |
| `1.4` | 2026-12-04 | KAIRA Architecture Team | Replaced `activeOperationId` with durable `activeOperation` (`operationId`, `action`, `expectedBeforeVersion`, `expectedAfterVersion`, `startedAt`) persisted before attendance writes; required `operationId` AND exact `expectedAfterVersion` + resulting field match (routing `operationId` match with `__v > expectedAfterVersion` to `SYNC_CONFLICT`); defined 3-outcome write handling (Confirmed Success / Confirmed Failure / Unknown Outcome) so unknown outcomes are never blindly rolled back. |
| `1.5` | 2026-12-04 | KAIRA Architecture Team | Defined full `SYNC_CONFLICT` resolution lifecycle (`CANCEL_CORRECTION` / `CONFIRM_EXTERNAL_SYNC`, atomic `{ syncState: 'SYNC_CONFLICT' }` claim, `originalOperation` preservation into immutable `conflictResolution`, startup exclusion); added explicit pre-operation field & ownership guards for all 4 operations in `reconcileIncompleteCorrections()`; expanded conflict & precondition test plan. |
| `1.6` | 2026-12-04 | KAIRA Architecture Team | Fixed cross-document conflict-resolution atomicity via replica-set transactions and standalone `SYNC_PENDING_RESOLVE` + `pendingResolution` crash recovery; required `CONFIRM_EXTERNAL_SYNC` to prove `lastCorrectionOperationId === operationId`, version, and resulting fields (no false `appliedAt`); defined per-operation `CANCEL_CORRECTION` consistency with `MANUAL_INTERVENTION_REQUIRED` state; expanded conflict-resolution test matrix. |
| `1.7` | 2026-12-04 | KAIRA Architecture Team | Added `SYNC_PENDING_RESOLVE` to Section 10.2 `reconcileIncompleteCorrections()` query with dedicated 4-boundary crash recovery; introduced lease-based `ArtisanAttendance.resolutionLock` fencing protocol (and Mongoose mutation guard) so standalone attendance updates cannot race between version verification and conflict finalization; expanded lock & recovery tests. |
| `1.8` | 2026-12-04 | KAIRA Architecture Team | Added monotonic `resolutionLockEpoch` / `fencingToken` protocol with lock renewal, expired-lock takeover, stale-owner rejection, and explicit standalone MongoDB cross-document limitation (routing post-write token/version divergence to `MANUAL_INTERVENTION_REQUIRED`); defined centralized `attendanceMutation.service.js` as sole `ArtisanAttendance` writer prohibiting `bulkWrite`/`collection.*` bypasses; expanded fencing & bypass test matrix. |
| `1.9` | 2026-12-04 | KAIRA Architecture Team | Eliminated false-`SYNCED` risk on standalone MongoDB: standalone conflict resolution (`CONFIRM_EXTERNAL_SYNC` / `CANCEL_CORRECTION` and `SYNC_PENDING_RESOLVE` recovery) now routes to `MANUAL_INTERVENTION_REQUIRED` (or reverts to `SYNC_CONFLICT` on `409`) and never writes `SYNCED` or `appliedAt`; automatic `SYNCED` resolution requires replica-set ACID transactions; added standalone vs. replica-set table and crash/takeover tests. |
| `1.10` | 2026-12-04 | KAIRA Architecture Team | Tagged Section 12.5 conflict-resolution tests explicitly by topology (`[Replica Set]` vs `[Standalone]`) to match v1.9 rules; explicitly analyzed normal-operation Step 2→Step 3 crash and concurrent-mutation behavior in Section 10.1; added Section 10.4 Normal Operations vs. Administrative Conflict Resolution consistency table. |
| `1.11` | 2026-12-04 | KAIRA Architecture Team | Unified live standalone Step 3 finalization and `reconcileIncompleteCorrections()` under one shared verification rule (`operationId`, `expectedAfterVersion`, `lastCorrectionOperationId`, resulting fields, and `artisan`/`cluster` ownership) so intervening updates between Step 2 and Step 3 consistently route to `SYNC_CONFLICT` (`409`); defined `SYNCED` precisely and documented the remaining Step 3 read-to-write standalone micro-window; added live-vs-crash consistency tests. |
| `1.12` | 2026-12-04 | KAIRA Architecture Team | Defined `SYNCED` unambiguously as **Historical Application Proof** (distinguishing it from Exact Co-State) and aligned live Step 3 and `reconcileIncompleteCorrections()` (`lastCorrectionOperationId === op.operationId && __v >= expectedAfterVersion`) so live execution and crash recovery across the Step 3 micro-window produce identical outcomes without false `appliedAt`; kept replica-set ACID transactions unchanged; updated Section 12.5 recovery test matrix to match Historical Application Proof semantics. |
| `1.13` | 2026-12-04 | KAIRA Architecture Team | Added `'SYNC_ABORTED'` to `CORRECTION_SYNC_STATES` for unapplied incomplete `SUBMIT` cancellations in recovery (`status: 'CANCELLED', syncState: 'SYNC_ABORTED'`, never `SYNCED`); clarified confirmed-failure rollback so `SUBMIT` never leaves `PENDING + SYNCED` while `APPROVE`/`REJECT`/`CANCEL` rollback preserves prior `SUBMIT` `SYNCED` with `appliedAt: null`; updated recovery matrix, startup exclusion, and tests. |
