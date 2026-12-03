# KAIRA – Milestone 7 Final QA Audit Report

**Date:** 2026-12-03  
**Project:** `D:\kaira\backend`  
**Scope:** Milestone 7 – Production Planning & Workflow (Phases 1–5)  
**Test Database:** Isolated `kaira_m7_final_qa_test` (existing business collections untouched)

---

## 1. Executive Summary

A full end-to-end Quality Assurance audit was performed across Milestone 7 (Phases 1–5), covering architecture compliance, Artisan RBAC and cross-cluster security, concurrent inventory consumption, production completion and QC gating, inventory/production data integrity, and REST API validation/regression.

During concurrent cross-batch testing (`PART 3b`), a **critical lost-update defect** was discovered in `consumeBatchMaterials()` ([inventory.service.js](file:///d:/kaira/backend/src/services/inventory.service.js#L965-L1239)) when two different batches simultaneously consumed from the same `Inventory` and `InventoryReservation` records on standalone MongoDB. A minimal targeted fix replacing read-then-save with atomic conditional `findOneAndUpdate` pipeline operations resolved the defect.

Following the fix, all **5/5** isolated Final QA audit suites ([milestone7FinalQa.test.js](file:///d:/kaira/backend/tests/milestone7FinalQa.test.js)) and all **126/126** regression tests across **28** suites passed (`0` failed, `0` skipped).

---

## 2. Architecture Compliance — **PASS (with documented design observations)**

Inspected [MILESTONE7_PRODUCTION_ARCHITECTURE.md](file:///d:/kaira/backend/MILESTONE7_PRODUCTION_ARCHITECTURE.md), all Phase 1–5 implementation reports, models, services, controllers, routes, and middleware:
- **Models & State Machines**: `ProductionPlan`, `ProductionBatch`, `ArtisanAssignment`, `ProductionTask`, `ProductionProgress`, and `ProductionPlanCounter` match approved workflows and transition graphs ([productionTransitions.js](file:///d:/kaira/backend/src/utils/productionTransitions.js)).
- **Order Synchronization**: Batch start transitions `Order` from `CONFIRMED` to `PROCESSING`; plan completion transitions `ProductionPlan` to `QC_PENDING` while leaving `Order` in `PROCESSING` (no premature completion).
- **QC Gate**: `QC_APPROVED` (Plan/Batch) and `REWORK_REQUIRED` (Batch) return `403` in Milestone 7 as reserved for Milestone 10 Quality Inspection.
- **Note on `batchType`**: Implemented enum is `['ORIGINAL', 'REWORK', 'REPLACEMENT']` (using `ORIGINAL` in place of `STANDARD` from early architecture notes).

---

## 3. Artisan RBAC Security Results — **PASS**

Verified via `PART 2` in [milestone7FinalQa.test.js](file:///d:/kaira/backend/tests/milestone7FinalQa.test.js):
1. `ARTISAN` 1 can list and view only their own assignments and tasks (`200`).
2. `ARTISAN` 1 cannot read `ARTISAN` 2's assignments, tasks, or unassigned batches (`403`).
3. `ARTISAN` 1 cannot update `ARTISAN` 2's assignment or task statuses (`403`).
4. `ARTISAN` cannot create assignments, plans, or batches (`403`).
5. `ARTISAN` cannot edit or cancel production batches (`403`).
6. Progress submission spoofing (`artisan`, `artisanAssignment`, `recordedBy` in request body) is blocked or overridden with JWT identity (`403` for another artisan's assignment; JWT `req.user._id` enforced for `recordedBy` and `artisan`).
7. `CLUSTER_MANAGER` B cannot access Cluster A plans, batches, assignments, tasks, or query `?cluster=<clusterA>` (`403`).
8. `QUALITY_INSPECTOR` and `FINANCE_MANAGER` can read plans/batches/reports (`200`) and are blocked from all write operations (`403`).
9. Unauthenticated requests return `401`.
10. `SUPER_ADMIN` retains authorized cross-cluster access (`200`).

---

## 4. Concurrent Inventory Consumption Results — **PASS (after fix; standalone MongoDB caveat)**

Verified via `PART 3` and `PART 3b` in [milestone7FinalQa.test.js](file:///d:/kaira/backend/tests/milestone7FinalQa.test.js):
- **Same-Batch Concurrency (`PART 3`)**: Two simultaneous `POST /api/production/batches/:id/consume-materials` requests yield `[200, 409]`. Exactly one `BATCH_CONSUMPTION` movement is created, and repeated sequential calls return `409`.
- **Cross-Batch Concurrency (`PART 3b`)**:
  - *Initial audit run*: **FAIL** — two batches simultaneously consuming 10 units each from `quantityOnHand = 50` resulted in `quantityOnHand = 40` instead of `30` (lost update).
  - *Post-fix run*: **PASS** — atomic conditional `findOneAndUpdate` on `InventoryReservation` and `Inventory` yielded exact `quantityOnHand = 30`, `reservedQuantity = 0`, `remainingReservedQuantity = 0`, and `2` movement entries.
- **Environment Limitation**: Local MongoDB is standalone (not a replica set), so `runWithTransactionFallback` executes the non-transactional fallback path. Multi-document ACID transaction guarantees are **NOT VERIFIED** on a replica set.

---

## 5. Production Completion and QC Gate Results — **PASS**

Verified via `PART 4` in [milestone7FinalQa.test.js](file:///d:/kaira/backend/tests/milestone7FinalQa.test.js):
- Completing Batch 1 (`4 good`, `1 rejected`) to `QC_PENDING` does **not** move `ProductionPlan` to `QC_PENDING` prematurely (`IN_PROGRESS` preserved).
- Completing Batch 2 (`5 good`) still leaves `ProductionPlan` in `IN_PROGRESS` until the `REWORK` batch completes (`1 good`, `1 reworked`).
- Once all non-cancelled batches are `QC_PENDING` and all plan items have `remainingQuantity === 0`, `ProductionPlan` transitions to `QC_PENDING` while `Order` stays `PROCESSING`.
- Direct `QC_APPROVED` (Plan/Batch) and `REWORK_REQUIRED` (Batch) transitions are rejected (`403`).
- Invalid status transitions are rejected (`400`).
- Duplicate progress submission with the same `submissionKey` returns `409`.
- **Replacement Batch Validation Review**: [productionValidation.js](file:///d:/kaira/backend/src/utils/productionValidation.js#L134-L139) requires `parentBatchDoc.rejectedQuantity > 0` for both `REWORK` and `REPLACEMENT` batches. While consistent with rejection-triggered rework/replacement in [MILESTONE7_PRODUCTION_ARCHITECTURE.md](file:///d:/kaira/backend/MILESTONE7_PRODUCTION_ARCHITECTURE.md#L14), it is restrictive if a replacement batch is needed for non-rejection reasons (e.g., lost/damaged goods before rejection logging).

---

## 6. Inventory Integrity Results — **PASS**

Verified via `PART 3`, `PART 3b`, and `PART 5 & 6`:
- Plan-level reservations, batch-level allocations, partial consumption (`PARTIALLY_CONSUMED`), and `remainingReservedQuantity` calculations are accurate.
- Over-allocation above remaining unallocated reserved stock is rejected (`400`).
- Plan cancellation releases unused reservations cleanly; repeated cancellation is rejected (`400`).
- Negative inventory and duplicate consumption are prevented.
- `ProductionProgress` is append-only at the schema (`timestamps: { createdAt: true, updatedAt: false }`), service, and route levels (no update/delete endpoints).

---

## 7. API Security & Validation Results — **PASS**

Verified across all `/api/production` endpoints:
- JWT authentication enforced (`401`), role authorization enforced (`403`), ObjectId validation enforced (`400`), mass-assignment of protected `ProductionPlan` fields rejected (`403`), pagination/filtering operational, and actor identity derived strictly from `req.user._id`.

---

## 8. Bugs Discovered

1. **Cross-Batch Concurrent Inventory Consumption Lost Update (`FAIL` -> Fixed)**
   - **Location**: `consumeBatchMaterials()` in [inventory.service.js](file:///d:/kaira/backend/src/services/inventory.service.js)
   - **Cause**: Read-then-save on `Inventory` and `InventoryReservation` allowed two different batches consuming concurrently on standalone MongoDB to overwrite each other's balance updates (`quantityOnHand` became `40` instead of `30` after two 10-unit consumptions from `50`).

---

## 9. Fixes Implemented

- Updated `consumeBatchMaterials()` in [inventory.service.js](file:///d:/kaira/backend/src/services/inventory.service.js#L1014-L1235) to perform atomic conditional `findOneAndUpdate` pipeline updates on both `InventoryReservation` and `Inventory` (and compensating pipeline rollbacks in the non-session fallback path).

---

## 10. Remaining Limitations

1. **Standalone MongoDB (No Replica Set)**: Multi-document ACID transactions are not active in the local environment (`runWithTransactionFallback` uses compensating rollbacks). Replica-set transaction behavior is **NOT VERIFIED**.
2. **Replacement Batch Precondition**: `REPLACEMENT` batches currently require `parentBatch.rejectedQuantity > 0`, blocking replacements for non-rejection causes unless a rejection or quantity revision is recorded first.
3. **ProductionProgress Mongoose Hooks**: Append-only immutability is enforced at API/service/schema-timestamp levels; no Mongoose `pre('updateOne'/'deleteOne')` hooks are attached to block direct internal DB mutations.

---

## 11. Full Regression Test Results

Executed `npm test` (`node --test tests/*.test.js`) after the final fix:
- **Total Tests**: `126`
- **Suites**: `28`
- **Passed**: `126`
- **Failed**: `0`
- **Skipped**: `0`
- **Duration**: `74797.278 ms`

---

## 12. Final Recommendation

**APPROVED WITH LIMITATIONS**

All critical functional, RBAC security, state-machine, QC-gate, and inventory concurrency checks passed after the targeted `consumeBatchMaterials()` fix (`126/126` passing). Documented limitations (standalone MongoDB fallback vs. replica-set ACID transactions, `REPLACEMENT` batch `rejectedQuantity > 0` precondition, and Quality Inspection deferred to Milestone 10) should be noted before production deployment.
