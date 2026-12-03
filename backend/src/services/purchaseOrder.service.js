import { Cluster } from '../models/cluster.model.js';
import { Inventory } from '../models/inventory.model.js';
import { InventoryMovement } from '../models/inventoryMovement.model.js';
import {
  PO_STATUSES,
  PO_STATUS_TRANSITIONS,
  PurchaseOrder,
} from '../models/purchaseOrder.model.js';
import { generatePurchaseOrderNumber } from '../models/purchaseOrderCounter.model.js';
import { RawMaterial } from '../models/rawMaterial.model.js';
import { Supplier } from '../models/supplier.model.js';
import { AppError } from '../utils/appError.js';
import { round2, round4, runWithTransactionFallback } from '../utils/transaction.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

async function resolvePOCluster(requestedClusterId, requester) {
  if (requester.role === 'SUPER_ADMIN') {
    validateObjectId(requestedClusterId, 'cluster ID');
    const cluster = await Cluster.findById(requestedClusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    if (!cluster.isActive) throw new AppError('Cannot create PO for an inactive cluster.', 400);
    return cluster._id;
  }

  if (requester.role === 'CLUSTER_MANAGER') {
    if (requestedClusterId) {
      validateObjectId(requestedClusterId, 'cluster ID');
      const cluster = await Cluster.findById(requestedClusterId);
      if (!cluster) throw new AppError('Cluster not found.', 404);
      assertClusterAccess(cluster, requester);
      if (!cluster.isActive) throw new AppError('Cannot create PO for an inactive cluster.', 400);
      return cluster._id;
    }
    const managed = await Cluster.find({ manager: requester._id, isActive: true }).select('_id');
    if (managed.length === 0) throw new AppError('No active cluster assigned.', 403);
    if (managed.length > 1) throw new AppError('Multiple clusters assigned. Specify cluster ID.', 400);
    return managed[0]._id;
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

async function assertPOAccess(po, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (requester.role === 'FINANCE_MANAGER' && !write) return;
  if (requester.role === 'CLUSTER_MANAGER') {
    const clusterId = po.cluster?._id ? po.cluster._id : po.cluster;
    const cluster = await Cluster.findById(clusterId);
    if (cluster && cluster.manager.toString() === requester._id.toString()) {
      return;
    }
    throw new AppError('Access denied. You cannot access another cluster purchase order.', 403);
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

async function buildPOItemsAndTotals(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new AppError('Purchase order must contain at least one item.', 400);
  }

  const seenMaterialIds = new Set();
  const items = [];
  let subtotal = 0;
  let totalTax = 0;
  let grandTotal = 0;

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') {
      throw new AppError('Each purchase order item must be an object.', 400);
    }

    validateObjectId(item.rawMaterial, 'rawMaterial ID');
    const rmIdStr = item.rawMaterial.toString();
    if (seenMaterialIds.has(rmIdStr)) {
      throw new AppError('Duplicate rawMaterial lines are not allowed in a purchase order.', 400);
    }
    seenMaterialIds.add(rmIdStr);

    if (typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new AppError('Item quantity must be greater than 0.', 400);
    }
    if (typeof item.unitPrice !== 'number' || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      throw new AppError('Item unitPrice must be a non-negative number.', 400);
    }
    const taxPercentage = item.taxPercentage ?? 0;
    if (
      typeof taxPercentage !== 'number' ||
      !Number.isFinite(taxPercentage) ||
      taxPercentage < 0 ||
      taxPercentage > 100
    ) {
      throw new AppError('Item taxPercentage must be between 0 and 100.', 400);
    }

    const rm = await RawMaterial.findById(rmIdStr);
    if (!rm) throw new AppError(`Raw material "${rmIdStr}" not found.`, 404);
    if (!rm.isActive) throw new AppError(`Raw material "${rm.materialName}" is inactive.`, 400);

    const qty = round4(item.quantity);
    const unitPrice = round2(item.unitPrice);
    const lineSubtotal = round2(qty * unitPrice);
    const taxAmount = round2((lineSubtotal * taxPercentage) / 100);
    const lineTotal = round2(lineSubtotal + taxAmount);

    items.push({
      rawMaterial: rm._id,
      materialNameSnapshot: rm.materialName,
      materialCodeSnapshot: rm.materialCode,
      quantity: qty,
      unit: rm.unit,
      unitPrice,
      taxPercentage,
      subtotal: lineSubtotal,
      taxAmount,
      total: lineTotal,
      receivedQuantity: 0,
    });

    subtotal = round2(subtotal + lineSubtotal);
    totalTax = round2(totalTax + taxAmount);
    grandTotal = round2(grandTotal + lineTotal);
  }

  return { items, subtotal, totalTax, grandTotal };
}

function validatePODates(orderDateInput, expectedDeliveryDateInput) {
  const orderDate = orderDateInput ? new Date(orderDateInput) : new Date();
  if (Number.isNaN(orderDate.getTime())) {
    throw new AppError('Invalid orderDate format.', 400);
  }
  let expectedDeliveryDate;
  if (expectedDeliveryDateInput !== undefined && expectedDeliveryDateInput !== null) {
    expectedDeliveryDate = new Date(expectedDeliveryDateInput);
    if (Number.isNaN(expectedDeliveryDate.getTime())) {
      throw new AppError('Invalid expectedDeliveryDate format.', 400);
    }
    if (expectedDeliveryDate.getTime() < orderDate.getTime()) {
      throw new AppError('expectedDeliveryDate cannot be earlier than orderDate.', 400);
    }
  }
  return { orderDate, expectedDeliveryDate };
}

function populatePOQuery(query) {
  return query
    .populate('supplier', 'supplierName supplierCode phoneNumber email isActive')
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('createdBy', 'name email role')
    .populate('approvedBy', 'name email role');
}

export async function createPurchaseOrder(payload, requester) {
  const {
    supplier: supplierId,
    cluster: clusterIdInput,
    orderDate: orderDateInput,
    expectedDeliveryDate: expectedDeliveryDateInput,
    items: rawItems,
    notes,
  } = payload;

  validateObjectId(supplierId, 'supplier ID');
  const supplier = await Supplier.findById(supplierId);
  if (!supplier) throw new AppError('Supplier not found.', 404);
  if (!supplier.isActive) {
    throw new AppError('Cannot create purchase order for an inactive supplier.', 400);
  }

  const clusterId = await resolvePOCluster(clusterIdInput, requester);
  const { orderDate, expectedDeliveryDate } = validatePODates(
    orderDateInput,
    expectedDeliveryDateInput
  );
  const pricing = await buildPOItemsAndTotals(rawItems);

  const poBase = {
    supplier: supplier._id,
    cluster: clusterId,
    orderDate,
    expectedDeliveryDate,
    status: 'DRAFT',
    ...pricing,
    notes: notes ? String(notes).trim() : undefined,
    createdBy: requester._id,
  };

  const created = await runWithTransactionFallback(
    async (session) => {
      const purchaseOrderNumber = await generatePurchaseOrderNumber({ session });
      const [po] = await PurchaseOrder.create([{ ...poBase, purchaseOrderNumber }], { session });
      return po;
    },
    async () => {
      const purchaseOrderNumber = await generatePurchaseOrderNumber();
      return PurchaseOrder.create({ ...poBase, purchaseOrderNumber });
    }
  );

  return populatePOQuery(PurchaseOrder.findById(created._id));
}

export async function listPurchaseOrders(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managed.map((c) => c._id.toString());
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError('Access denied. Cannot list another cluster purchase orders.', 403);
      }
      filter.cluster = query.cluster;
    } else {
      filter.cluster = { $in: managed.map((c) => c._id) };
    }
  } else if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    filter.cluster = query.cluster;
  }

  if (query.supplier) {
    validateObjectId(query.supplier, 'supplier ID');
    filter.supplier = query.supplier;
  }
  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!PO_STATUSES.includes(status)) {
      throw new AppError(`Invalid status filter: ${status}`, 400);
    }
    filter.status = status;
  }

  if (query.startDate || query.endDate) {
    const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
    filter.orderDate = {};
    if (query.startDate) {
      const rawStart = String(query.startDate).trim();
      const start = new Date(rawStart);
      if (Number.isNaN(start.getTime())) throw new AppError('Invalid startDate format.', 400);
      if (DATE_ONLY_REGEX.test(rawStart)) start.setUTCHours(0, 0, 0, 0);
      filter.orderDate.$gte = start;
    }
    if (query.endDate) {
      const rawEnd = String(query.endDate).trim();
      const end = new Date(rawEnd);
      if (Number.isNaN(end.getTime())) throw new AppError('Invalid endDate format.', 400);
      if (DATE_ONLY_REGEX.test(rawEnd)) end.setUTCHours(23, 59, 59, 999);
      filter.orderDate.$lte = end;
    }
  }

  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [
      { purchaseOrderNumber: regex },
      { 'items.materialNameSnapshot': regex },
      { 'items.materialCodeSnapshot': regex },
    ];
  }

  const [purchaseOrders, total] = await Promise.all([
    populatePOQuery(
      PurchaseOrder.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
    ),
    PurchaseOrder.countDocuments(filter),
  ]);

  return {
    purchaseOrders,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function getPurchaseOrderById(poId, requester) {
  validateObjectId(poId, 'purchase order ID');
  const po = await populatePOQuery(PurchaseOrder.findById(poId));
  if (!po) throw new AppError('Purchase order not found.', 404);
  await assertPOAccess(po, requester);
  return po;
}

export async function updatePurchaseOrder(poId, payload, requester) {
  validateObjectId(poId, 'purchase order ID');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  const po = await PurchaseOrder.findById(poId);
  if (!po) throw new AppError('Purchase order not found.', 404);
  await assertPOAccess(po, requester, { write: true });

  if (po.status !== 'DRAFT' && po.status !== 'REQUESTED') {
    throw new AppError(
      `Purchase orders in "${po.status}" status cannot be modified.`,
      400
    );
  }

  const protectedFields = [
    'purchaseOrderNumber',
    'status',
    'subtotal',
    'totalTax',
    'grandTotal',
    'createdBy',
    'approvedBy',
  ];
  for (const field of protectedFields) {
    if (payload[field] !== undefined) {
      throw new AppError(`Protected field "${field}" cannot be modified directly.`, 403);
    }
  }

  if (payload.notes !== undefined) {
    po.notes = payload.notes ? String(payload.notes).trim() : undefined;
  }
  if (payload.expectedDeliveryDate !== undefined) {
    const { expectedDeliveryDate } = validatePODates(
      po.orderDate,
      payload.expectedDeliveryDate
    );
    po.expectedDeliveryDate = expectedDeliveryDate;
  }
  if (payload.items !== undefined) {
    const pricing = await buildPOItemsAndTotals(payload.items);
    po.items = pricing.items;
    po.subtotal = pricing.subtotal;
    po.totalTax = pricing.totalTax;
    po.grandTotal = pricing.grandTotal;
  }

  await po.save();
  return populatePOQuery(PurchaseOrder.findById(po._id));
}

export async function updatePurchaseOrderStatus(poId, nextStatus, requester) {
  validateObjectId(poId, 'purchase order ID');
  const normalized = nextStatus ? String(nextStatus).trim().toUpperCase() : '';
  if (!PO_STATUSES.includes(normalized)) {
    throw new AppError(`Invalid status. Allowed: ${PO_STATUSES.join(', ')}.`, 400);
  }
  if (normalized === 'APPROVED') {
    throw new AppError('Use the /approve endpoint to approve a purchase order.', 400);
  }

  const po = await PurchaseOrder.findById(poId);
  if (!po) throw new AppError('Purchase order not found.', 404);
  await assertPOAccess(po, requester, { write: true });

  const allowed = PO_STATUS_TRANSITIONS[po.status] || [];
  if (!allowed.includes(normalized)) {
    throw new AppError(
      `Invalid purchase order transition from "${po.status}" to "${normalized}".`,
      400
    );
  }

  po.status = normalized;
  await po.save();
  return populatePOQuery(PurchaseOrder.findById(po._id));
}

export async function approvePurchaseOrder(poId, requester) {
  validateObjectId(poId, 'purchase order ID');
  if (requester.role !== 'SUPER_ADMIN' && requester.role !== 'FINANCE_MANAGER') {
    throw new AppError('Only SUPER_ADMIN or FINANCE_MANAGER can approve purchase orders.', 403);
  }

  const po = await PurchaseOrder.findById(poId);
  if (!po) throw new AppError('Purchase order not found.', 404);

  if (po.status !== 'REQUESTED' && po.status !== 'DRAFT') {
    throw new AppError(`Cannot approve purchase order in "${po.status}" status.`, 400);
  }

  po.status = 'APPROVED';
  po.approvedBy = requester._id;
  await po.save();
  return populatePOQuery(PurchaseOrder.findById(po._id));
}

export async function cancelPurchaseOrder(poId, reason, requester) {
  validateObjectId(poId, 'purchase order ID');
  const po = await PurchaseOrder.findById(poId);
  if (!po) throw new AppError('Purchase order not found.', 404);
  await assertPOAccess(po, requester, { write: true });

  const allowed = PO_STATUS_TRANSITIONS[po.status] || [];
  if (!allowed.includes('CANCELLED')) {
    throw new AppError(`Purchase orders in "${po.status}" status cannot be cancelled.`, 400);
  }

  const hasReceipts = po.items.some((i) => i.receivedQuantity > 0);
  if (hasReceipts) {
    throw new AppError('Cannot cancel a purchase order that has already received goods.', 400);
  }

  po.status = 'CANCELLED';
  if (reason !== undefined) {
    po.cancellationReason = String(reason).trim();
  }
  await po.save();
  return populatePOQuery(PurchaseOrder.findById(po._id));
}

/**
 * Receives goods for an APPROVED or PARTIALLY_RECEIVED purchase order,
 * updating Inventory balances and creating PURCHASE_RECEIPT movement ledger entries.
 */
export async function receivePurchaseOrderGoods(poId, payload, requester) {
  validateObjectId(poId, 'purchase order ID');

  const { receiptReference, items: receivedItems, notes } = payload || {};
  if (!Array.isArray(receivedItems) || receivedItems.length === 0) {
    throw new AppError('items array is required to receive goods.', 400);
  }

  const po = await PurchaseOrder.findById(poId);
  if (!po) throw new AppError('Purchase order not found.', 404);
  await assertPOAccess(po, requester, { write: true });

  if (po.status !== 'APPROVED' && po.status !== 'PARTIALLY_RECEIVED') {
    throw new AppError(
      `Goods can only be received for APPROVED or PARTIALLY_RECEIVED purchase orders (current: ${po.status}).`,
      400
    );
  }

  const trimmedRef = receiptReference ? String(receiptReference).trim() : '';
  if (trimmedRef && po.receiptReferences.includes(trimmedRef)) {
    throw new AppError(
      `Duplicate goods receipt: receiptReference "${trimmedRef}" was already processed.`,
      409
    );
  }

  const seenRawMaterials = new Set();
  const validatedReceipts = [];

  for (const entry of receivedItems) {
    validateObjectId(entry?.rawMaterial, 'rawMaterial ID');
    const rmIdStr = entry.rawMaterial.toString();
    if (seenRawMaterials.has(rmIdStr)) {
      throw new AppError('Duplicate rawMaterial in receive payload.', 400);
    }
    seenRawMaterials.add(rmIdStr);

    if (
      typeof entry.quantityReceived !== 'number' ||
      !Number.isFinite(entry.quantityReceived) ||
      entry.quantityReceived <= 0
    ) {
      throw new AppError('quantityReceived must be a positive number greater than 0.', 400);
    }

    const poItem = po.items.find((i) => i.rawMaterial.toString() === rmIdStr);
    if (!poItem) {
      throw new AppError(`Raw material "${rmIdStr}" is not part of this purchase order.`, 400);
    }

    const receiveQty = round4(entry.quantityReceived);
    const outstanding = round4(poItem.quantity - poItem.receivedQuantity);
    if (receiveQty > outstanding) {
      throw new AppError(
        `Cannot receive ${receiveQty} for "${poItem.materialNameSnapshot}"; only ${outstanding} remaining.`,
        400
      );
    }

    validatedReceipts.push({ poItem, receiveQty });
  }

  const executeReceipt = async (session = null) => {
    const freshPoQuery = PurchaseOrder.findById(po._id);
    if (session) freshPoQuery.session(session);
    const freshPo = await freshPoQuery;

    for (const { poItem, receiveQty } of validatedReceipts) {
      const targetItem = freshPo.items.find(
        (i) => i.rawMaterial.toString() === poItem.rawMaterial.toString()
      );
      targetItem.receivedQuantity = round4(targetItem.receivedQuantity + receiveQty);

      const invQuery = Inventory.findOne({
        cluster: freshPo.cluster,
        rawMaterial: targetItem.rawMaterial,
      });
      if (session) invQuery.session(session);
      let inv = await invQuery;

      const previousQuantity = inv ? round4(inv.quantityOnHand) : 0;
      const newQuantity = round4(previousQuantity + receiveQty);

      if (!inv) {
        const [createdInv] = await Inventory.create(
          [
            {
              cluster: freshPo.cluster,
              rawMaterial: targetItem.rawMaterial,
              quantityOnHand: newQuantity,
              reservedQuantity: 0,
              availableQuantity: newQuantity,
              lastStockUpdatedAt: new Date(),
              createdBy: requester._id,
              updatedBy: requester._id,
            },
          ],
          session ? { session } : undefined
        );
        inv = createdInv;
      } else {
        inv.quantityOnHand = newQuantity;
        inv.availableQuantity = round4(newQuantity - inv.reservedQuantity);
        inv.lastStockUpdatedAt = new Date();
        inv.updatedBy = requester._id;
        await inv.save(session ? { session } : undefined);
      }

      await InventoryMovement.create(
        [
          {
            cluster: freshPo.cluster,
            rawMaterial: targetItem.rawMaterial,
            movementType: 'PURCHASE_RECEIPT',
            quantity: receiveQty,
            referenceType: 'GOODS_RECEIPT',
            referenceId: freshPo._id,
            previousQuantity,
            newQuantity,
            reason:
              notes ||
              `Goods received for ${freshPo.purchaseOrderNumber}${trimmedRef ? ` (Ref: ${trimmedRef})` : ''}`,
            performedBy: requester._id,
          },
        ],
        session ? { session } : undefined
      );
    }

    const allReceived = freshPo.items.every(
      (i) => round4(i.receivedQuantity) >= round4(i.quantity)
    );
    freshPo.status = allReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
    if (trimmedRef) {
      freshPo.receiptReferences.push(trimmedRef);
    }
    await freshPo.save(session ? { session } : undefined);
  };

  await runWithTransactionFallback(
    (session) => executeReceipt(session),
    () => executeReceipt(null)
  );

  return populatePOQuery(PurchaseOrder.findById(po._id));
}
