import { AppError } from './appError.js';
import { validateObjectId } from './validation.js';

/**
 * Validates that a value is a positive integer (>= 1).
 */
export function validatePositiveInteger(value, label = 'quantity') {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new AppError(`${label} must be a positive integer greater than 0.`, 400);
  }
}

/**
 * Validates a start/end date pair.
 */
export function validateProductionDateRange(
  startInput,
  endInput,
  startLabel = 'plannedStartDate',
  endLabel = 'plannedEndDate'
) {
  if (!startInput) {
    throw new AppError(`${startLabel} is required.`, 400);
  }
  if (!endInput) {
    throw new AppError(`${endLabel} is required.`, 400);
  }

  const start = new Date(startInput);
  const end = new Date(endInput);

  if (Number.isNaN(start.getTime())) {
    throw new AppError(`Invalid ${startLabel} format.`, 400);
  }
  if (Number.isNaN(end.getTime())) {
    throw new AppError(`Invalid ${endLabel} format.`, 400);
  }
  if (end.getTime() < start.getTime()) {
    throw new AppError(`${endLabel} cannot be earlier than ${startLabel}.`, 400);
  }

  return { start, end };
}

/**
 * Ensures an Order is CONFIRMED and has a saved materialPlanSnapshot before planning.
 */
export function validateConfirmedOrderForPlan(order) {
  if (!order) {
    throw new AppError('Order not found.', 404);
  }
  if (order.status !== 'CONFIRMED') {
    throw new AppError(
      `Production plans can only be created for CONFIRMED orders (current: ${order.status}).`,
      400
    );
  }
  if (!order.materialPlanSnapshot?.requirements?.length) {
    throw new AppError(
      'Order has no saved materialPlanSnapshot. Confirm the order with valid recipes first.',
      400
    );
  }
}

/**
 * Validates that an entity belongs to the expected cluster.
 */
export function validateCrossClusterMatch(entityClusterId, targetClusterId, label = 'Resource') {
  if (!entityClusterId || !targetClusterId) {
    throw new AppError(`${label} cluster reference is missing.`, 400);
  }
  if (entityClusterId.toString() !== targetClusterId.toString()) {
    throw new AppError(
      `${label} belongs to a different cluster and cannot be assigned here.`,
      403
    );
  }
}

/**
 * Prevents overproduction across ORIGINAL batches for a plan item.
 */
export function validateNoOverproduction({
  targetQuantity,
  existingPlannedQuantity = 0,
  newBatchQuantity,
  batchType = 'ORIGINAL',
}) {
  validatePositiveInteger(newBatchQuantity, 'plannedQuantity');

  if (batchType === 'ORIGINAL') {
    const projectedTotal = existingPlannedQuantity + newBatchQuantity;
    if (projectedTotal > targetQuantity) {
      throw new AppError(
        `Overproduction prevented: planned total (${projectedTotal}) exceeds target quantity (${targetQuantity}).`,
        400
      );
    }
  }
}

/**
 * Validates parent-child relationship rules for ORIGINAL, REWORK, and REPLACEMENT batches.
 */
export function validateBatchParentRelationship({
  batchType = 'ORIGINAL',
  parentBatchId,
  parentBatchDoc,
  productionPlanId,
  productId,
}) {
  if (batchType === 'ORIGINAL') {
    if (parentBatchId) {
      throw new AppError('ORIGINAL batches cannot reference a parentBatch.', 400);
    }
    return;
  }

  if (!parentBatchId) {
    throw new AppError(`${batchType} batches require a valid parentBatch reference.`, 400);
  }
  validateObjectId(String(parentBatchId), 'parentBatch ID');

  if (!parentBatchDoc) {
    throw new AppError('Referenced parentBatch not found.', 404);
  }
  if (parentBatchDoc.productionPlan.toString() !== productionPlanId.toString()) {
    throw new AppError('parentBatch must belong to the same ProductionPlan.', 400);
  }
  if (parentBatchDoc.product.toString() !== productId.toString()) {
    throw new AppError('parentBatch must be for the same Product.', 400);
  }
  if ((parentBatchDoc.rejectedQuantity || 0) <= 0) {
    throw new AppError(
      `${batchType} batch cannot be created because parentBatch has no rejected units.`,
      400
    );
  }
}

/**
 * Validates production progress deltas, ensuring rejected units never count as goodQuantity
 * and preventing duplicate/over-counted quantity updates.
 */
export function validateProgressAccounting({
  batch,
  goodQuantityDelta = 0,
  rejectedQuantityDelta = 0,
  reworkedQuantityDelta = 0,
}) {
  for (const [label, val] of [
    ['goodQuantityDelta', goodQuantityDelta],
    ['rejectedQuantityDelta', rejectedQuantityDelta],
    ['reworkedQuantityDelta', reworkedQuantityDelta],
  ]) {
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) {
      throw new AppError(`${label} must be a non-negative integer.`, 400);
    }
  }

  if (goodQuantityDelta === 0 && rejectedQuantityDelta === 0 && reworkedQuantityDelta === 0) {
    throw new AppError(
      'At least one of goodQuantityDelta, rejectedQuantityDelta, or reworkedQuantityDelta must be greater than 0.',
      400
    );
  }

  if (reworkedQuantityDelta > 0 && batch.batchType !== 'REWORK') {
    throw new AppError(
      'reworkedQuantityDelta can only be recorded on a REWORK batch.',
      400
    );
  }

  // Accepted good units increase goodQuantity; rejected units NEVER increase goodQuantity
  const nextGood = (batch.goodQuantity || 0) + goodQuantityDelta;
  if (nextGood > batch.plannedQuantity) {
    throw new AppError(
      `Accepted goodQuantity (${nextGood}) cannot exceed batch plannedQuantity (${batch.plannedQuantity}).`,
      400
    );
  }

  const nextReworked = (batch.reworkedQuantity || 0) + reworkedQuantityDelta;
  if (nextReworked > batch.plannedQuantity) {
    throw new AppError(
      `reworkedQuantity (${nextReworked}) cannot exceed rework batch plannedQuantity (${batch.plannedQuantity}).`,
      400
    );
  }

  return {
    nextGoodQuantity: nextGood,
    nextRejectedQuantity: (batch.rejectedQuantity || 0) + rejectedQuantityDelta,
    nextReworkedQuantity: nextReworked,
    nextRemainingQuantity: Math.max(0, batch.plannedQuantity - nextGood),
  };
}
