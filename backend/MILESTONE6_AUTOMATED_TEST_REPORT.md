# KAIRA – Milestone 6 Automated QA Test Report

**Test Runner:** Node.js built-in `node --test` (`node:test` + `node:assert/strict`)  
**Database:** Local MongoDB 8.0 (`127.0.0.1:27017`, standalone instance)  
**Data Safety:** All QA tests ran against isolated test databases (`kaira_inventory_test`, `kaira_procurement_test`, `kaira_m6_qa_test`) using unique run tags and ID-scoped cleanup; existing KAIRA business records in `kaira` were untouched.

---

## 1. Test Counts & Summary

| Metric | Count |
| --- | ---: |
| **Total Automated Tests** | **103** |
| **Total Suites** | **22** |
| **Passed** | **103** |
| **Failed** | **0** |
| **Skipped** | **0** |
| **Cancelled** | **0** |

### Milestone 6 Test Suites

| Test File | Tests | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| `tests/inventory.test.js` | 4 | 4 | 0 | 0 |
| `tests/procurement.test.js` | 3 | 3 | 0 | 0 |
| `tests/milestone6.qa.test.js` | 4 | 4 | 0 | 0 |
| All Milestone 1–5 & Regression Suites | 92 | 92 | 0 | 0 |

---

## 2. APIs Tested

- **Inventory (`/api/inventory`)**
  - `POST /api/inventory` (opening stock initialization + duplicate `(cluster, rawMaterial)` `409` rejection + `OPENING` movement creation)
  - `GET /api/inventory` (pagination, cluster/rawMaterial/lowStock filters)
  - `GET /api/inventory/:id`
  - `GET /api/inventory/cluster/:clusterId`
  - `GET /api/inventory/cluster/:clusterId/summary` (unit-grouped totals, `lowStockCount`, `outOfStockCount`)
  - `GET /api/inventory/low-stock` and `GET /api/inventory/alerts/low-stock`
  - `PATCH /api/inventory/:id/adjust` (`IN` and `OUT`, negative stock & below-reserved rejection)
  - `GET /api/inventory/movements` (plus verifying `PUT`/`PATCH`/`DELETE /api/inventory/movements/:id` return `404`)
  - `GET /api/inventory/order/:orderId/material-check` (`SUFFICIENT`, `INSUFFICIENT`, `NOT_AVAILABLE` shortage analysis)
  - `GET /api/inventory/orders/:orderId/reservations`
  - `POST /api/inventory/orders/:orderId/reserve` (partial/shortage/idempotent replay)
  - `POST /api/inventory/orders/:orderId/consume` (`ISSUE` ledger + double-consume `400` rejection)
  - `POST /api/inventory/orders/:orderId/release` (duplicate release `400` rejection) + automatic release on `PATCH /api/orders/:id/cancel`
- **Suppliers (`/api/suppliers`)**
  - `POST /api/suppliers`, `GET /api/suppliers`, `GET /api/suppliers/:id`, `PUT /api/suppliers/:id`, `PATCH /api/suppliers/:id/status`
- **Purchase Orders & Goods Receipt (`/api/purchase-orders`)**
  - `POST /api/purchase-orders`, `GET /api/purchase-orders`, `GET /api/purchase-orders/:id`, `PUT /api/purchase-orders/:id`
  - `PATCH /api/purchase-orders/:id/status`, `PATCH /api/purchase-orders/:id/approve`, `PATCH /api/purchase-orders/:id/cancel`
  - `POST /api/purchase-orders/:id/receive` (partial receipt, full receipt, over-receive `400`, duplicate `receiptReference` `409`)

---

## 3. Business Rules Verified

- `availableQuantity === quantityOnHand - reservedQuantity` enforced across opening stock, adjustments, reservations, consumption, and goods receipts.
- Negative stock and adjustments below `reservedQuantity` are rejected (`400`).
- `OPENING` movement entry is created automatically whenever opening stock (`quantityOnHand > 0`) is initialized.
- Movement ledger is append-only; `PUT`/`PATCH`/`DELETE` on `/api/inventory/movements/:id` return `404`.
- Reservation does not deduct `quantityOnHand`; repeated `/reserve` calls are idempotent (`idempotentReplay: true`).
- Consumption deducts `quantityOnHand` and `reservedQuantity` and creates `ISSUE` movements; double-consumption is rejected (`400`).
- Cancelling a reserved order automatically releases active reservations back to `availableQuantity`.
- Purchase order totals (`subtotal`, `totalTax`, `grandTotal`) are calculated strictly on the backend.
- Goods receipt updates `Inventory`, records `PURCHASE_RECEIPT` movements, and transitions PO status (`PARTIALLY_RECEIVED` → `RECEIVED`).

---

## 4. RBAC Test Results

| Role | Verified Behaviour |
| --- | --- |
| Unauthenticated | Returns `401` on protected endpoints |
| `SUPER_ADMIN` | Full access to inventory, suppliers, POs, approvals, receipts |
| `CLUSTER_MANAGER` | Full access within assigned cluster; `403` on cross-cluster operations; `403` on PO approval |
| `FINANCE_MANAGER` | Read-only access (`200`) on inventory, suppliers, POs; allowed (`200`) on `PATCH /api/purchase-orders/:id/approve`; `403` on inventory writes |
| `ARTISAN` | Read-only access (`200`) on assigned-cluster inventory; `403` on cross-cluster inventory, inventory writes, and POs |
| `QUALITY_INSPECTOR` | Read-only access (`200`) on inventory; `403` on suppliers and POs |

---

## 5. Bugs Discovered & Fixed

1. **In-memory PO mutation before standalone transaction fallback in `receivePurchaseOrderGoods()`** (`src/services/purchaseOrder.service.js`):
   - **Root cause**: `executeReceipt(session)` mutated `poItem.receivedQuantity` on the outer `po` Mongoose document before `Inventory.create([doc], { session })` threw `does not support retryable writes` on standalone MongoDB. The fallback `executeReceipt(null)` then reused the already-mutated `po`, double-counting `receivedQuantity`.
   - **Fix**: `executeReceipt()` now reloads a fresh `PurchaseOrder` document inside the callback (`PurchaseOrder.findById(po._id)`) before applying updates.
   - **Regression verification**: Verified via `tests/procurement.test.js` (`28-33. supports partial and full goods receipt...`), which now passes cleanly (`40 + 60 = 100`).

---

## 6. Known Limitations & Untested Scenarios

- **Native multi-document ACID transactions**: Local MongoDB runs as a standalone instance rather than a replica set, so `runWithTransactionFallback()` exercises the standalone compensating-rollback/sequential path locally. Native `session.withTransaction()` behaviour requires a MongoDB replica set or Atlas cluster to verify end-to-end.
- **Test runner**: Project uses Node.js's built-in `node --test` runner rather than Jest, matching all existing test suites in `tests/`.

---

## 7. Final Milestone 6 Completion Status

**COMPLETE & VERIFIED** — All 103/103 automated tests pass with 0 failures and 0 skipped tests.
