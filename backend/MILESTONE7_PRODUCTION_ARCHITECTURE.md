# KAIRA – Milestone 7: Production Planning & Workflow Architecture

**Status:** Finalized Architecture Specification (Application code not implemented yet)  
**Target Codebase:** `D:\kaira\backend`  
**Stack:** Node.js (ES Modules), Express.js, MongoDB + Mongoose, JWT Authentication, RBAC

---

## 1. Finalized Business Decisions

1. **Decision 1 – Rejected Quantity & Rework**:
   - Rejected quantities **never** count as accepted production (`goodQuantity`).
   - `ProductionBatch` and `ProductionPlan.items[]` track `plannedQuantity`, `goodQuantity`, `rejectedQuantity`, `reworkedQuantity`, and `remainingQuantity` (`max(0, target - goodQuantity)`).
   - Rejections trigger a rework/replacement requirement (`REWORK` or `REPLACEMENT` batch linked via `parentBatch`), or an explicit `CLUSTER_MANAGER`-approved quantity revision with an immutable audit trail.
   - Reworked units are tracked on the rework batch and credited once when accepted, preventing duplicate counting.
2. **Decision 2 – Per-Batch Material Consumption**:
   - Materials are reserved at the `Order` / `ProductionPlan` level via `InventoryReservation`.
   - Each `ProductionBatch` receives an explicit `materialAllocations[]` slice from the order's remaining reserved quantities.
   - Consumption happens **per batch** when that batch reaches its consumption point (`READY → IN_PROGRESS` or explicit `/consume-materials`), deducting only that batch's allocated quantities via `InventoryMovement` (`ISSUE`, `referenceType: 'BATCH_CONSUMPTION'`).
   - Duplicate consumption for the same batch is blocked (`batch.materialConsumed === true`), and unused reservations are released when production is cancelled or completed.
3. **Decision 3 – Quality Inspection Gate (`QC_PENDING`)**:
   - Production completion and customer-order completion are **strictly separated**:
     `IN_PROGRESS → PRODUCTION_COMPLETED → QC_PENDING → (Milestone 10: QC_APPROVED) → Order COMPLETED`.
   - Completing production moves `ProductionBatch` / `ProductionPlan` to `QC_PENDING` while `Order.status` remains `PROCESSING`.
   - Milestone 7 does **not** bypass QC or auto-complete `Order`; Milestone 10 (Quality Inspection) will own `QC_PENDING → QC_APPROVED` (triggering `Order → COMPLETED`) and `QC_PENDING → REWORK_REQUIRED`.

---

## 2. Existing Schema Inspection & Required Existing-Module Changes

### 2.1 Existing Modules Reused Without Breaking Changes
- `Order` (`src/models/order.model.js`): `status` (`CONFIRMED → PROCESSING → COMPLETED`), `orderItems[]`, `materialPlanSnapshot`.
- `Product` (`src/models/product.model.js`) & `ProductRecipe` (`src/models/productRecipe.model.js`).
- `Artisan` (`src/models/artisan.model.js`): `cluster`, `employmentStatus: 'ACTIVE'`.
- `Inventory` & `InventoryMovement` (`src/models/inventory*.model.js`).
- `auth.middleware.js`, `cluster.service.js` (`assertClusterAccess`), `transaction.js` (`runWithTransactionFallback`, `round4`), `validation.js`, `error.middleware.js`.

### 2.2 Required Backward-Compatible Schema & Service Updates to Existing Modules
Inspection of `src/models/inventoryReservation.model.js` and `consumeOrderReservations()` in `src/services/inventory.service.js` confirmed that `InventoryReservation` currently lacks partial-consumption tracking and `consumeOrderReservations()` consumes the entire reservation at once.

**Safest backward-compatible changes required in Milestone 7 implementation:**
1. **`InventoryReservation` (`src/models/inventoryReservation.model.js`)**:
   - Add `'PARTIALLY_CONSUMED'` to `RESERVATION_STATUSES`.
   - Add `consumedQuantity: { type: Number, default: 0, min: 0 }`.
   - Add `remainingReservedQuantity: { type: Number, min: 0 }` (defaulted in `pre('validate')` to `round4(reservedQuantity - consumedQuantity)` so existing Milestone 6 documents remain valid).
