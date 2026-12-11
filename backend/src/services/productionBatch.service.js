import { Artisan } from '../models/artisan.model.js';
import { ArtisanAssignment } from '../models/artisanAssignment.model.js';
import { Cluster } from '../models/cluster.model.js';
import { Order } from '../models/order.model.js';
import { BATCH_TYPES, ProductionBatch } from '../models/productionBatch.model.js';
import { ProductionPlan } from '../models/productionPlan.model.js';
import { generateProductionBatchNumber } from '../models/productionPlanCounter.model.js';
import { AppError } from '../utils/appError.js';
import { assertValidBatchTransition } from '../utils/productionTransitions.js';
import {
  validateBatchParentRelationship,
  validateNoOverproduction,
  validateProductionDateRange,
} from '../utils/productionValidation.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';
import { allocateBatchMaterials } from './productionInventory.service.js';

function populateBatchQuery(query) {
  return query
    .populate('productionPlan', 'planNumber status')
    .populate('order', 'orderNumber status')
    .populate('cluster', 'clusterName clusterCode')
    .populate('product', 'productName productCode unit')
    .populate('parentBatch', 'batchNumber batchType rejectedQuantity status')
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role');
}

async function assertBatchClusterAccess(clusterId, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (!write && (requester.role === 'FINANCE_MANAGER' || requester.role === 'QUALITY_INSPECTOR')) {
    return;
  }
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
    return;
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

/**
 * Creates a STANDARD/ORIGINAL, REWORK, or REPLACEMENT ProductionBatch.
 */
export async function createProductionBatch(payload, requester) {
  const {
    productionPlan: planId,
    product: productId,
    batchType: rawBatchType = 'ORIGINAL',
    parentBatch: parentBatchId,
    plannedQuantity,
    scheduledStartDate,
    scheduledEndDate,
    materialAllocations,
    notes,
  } = payload || {};

  validateObjectId(planId, 'productionPlan ID');
  validateObjectId(productId, 'product ID');

  const batchType = String(rawBatchType).trim().toUpperCase();
  if (!BATCH_TYPES.includes(batchType)) {
    throw new AppError(
      `Invalid batchType "${rawBatchType}". Allowed: ${BATCH_TYPES.join(', ')}.`,
      400
    );
  }

  const { start, end } = validateProductionDateRange(
    scheduledStartDate,
    scheduledEndDate,
    'scheduledStartDate',
    'scheduledEndDate'
  );

  const plan = await ProductionPlan.findById(planId);
  if (!plan) throw new AppError('ProductionPlan not found.', 404);

  await assertBatchClusterAccess(plan.cluster, requester, { write: true });

  if (plan.status === 'CANCELLED' || plan.status === 'QC_APPROVED') {
    throw new AppError(
      `Cannot create batches for a ProductionPlan in "${plan.status}" status.`,
      400
    );
  }

  const planItem = plan.items.find((i) => i.product.toString() === productId.toString());
  if (!planItem) {
    throw new AppError('Product does not belong to this ProductionPlan.', 404);
  }

  let parentBatchDoc = null;
  if (parentBatchId) {
    validateObjectId(parentBatchId, 'parentBatch ID');
    parentBatchDoc = await ProductionBatch.findById(parentBatchId);
  }

  validateBatchParentRelationship({
    batchType,
    parentBatchId,
    parentBatchDoc,
    productionPlanId: plan._id,
    productId: planItem.product,
  });

  const targetQuantity = planItem.revisedQuantity ?? planItem.orderedQuantity;
  const existingOriginalBatches = await ProductionBatch.find({
    productionPlan: plan._id,
    product: planItem.product,
    batchType: 'ORIGINAL',
    status: { $ne: 'CANCELLED' },
  }).select('plannedQuantity');

  const existingPlanned = existingOriginalBatches.reduce(
    (sum, b) => sum + b.plannedQuantity,
    0
  );

  validateNoOverproduction({
    targetQuantity,
    existingPlannedQuantity: existingPlanned,
    newBatchQuantity: plannedQuantity,
    batchType,
  });

  const batchNumber = await generateProductionBatchNumber();

  const batch = await ProductionBatch.create({
    batchNumber,
    batchType,
    parentBatch: parentBatchDoc ? parentBatchDoc._id : null,
    productionPlan: plan._id,
    order: plan.order,
    cluster: plan.cluster,
    product: planItem.product,
    unit: planItem.unit,
    plannedQuantity,
    remainingQuantity: plannedQuantity,
    scheduledStartDate: start,
    scheduledEndDate: end,
    status: 'PLANNED',
    notes: notes ? String(notes).trim() : undefined,
    createdBy: requester._id,
    updatedBy: requester._id,
  });

  if (batchType === 'ORIGINAL') {
    planItem.plannedQuantity = existingPlanned + plannedQuantity;
    plan.updatedBy = requester._id;
    await plan.save();
  }

  if (Array.isArray(materialAllocations) && materialAllocations.length > 0) {
    await allocateBatchMaterials(batch._id.toString(), materialAllocations, requester);
  }

  return populateBatchQuery(ProductionBatch.findById(batch._id));
}

export async function listProductionBatches(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};
  let managedClusterIds = null;

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan) throw new AppError('Artisan profile not found.', 403);
    const assignments = await ArtisanAssignment.find({ artisan: artisan._id }).select(
      'productionBatch'
    );
    filter._id = { $in: assignments.map((a) => a.productionBatch) };
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    managedClusterIds = managed.map((cluster) => cluster._id.toString());
    filter.cluster = { $in: managed.map((c) => c._id) };
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'FINANCE_MANAGER' &&
    requester.role !== 'QUALITY_INSPECTOR'
  ) {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    if (managedClusterIds && !managedClusterIds.includes(String(query.cluster))) {
      throw new AppError('Access denied. Cannot list batches from another cluster.', 403);
    }
    filter.cluster = query.cluster;
  }

  if (query.productionPlan) {
    validateObjectId(query.productionPlan, 'productionPlan ID');
    filter.productionPlan = query.productionPlan;
  }
  if (query.status) {
    filter.status = String(query.status).trim().toUpperCase();
  }

  const [batches, total] = await Promise.all([
    populateBatchQuery(
      ProductionBatch.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
    ),
    ProductionBatch.countDocuments(filter),
  ]);

  return {
    batches,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function getProductionBatchById(batchId, requester) {
  validateObjectId(batchId, 'productionBatch ID');
  const batch = await populateBatchQuery(ProductionBatch.findById(batchId));
  if (!batch) throw new AppError('ProductionBatch not found.', 404);

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan) throw new AppError('Artisan profile not found.', 403);
    const assigned = await ArtisanAssignment.findOne({
      productionBatch: batch._id,
      artisan: artisan._id,
    }).select('_id');
    if (!assigned) {
      throw new AppError('Access denied. You are not assigned to this batch.', 403);
    }
  } else {
    await assertBatchClusterAccess(batch.cluster._id || batch.cluster, requester);
  }

  return batch;
}

