# KAIRA – Milestone 6: Inventory & Procurement Management

## 1. Architecture & Reservation Workflow

- **Inventory & Movement Ledger**: Every stock change (`OPENING`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`, `PURCHASE_RECEIPT`, `RESERVATION`, `RELEASE`, `ISSUE`) is recorded in `InventoryMovement` alongside `Inventory` updates. `availableQuantity = quantityOnHand - reservedQuantity` is enforced on every save.
- **Order Material Check & Reservation Integration**:
  - `GET /api/inventory/order/:orderId/material-check` reads `order.materialPlanSnapshot` (captured atomically during `PENDING -> CONFIRMED`) and reports `SUFFICIENT`, `INSUFFICIENT`, or `NOT_AVAILABLE` against live cluster `Inventory`.
  - `POST /api/inventory/orders/:orderId/reserve` reserves up to `availableQuantity` per required material (`RESERVED`, `PARTIALLY_RESERVED`, or `SHORTAGE`), is idempotent on repeated calls, and does not consume stock.
  - `POST /api/inventory/orders/:orderId/consume` deducts `quantityOnHand` and `reservedQuantity` (`ISSUE` movement) as a separate operation.
  - `POST /api/inventory/orders/:orderId/release` (and automatic hook in `cancelOrder` / `updateOrderStatus` on `CANCELLED`) releases active reservations back to `availableQuantity`.

## 2. API Endpoints

### Inventory (`/api/inventory`)
- `POST /api/inventory` — Initialize cluster raw-material inventory (with optional opening stock).
- `GET /api/inventory` — List inventory (`page`, `limit`, `search`, `cluster`, `rawMaterial`, `lowStock`, `availableOnly`, `minAvailable`).
- `GET /api/inventory/low-stock` & `GET /api/inventory/alerts/low-stock` — Low-stock alerts (`availableQuantity <= reorderLevel`).
- `GET /api/inventory/movements` — Read-only movement ledger.
- `GET /api/inventory/cluster/:clusterId` — Cluster inventory list.
- `GET /api/inventory/cluster/:clusterId/summary` — Unit-grouped cluster stock summary.
- `GET /api/inventory/order/:orderId/material-check` — Order shortage check against `materialPlanSnapshot`.
- `GET /api/inventory/orders/:orderId/reservations` — Order reservation records.
- `POST /api/inventory/orders/:orderId/reserve` — Reserve available stock for confirmed order.
- `POST /api/inventory/orders/:orderId/release` — Release active order reservations.
- `POST /api/inventory/orders/:orderId/consume` — Consume reserved stock.
- `GET /api/inventory/:id` — Get inventory record by ID.
- `PATCH /api/inventory/:id/adjust` — Adjust stock `IN` or `OUT` with `reason`.

### Suppliers (`/api/suppliers`)
- `POST /api/suppliers`, `GET /api/suppliers`, `GET /api/suppliers/:id`, `PUT /api/suppliers/:id`, `PATCH /api/suppliers/:id/status`

### Purchase Orders & Goods Receipt (`/api/purchase-orders`)
- `POST /api/purchase-orders`, `GET /api/purchase-orders`, `GET /api/purchase-orders/:id`, `PUT /api/purchase-orders/:id`
- `PATCH /api/purchase-orders/:id/status`, `PATCH /api/purchase-orders/:id/approve`, `PATCH /api/purchase-orders/:id/cancel`
- `POST /api/purchase-orders/:id/receive` — Partial or full goods receipt (`PURCHASE_RECEIPT` ledger + `Inventory` update + duplicate `receiptReference` prevention).

## 3. RBAC Matrix

| Resource / Action | `SUPER_ADMIN` | `CLUSTER_MANAGER` | `FINANCE_MANAGER` | `ARTISAN` | `QUALITY_INSPECTOR` |
| --- | --- | --- | --- | --- | --- |
| Inventory (`POST`, `PATCH /adjust`, `reserve`, `release`, `consume`) | All clusters | Assigned cluster only | 403 | 403 | 403 |
| Inventory (`GET`, `material-check`, `summary`, `low-stock`, `movements`) | All | Assigned cluster only | Read-only (all) | Assigned cluster only | Read-only (all) |
| Suppliers (`POST`, `PUT`, `PATCH /status`) | All | Assigned cluster only | 403 | 403 | 403 |
| Suppliers (`GET`) | All | Assigned + global | Read-only (all) | 403 | 403 |
| Purchase Orders (`POST`, `PUT`, `PATCH /status`, `PATCH /cancel`, `POST /receive`) | All | Assigned cluster only | 403 | 403 | 403 |
| Purchase Orders (`PATCH /approve`) | Allow | 403 | Allow | 403 | 403 |
| Purchase Orders (`GET`) | All | Assigned cluster only | Read-only (all) | 403 | 403 |

## 4. Known Limitations

- Standalone MongoDB development instances fall back to sequential writes with compensating rollback (`runWithTransactionFallback`); native multi-document ACID transactions require a replica set or MongoDB Atlas.