2. **`inventory.service.js`**:
   - Keep `consumeOrderReservations(orderId, requester)` backward-compatible for full-order consumption (consuming `remainingReservedQuantity`).
   - Update `releaseOrderReservations()` to release `remainingReservedQuantity` (supporting `'PARTIALLY_CONSUMED'` reservations so unused materials from partial/cancelled production are cleanly returned to `Inventory.availableQuantity`).
   - Add `consumeBatchMaterials({ orderId, productionPlanId, productionBatchId, allocations, requester })` for per-batch partial consumption.

---

## 3. Proposed Database Schemas

### 3.1 `ProductionPlanCounter` (`src/models/productionPlanCounter.model.js`)
- `_id`: String (`KAIRA-PLAN-YYYY`), `seq`: Number (atomic `$inc` → `KAIRA-PLAN-2026-000001`).

### 3.2 `ProductionPlan` (`src/models/productionPlan.model.js`)
- `planNumber`: String, required, unique, uppercase
- `order`: ObjectId ref `Order`, required (unique among non-cancelled plans)
- `cluster`: ObjectId ref `Cluster`, required (derived from `order.cluster`)
- `priority`: String enum (`LOW`, `NORMAL`, `HIGH`, `URGENT`)
- `plannedStartDate`, `plannedEndDate` (required, `plannedEndDate >= plannedStartDate`), `actualStartDate`, `actualEndDate`
- `status`: String enum (`DRAFT`, `APPROVED`, `MATERIALS_ALLOCATED`, `IN_PROGRESS`, `PRODUCTION_COMPLETED`, `QC_PENDING`, `QC_APPROVED`, `CANCELLED`), default `'DRAFT'`
- `items[]`:
  - `product` (ref `Product`), `productNameSnapshot`, `productCodeSnapshot`, `unit`
  - `orderedQuantity` (int >= 1), `revisedQuantity` (optional int >= 1)
  - `plannedQuantity` (sum of active non-rework batch `plannedQuantity`s)
  - `goodQuantity` (default `0`, accepted units only)
  - `rejectedQuantity` (default `0`)
  - `reworkedQuantity` (default `0`)
  - `remainingQuantity` (`max(0, effectiveTargetQuantity - goodQuantity)`)
- `quantityRevisionHistory[]`: `[{ previousQuantity, newQuantity, reason, approvedBy, approvedAt }]`
- `recipeSnapshotRef[]`: copied from `order.materialPlanSnapshot.recipeSnapshots`
- `notes`, `cancellationReason`
- `createdBy`, `updatedBy` (ref `User`), `timestamps: true`

### 3.3 `ProductionBatch` (`src/models/productionBatch.model.js`)
- `batchNumber`: String, required, unique, uppercase (`KAIRA-BATCH-YYYY-000001`)
- `batchType`: String enum (`STANDARD`, `REWORK`, `REPLACEMENT`), default `'STANDARD'`
- `parentBatch`: ObjectId ref `ProductionBatch` (required when `batchType` is `REWORK` or `REPLACEMENT`)
- `productionPlan`: ObjectId ref `ProductionPlan`, required
- `order`: ObjectId ref `Order`, required
- `cluster`: ObjectId ref `Cluster`, required
- `product`: ObjectId ref `Product`, required
- `unit`: String, required
- `plannedQuantity`: Number (int >= 1), required
- `inProgressQuantity`: Number, default `0`, min `0`
- `goodQuantity`: Number, default `0`, min `0` (accepted units only)
- `rejectedQuantity`: Number, default `0`, min `0`
- `reworkedQuantity`: Number, default `0`, min `0`
- `remainingQuantity`: Number, required, min `0` (`max(0, plannedQuantity - goodQuantity)`)
- `materialAllocations[]`:
  - `rawMaterial`: ObjectId ref `RawMaterial`, required
  - `unit`: String, required
  - `allocatedQuantity`: Number, required, min `0`
  - `consumedQuantity`: Number, default `0`, min `0`
- `materialConsumed`: Boolean, default `false`
- `materialConsumedAt`: Date
- `materialConsumedBy`: ObjectId ref `User`
- `scheduledStartDate`, `scheduledEndDate`, `actualStartDate`, `actualEndDate`
- `status`: String enum (`PLANNED`, `READY`, `IN_PROGRESS`, `ON_HOLD`, `PRODUCTION_COMPLETED`, `QC_PENDING`, `QC_APPROVED`, `REWORK_REQUIRED`, `CANCELLED`), default `'PLANNED'`
- `createdBy`, `updatedBy` (ref `User`), `timestamps: true`

