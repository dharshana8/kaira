import { Cluster } from '../models/cluster.model.js';
import { InventoryReservation } from '../models/inventoryReservation.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { ProductionPlan } from '../models/productionPlan.model.js';
import { RawMaterial } from '../models/rawMaterial.model.js';
import { AppError } from '../utils/appError.js';
import { round4 } from '../utils/transaction.js';
import { validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';
import {
  consumeBatchMaterials,
  releaseOrderReservations,
  reserveOrderInventory,
} from './inventory.service.js';

async function assertProductionInventoryAccess(clusterId, requester) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
    return;
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

/**
 * Reserves order-level materials for an APPROVED ProductionPlan.
 */
export async function allocatePlanMaterials(planId, requester) {
  validateObjectId(planId, 'productionPlan ID');

  const plan = await ProductionPlan.findById(planId);
  if (!plan) {
    throw new AppError('ProductionPlan not found.', 404);
  }

  await assertProductionInventoryAccess(plan.cluster, requester);

  if (plan.status === 'CANCELLED' || plan.status === 'QC_APPROVED') {
    throw new AppError(
      `Cannot allocate materials for a ProductionPlan in "${plan.status}" status.`,
      400
    );
  }

  const reservationResult = await reserveOrderInventory(plan.order.toString(), requester);

  const allFullyReserved =
    reservationResult.reservations.length > 0 &&
    reservationResult.reservations.every((r) => r.status === 'RESERVED');

  if (allFullyReserved && plan.status === 'APPROVED') {
    plan.status = 'MATERIALS_ALLOCATED';
    plan.updatedBy = requester._id;
    await plan.save();
  }

  return { plan, ...reservationResult };
}

/**
 * Allocates a slice of the order's remaining reserved materials to a ProductionBatch,
 * preventing total unconsumed batch allocations from exceeding remainingReservedQuantity.
 */
export async function allocateBatchMaterials(batchId, rawAllocations, requester) {
  validateObjectId(batchId, 'productionBatch ID');

  if (!Array.isArray(rawAllocations) || rawAllocations.length === 0) {
    throw new AppError('materialAllocations must be a non-empty array.', 400);
  }

  const batch = await ProductionBatch.findById(batchId);
  if (!batch) {
    throw new AppError('ProductionBatch not found.', 404);
  }

  await assertProductionInventoryAccess(batch.cluster, requester);

  if (batch.status === 'CANCELLED') {
    throw new AppError('Cannot allocate materials to a CANCELLED batch.', 400);
  }
  if (batch.materialConsumed) {
    throw new AppError(
      'Cannot modify material allocations after batch materials have been consumed.',
      400
    );
  }

  const otherActiveBatches = await ProductionBatch.find({
    order: batch.order,
    _id: { $ne: batch._id },
    materialConsumed: false,
    status: { $ne: 'CANCELLED' },
  }).select('materialAllocations');

  const seenMaterials = new Set();
  const normalizedAllocations = [];

  for (const item of rawAllocations) {
    validateObjectId(item?.rawMaterial, 'rawMaterial ID');
    const rmIdStr = item.rawMaterial.toString();
    if (seenMaterials.has(rmIdStr)) {
      throw new AppError('Duplicate rawMaterial in batch materialAllocations.', 400);
    }
    seenMaterials.add(rmIdStr);

    if (
      typeof item.allocatedQuantity !== 'number' ||
      !Number.isFinite(item.allocatedQuantity) ||
      item.allocatedQuantity <= 0
    ) {
      throw new AppError('allocatedQuantity must be a positive number greater than 0.', 400);
    }

    const rm = await RawMaterial.findById(rmIdStr);
    if (!rm) throw new AppError(`RawMaterial "${rmIdStr}" not found.`, 404);

    const resDoc = await InventoryReservation.findOne({
      order: batch.order,
      rawMaterial: rm._id,
      status: { $in: ['RESERVED', 'PARTIALLY_RESERVED', 'PARTIALLY_CONSUMED'] },
    });

    const remainingReserved = resDoc
      ? round4(
          resDoc.remainingReservedQuantity ??
            Math.max(0, resDoc.reservedQuantity - (resDoc.consumedQuantity || 0))
        )
      : 0;

    let otherAllocated = 0;
    for (const other of otherActiveBatches) {
      const match = other.materialAllocations?.find(
        (a) => a.rawMaterial.toString() === rmIdStr
      );
      if (match) {
        otherAllocated = round4(otherAllocated + match.allocatedQuantity);
      }
    }

    const allocQty = round4(item.allocatedQuantity);
    const availableForAllocation = round4(remainingReserved - otherAllocated);
    if (allocQty > availableForAllocation) {
      throw new AppError(
        `Allocation (${allocQty}) for "${rm.materialName}" exceeds remaining unallocated reserved stock (${Math.max(0, availableForAllocation)}).`,
        400
      );
    }

    normalizedAllocations.push({
      rawMaterial: rm._id,
      unit: item.unit ? String(item.unit).trim().toLowerCase() : rm.unit,
      allocatedQuantity: allocQty,
      consumedQuantity: 0,
    });
  }

  batch.materialAllocations = normalizedAllocations;
  batch.updatedBy = requester._id;
  await batch.save();

  return batch;
}

/**
 * Consumes only the specified batch's allocated materials.
 */
export async function consumeProductionBatchMaterials(batchId, requester) {
  return consumeBatchMaterials(batchId, requester);
}

/**
 * Releases any remaining unconsumed reservations when a ProductionPlan is cancelled or completed.
 */
export async function releasePlanReservations(planId, requester) {
  validateObjectId(planId, 'productionPlan ID');
  const plan = await ProductionPlan.findById(planId);
  if (!plan) throw new AppError('ProductionPlan not found.', 404);

  return releaseOrderReservations(plan.order.toString(), requester, { ignoreIfNone: true });
}