export async function updateProductionBatch(batchId, payload, requester) {
  validateObjectId(batchId, 'productionBatch ID');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  const batch = await ProductionBatch.findById(batchId);
  if (!batch) throw new AppError('ProductionBatch not found.', 404);
  await assertBatchClusterAccess(batch.cluster, requester, { write: true });

  if (batch.status !== 'PLANNED' && batch.status !== 'READY') {
    throw new AppError(
      `ProductionBatch in "${batch.status}" status cannot be edited.`,
      400
    );
  }

  if (payload.scheduledStartDate !== undefined || payload.scheduledEndDate !== undefined) {
    const { start, end } = validateProductionDateRange(
      payload.scheduledStartDate ?? batch.scheduledStartDate,
      payload.scheduledEndDate ?? batch.scheduledEndDate,
      'scheduledStartDate',
      'scheduledEndDate'
    );
    batch.scheduledStartDate = start;
    batch.scheduledEndDate = end;
  }
  if (payload.notes !== undefined) {
    batch.notes = payload.notes ? String(payload.notes).trim() : undefined;
  }
  batch.updatedBy = requester._id;
  await batch.save();

  return populateBatchQuery(ProductionBatch.findById(batch._id));
}

/**
 * Transitions batch status and synchronizes ProductionPlan & Order lifecycle
 * while respecting the QC_PENDING gate (never auto-completing Order).
 */
// Statuses that may only be set via the dedicated QC service, never via the production route.
const QC_ONLY_BATCH_STATUSES = new Set(['QC_APPROVED', 'REWORK_REQUIRED']);

export async function updateProductionBatchStatus(batchId, nextStatus, requester) {
  validateObjectId(batchId, 'productionBatch ID');
  const batch = await ProductionBatch.findById(batchId);
  if (!batch) throw new AppError('ProductionBatch not found.', 404);

  await assertBatchClusterAccess(batch.cluster, requester, { write: true });

  const normalized = String(nextStatus || '').trim().toUpperCase();
  if (QC_ONLY_BATCH_STATUSES.has(normalized)) {
    throw new AppError(
      `Status "${normalized}" can only be set via the Quality Control service.`,
      403
    );
  }

  assertValidBatchTransition(batch.status, nextStatus);

  const plan = await ProductionPlan.findById(batch.productionPlan);
  if (!plan) throw new AppError('Associated ProductionPlan not found.', 404);

  if (normalized === 'IN_PROGRESS') {
    if (!batch.actualStartDate) batch.actualStartDate = new Date();
    if (['DRAFT', 'APPROVED', 'MATERIALS_ALLOCATED'].includes(plan.status)) {
      plan.status = 'IN_PROGRESS';
      if (!plan.actualStartDate) plan.actualStartDate = new Date();
      plan.updatedBy = requester._id;
      await plan.save();
    }

    const order = await Order.findById(batch.order);
    if (order && order.status === 'CONFIRMED') {
      order.status = 'PROCESSING';
      order.updatedBy = requester._id;
      await order.save();
    }
  }

  if (normalized === 'PRODUCTION_COMPLETED') {
    batch.actualEndDate = new Date();
  }

  if (normalized === 'CANCELLED' && batch.batchType === 'ORIGINAL') {
    const planItem = plan.items.find(
      (i) => i.product.toString() === batch.product.toString()
    );
    if (planItem) {
      planItem.plannedQuantity = Math.max(
        0,
        (planItem.plannedQuantity || 0) - batch.plannedQuantity
      );
      plan.updatedBy = requester._id;
      await plan.save();
    }
  }

  batch.status = normalized;
  batch.updatedBy = requester._id;
  await batch.save();

  // When all non-cancelled batches reach QC_PENDING and plan items are fulfilled,
  // move ProductionPlan to QC_PENDING (Order stays PROCESSING until Milestone 10).
  if (normalized === 'QC_PENDING') {
    const remainingNonQcBatches = await ProductionBatch.countDocuments({
      productionPlan: plan._id,
      status: { $nin: ['QC_PENDING', 'QC_APPROVED', 'CANCELLED'] },
    });
    const allItemsFulfilled = plan.items.every((i) => i.remainingQuantity === 0);

    if (remainingNonQcBatches === 0 && allItemsFulfilled && plan.status === 'IN_PROGRESS') {
      plan.status = 'QC_PENDING';
      plan.actualEndDate = new Date();
      plan.updatedBy = requester._id;
      await plan.save();
    }
  }

  return populateBatchQuery(ProductionBatch.findById(batch._id));
}