### 3.4 `ArtisanAssignment` (`src/models/artisanAssignment.model.js`)
- `productionBatch` (ref `ProductionBatch`), `productionPlan` (ref `ProductionPlan`), `cluster` (ref `Cluster`), `artisan` (ref `Artisan`)
- `assignedQuantity` (int >= 1), `goodQuantity` (default `0`), `rejectedQuantity` (default `0`)
- `assignedDate`, `expectedCompletionDate`
- `status`: String enum (`ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `COMPLETED`, `REASSIGNED`, `CANCELLED`), default `'ASSIGNED'`
- `assignedBy` (ref `User`), `reassignedFrom` (optional ref `ArtisanAssignment`), `notes`, `timestamps: true`

### 3.5 `ProductionTask` (`src/models/productionTask.model.js`)
- `productionBatch`, `productionPlan`, `cluster`, `taskName`, `description`, `assignedArtisan` (optional ref `Artisan`), `sequenceOrder`, `deadline`
- `status`: String enum (`PENDING`, `IN_PROGRESS`, `COMPLETED`, `BLOCKED`, `CANCELLED`), default `'PENDING'`
- `startedAt`, `completedAt`, `createdBy`, `updatedBy`, `timestamps: true`

### 3.6 `ProductionProgress` (`src/models/productionProgress.model.js`)
Immutable append-only ledger (`timestamps: { createdAt: true, updatedAt: false }`):
- `productionPlan`, `productionBatch`, `artisanAssignment`, `productionTask`, `cluster`, `product`, `artisan`
- `entryType`: String enum (`PROGRESS`, `REJECTION`, `REWORK_COMPLETION`)
- `goodQuantityDelta` (min `0`), `rejectedQuantityDelta` (min `0`), `reworkedQuantityDelta` (min `0`)
- `cumulativeBatchGoodQuantity`, `cumulativeBatchRejectedQuantity`
- `remarks`, `recordedBy` (ref `User`), `createdAt`

---

## 4. Updated Status Transition Diagrams

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> APPROVED
    DRAFT --> CANCELLED
    APPROVED --> MATERIALS_ALLOCATED
    APPROVED --> CANCELLED
    MATERIALS_ALLOCATED --> IN_PROGRESS
    MATERIALS_ALLOCATED --> CANCELLED
    IN_PROGRESS --> PRODUCTION_COMPLETED
    PRODUCTION_COMPLETED --> QC_PENDING
    QC_PENDING --> QC_APPROVED : "Milestone 10 QC Pass"
    QC_PENDING --> IN_PROGRESS : "Milestone 10 Rework"
```

### Centralized Transition Maps
- **`ProductionPlan`**:
  - `DRAFT`: `['APPROVED', 'CANCELLED']`
  - `APPROVED`: `['MATERIALS_ALLOCATED', 'IN_PROGRESS', 'CANCELLED']`
  - `MATERIALS_ALLOCATED`: `['IN_PROGRESS', 'CANCELLED']`
  - `IN_PROGRESS`: `['PRODUCTION_COMPLETED']`
  - `PRODUCTION_COMPLETED`: `['QC_PENDING']`
  - `QC_PENDING`: `['QC_APPROVED', 'IN_PROGRESS']` *(driven by Milestone 10)*
  - `QC_APPROVED`, `CANCELLED`: `[]`
- **`ProductionBatch`**:
  - `PLANNED`: `['READY', 'CANCELLED']`
  - `READY`: `['IN_PROGRESS', 'ON_HOLD', 'CANCELLED']`
  - `IN_PROGRESS`: `['ON_HOLD', 'PRODUCTION_COMPLETED']`
  - `ON_HOLD`: `['IN_PROGRESS', 'CANCELLED']`
  - `PRODUCTION_COMPLETED`: `['QC_PENDING']`
  - `QC_PENDING`: `['QC_APPROVED', 'REWORK_REQUIRED']` *(driven by Milestone 10)*
  - `REWORK_REQUIRED`: `['IN_PROGRESS', 'CANCELLED']`
  - `QC_APPROVED`, `CANCELLED`: `[]`
- **`ArtisanAssignment`**: `ASSIGNED → ACCEPTED | IN_PROGRESS | REASSIGNED | CANCELLED`, `ACCEPTED → IN_PROGRESS | REASSIGNED | CANCELLED`, `IN_PROGRESS → COMPLETED | REASSIGNED`, terminal: `COMPLETED`, `REASSIGNED`, `CANCELLED`.
- **`ProductionTask`**: `PENDING → IN_PROGRESS | BLOCKED | CANCELLED`, `IN_PROGRESS → COMPLETED | BLOCKED`, `BLOCKED → IN_PROGRESS | CANCELLED`, terminal: `COMPLETED`, `CANCELLED`.

---

## 5. Updated API Contracts (`/api/production`)

All endpoints require `authenticate` (`401` on missing/invalid JWT).

| Method | Endpoint | Purpose & Key Rules | Allowed Roles |
| --- | --- | --- | --- |
| `POST` | `/api/production/plans` | Create plan from `CONFIRMED` order (`materialPlanSnapshot` required); blocks duplicate active plan (`409`). | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `GET` | `/api/production/plans` | Paginated list with `status`, `cluster`, `priority`, `search`. | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |
| `GET` | `/api/production/plans/:id` | Plan details with `items[]` progress counters. | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |
| `PATCH` | `/api/production/plans/:id/status` | Transition plan status (`PRODUCTION_COMPLETED → QC_PENDING` supported; `QC_APPROVED` reserved for Milestone 10). | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `PATCH` | `/api/production/plans/:id/revise-quantity` | Approve order-item target revision (`revisedQuantity`, `reason`); writes `quantityRevisionHistory[]`. | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `POST` | `/api/production/plans/:id/allocate-materials` | Calls `reserveOrderInventory(plan.order)`; advances `APPROVED → MATERIALS_ALLOCATED` when reserved. | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `POST` | `/api/production/batches` | Create `STANDARD`, `REWORK`, or `REPLACEMENT` batch with `materialAllocations[]` bounded by remaining order reservations; blocks overproduction. | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `GET` | `/api/production/batches` | List batches (artisans see only assigned batches). | All 5 roles |
| `GET` | `/api/production/batches/:id` | Get batch details + allocations + progress counters. | All 5 roles |
| `PATCH` | `/api/production/batches/:id/status` | Start batch (`READY → IN_PROGRESS`, syncing `Plan → IN_PROGRESS` and `Order → PROCESSING`), hold, or complete production (`IN_PROGRESS → PRODUCTION_COMPLETED → QC_PENDING`). | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `POST` | `/api/production/batches/:id/consume-materials` | Consumes only `batch.materialAllocations[]` via `consumeBatchMaterials()`; sets `materialConsumed = true` (prevents duplicate consumption). | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `POST` | `/api/production/assignments` | Assign `ACTIVE` same-cluster artisan to batch. | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `PATCH` | `/api/production/assignments/:id/reassign` | Atomically mark old assignment `REASSIGNED` and create replacement `ArtisanAssignment`. | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `PATCH` | `/api/production/assignments/:id/status` | Update assignment status (`ARTISAN` allowed only on own assignment). | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` |
| `POST` | `/api/production/tasks` | Create batch task (`sequenceOrder`, `deadline`, optional `assignedArtisan`). | `SUPER_ADMIN`, `CLUSTER_MANAGER` |
| `PATCH` | `/api/production/tasks/:id/status` | Update task status (`ARTISAN` allowed only on own task). | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` |
| `POST` | `/api/production/batches/:id/progress` | Log `goodQuantityDelta`, `rejectedQuantityDelta`, `reworkedQuantityDelta`, `remarks` into immutable `ProductionProgress`; updates batch & plan totals without counting rejected units as `goodQuantity`. | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `ARTISAN` |
| `GET` | `/api/production/batches/:id/progress` | Retrieve chronological `ProductionProgress` audit trail. | All 5 roles |
| `GET` | `/api/production/reports/summary` | Real MongoDB aggregation of `plannedQuantity`, `goodQuantity`, `rejectedQuantity`, `reworkedQuantity`, `remainingQuantity` by cluster/date. | `SUPER_ADMIN`, `CLUSTER_MANAGER`, `FINANCE_MANAGER`, `QUALITY_INSPECTOR` |

---

## 6. Inventory & Order Integration Details

- **Per-Batch Allocation & Consumption**:
  1. `ProductionPlan` reserves total order materials via `reserveOrderInventory(orderId)` (`InventoryReservation`).
  2. When creating a `ProductionBatch`, `materialAllocations[]` cannot exceed `InventoryReservation.remainingReservedQuantity - sum(otherActiveBatches.allocatedQuantity)`.
  3. Calling `POST /api/production/batches/:id/consume-materials` invokes `consumeBatchMaterials()`, deducting only that batch's allocation from `Inventory.quantityOnHand` and `Inventory.reservedQuantity`, updating `InventoryReservation.consumedQuantity` & `remainingReservedQuantity`, and writing `ISSUE` to `InventoryMovement` with `referenceType: 'BATCH_CONSUMPTION'` and `referenceId: batch._id`.
  4. Cancelling a `ProductionPlan` (or `Order`) releases all `remainingReservedQuantity` via `releaseOrderReservations()`.
- **Order Lifecycle Sync**:
  - First batch `IN_PROGRESS` → `ProductionPlan: IN_PROGRESS` and `Order: CONFIRMED → PROCESSING`.
  - All batches `PRODUCTION_COMPLETED` / `QC_PENDING` → `ProductionPlan: QC_PENDING`, while **`Order` remains `PROCESSING`**.
  - Final `Order: PROCESSING → COMPLETED` is **deferred to Milestone 10 (`QC_APPROVED`)** and never triggered automatically in Milestone 7.

---

## 7. RBAC & Validation Rules

- **RBAC**:
  - `SUPER_ADMIN`: Full access across all clusters.
  - `CLUSTER_MANAGER`: Full production management within assigned cluster only (`assertClusterAccess`); `403` on other clusters.
  - `ARTISAN`: Read-only on own assigned batches/tasks/progress; can update own assignment/task status and log progress on own assigned batches; `403` on plans, reports, allocations, or other artisans' batches.
  - `QUALITY_INSPECTOR`: Read-only access to plans, batches, progress, and reports (ready for Milestone 10 QC integration); `403` on mutations.
  - `FINANCE_MANAGER`: Read-only access to plans, batches, progress, and reports; `403` on mutations.
- **Validation**:
  - Reject negative quantities, zero deltas, over-allocation, overproduction, duplicate batch consumption (`400`/`409`), cross-cluster/inactive artisans (`400`/`403`), and attempts to mark `Order` `COMPLETED` prematurely.
  - Rework accounting: `REWORK` batch `goodQuantity` increments `plan.items[].reworkedQuantity` and `plan.items[].goodQuantity` once upon acceptance; parent batch `rejectedQuantity` remains permanently recorded for defect-rate reporting.

---

## 8. Updated Automated Testing Strategy (`tests/production.test.js`)

1. **Rejected Quantity & Rework**:
   - Logging `rejectedQuantityDelta` increases `rejectedQuantity` without increasing `goodQuantity` or reducing `remainingQuantity`.
   - Creating a `REWORK` batch linked via `parentBatch`, completing rework, and verifying `reworkedQuantity` & `goodQuantity` update once (no duplicate counting).
   - `CLUSTER_MANAGER` quantity revision writes `quantityRevisionHistory[]`.
2. **Per-Batch Material Consumption**:
   - Multi-batch plan reserves full order materials once; Batch 1 consumes only Batch 1's allocation (`InventoryReservation.status === 'PARTIALLY_CONSUMED'`), leaving Batch 2's allocation reserved.
   - Duplicate consumption on Batch 1 returns `400`.
   - Over-allocation above `remainingReservedQuantity` returns `400`.
   - Cancelling remaining production releases only unconsumed `remainingReservedQuantity`.
3. **Quality Inspection Gate (`QC_PENDING`)**:
   - Completing all batches moves `ProductionBatch` and `ProductionPlan` to `QC_PENDING`, while `Order.status` remains `PROCESSING` (never auto-completed).
   - Manual attempt to bypass `QC_PENDING → QC_APPROVED` in Milestone 7 without QC authorization/workflow is blocked.
4. **RBAC & Transaction Fallback**:
   - Cross-cluster manager denial (`403`), inactive artisan denial (`400`), artisan isolation, and standalone MongoDB `runWithTransactionFallback()` consistency.

---

## 9. Remaining Risks & Dependencies

- **Milestone 10 Dependency**: Until Milestone 10 (Quality Inspection) is implemented, orders completing Milestone 7 production will remain in `Order.status = 'PROCESSING'` and `ProductionPlan.status = 'QC_PENDING'`.
- **Standalone MongoDB**: Multi-document updates use `runWithTransactionFallback()`; full native ACID guarantees require a replica set or MongoDB Atlas.
