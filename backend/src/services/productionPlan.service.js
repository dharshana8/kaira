import { Cluster } from '../models/cluster.model.js';
import { Order } from '../models/order.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import {
  PRODUCTION_PLAN_STATUSES,
  ProductionPlan,
} from '../models/productionPlan.model.js';
import { generateProductionPlanNumber } from '../models/productionPlanCounter.model.js';
import { AppError } from '../utils/appError.js';
import { assertValidPlanTransition } from '../utils/productionTransitions.js';
import {
  validateConfirmedOrderForPlan,
  validatePositiveInteger,
  validateProductionDateRange,
} from '../utils/productionValidation.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';
import { releaseOrderReservations } from './inventory.service.js';

function populatePlanQuery(query) {
  return query
    .populate('order', 'orderNumber status priority orderDate expectedDeliveryDate')
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role');
}

async function assertPlanClusterAccess(clusterId, requester, { write = false } = {}) {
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
 * Creates a ProductionPlan from a CONFIRMED Order without altering Order.status.
 */
export async function createProductionPlan(payload, requester) {
  const {
    order: orderId,
    plannedStartDate,
    plannedEndDate,
    priority,
    notes,
  } = payload || {};

  validateObjectId(orderId, 'order ID');
  const { start, end } = validateProductionDateRange(
    plannedStartDate,
    plannedEndDate,
    'plannedStartDate',
    'plannedEndDate'
  );

  const order = await Order.findById(orderId);
  validateConfirmedOrderForPlan(order);
  await assertPlanClusterAccess(order.cluster, requester, { write: true });

  const existingActive = await ProductionPlan.findOne({
    order: order._id,
    status: { $ne: 'CANCELLED' },
  });
  if (existingActive) {
    throw new AppError(
      `An active ProductionPlan (${existingActive.planNumber}) already exists for this order.`,
      409
    );
  }

  const planNumber = await generateProductionPlanNumber();

  const items = order.orderItems.map((item) => ({
    product: item.product,
    productNameSnapshot: item.productName,
    productCodeSnapshot: item.productCode,
    unit: item.unit,
    orderedQuantity: item.quantity,
    plannedQuantity: 0,
    goodQuantity: 0,
    rejectedQuantity: 0,
    reworkedQuantity: 0,
    remainingQuantity: item.quantity,
  }));

  const plan = await ProductionPlan.create({
    planNumber,
    order: order._id,
    cluster: order.cluster,
    priority: priority || order.priority || 'NORMAL',
    plannedStartDate: start,
    plannedEndDate: end,
    status: 'DRAFT',
    items,
    recipeSnapshotRef: order.materialPlanSnapshot?.recipeSnapshots || [],
    notes: notes ? String(notes).trim() : undefined,
    createdBy: requester._id,
    updatedBy: requester._id,
  });

  return populatePlanQuery(ProductionPlan.findById(plan._id));
}

export async function listProductionPlans(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managed.map((c) => c._id.toString());
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError('Access denied. Cannot list plans from another cluster.', 403);
      }
      filter.cluster = query.cluster;
    } else {
      filter.cluster = { $in: managed.map((c) => c._id) };
    }
  } else if (
    requester.role === 'SUPER_ADMIN' ||
    requester.role === 'FINANCE_MANAGER' ||
    requester.role === 'QUALITY_INSPECTOR'
  ) {
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      filter.cluster = query.cluster;
    }
  } else {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!PRODUCTION_PLAN_STATUSES.includes(status)) {
      throw new AppError(`Invalid status filter: ${status}`, 400);
    }
    filter.status = status;
  }
  if (query.priority) {
    filter.priority = String(query.priority).trim().toUpperCase();
  }
  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [
      { planNumber: regex },
      { 'items.productNameSnapshot': regex },
      { 'items.productCodeSnapshot': regex },
    ];
  }

  const [plans, total] = await Promise.all([
    populatePlanQuery(
      ProductionPlan.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
    ),
    ProductionPlan.countDocuments(filter),
  ]);

  return {
    plans,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function getProductionPlanById(planId, requester) {
  validateObjectId(planId, 'productionPlan ID');
  const plan = await populatePlanQuery(ProductionPlan.findById(planId));
  if (!plan) throw new AppError('ProductionPlan not found.', 404);
  await assertPlanClusterAccess(plan.cluster._id || plan.cluster, requester);
  return plan;
}

export async function updateProductionPlan(planId, payload, requester) {
  validateObjectId(planId, 'productionPlan ID');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  const plan = await ProductionPlan.findById(planId);
  if (!plan) throw new AppError('ProductionPlan not found.', 404);
  await assertPlanClusterAccess(plan.cluster, requester, { write: true });

  if (!['DRAFT', 'APPROVED', 'MATERIALS_ALLOCATED'].includes(plan.status)) {
    throw new AppError(
      `ProductionPlan in "${plan.status}" status cannot be edited.`,
      400
    );
  }

  const protectedFields = ['planNumber', 'order', 'cluster', 'status', 'items', 'createdBy'];
  for (const field of protectedFields) {
    if (payload[field] !== undefined) {
      throw new AppError(`Protected field "${field}" cannot be modified directly.`, 403);
    }
  }

  if (payload.plannedStartDate !== undefined || payload.plannedEndDate !== undefined) {
    const { start, end } = validateProductionDateRange(
      payload.plannedStartDate ?? plan.plannedStartDate,
      payload.plannedEndDate ?? plan.plannedEndDate
    );
    plan.plannedStartDate = start;
    plan.plannedEndDate = end;
  }

  if (payload.priority !== undefined) plan.priority = payload.priority;
  if (payload.notes !== undefined) {
    plan.notes = payload.notes ? String(payload.notes).trim() : undefined;
  }
  plan.updatedBy = requester._id;

  await plan.save();
  return populatePlanQuery(ProductionPlan.findById(plan._id));
}

// Statuses that may only be set via the dedicated QC service, never via the production route.
const QC_ONLY_PLAN_STATUSES = new Set(['QC_APPROVED']);

export async function updateProductionPlanStatus(planId, nextStatus, payload, requester) {
  validateObjectId(planId, 'productionPlan ID');
  const plan = await ProductionPlan.findById(planId);
  if (!plan) throw new AppError('ProductionPlan not found.', 404);

  await assertPlanClusterAccess(plan.cluster, requester, { write: true });

  const normalized = String(nextStatus || '').trim().toUpperCase();
  if (QC_ONLY_PLAN_STATUSES.has(normalized)) {
    throw new AppError(
      `Status "${normalized}" can only be set via the Quality Control service.`,
      403
    );
  }

  assertValidPlanTransition(plan.status, nextStatus);

  if (normalized === 'CANCELLED') {
    const activeWorkBatches = await ProductionBatch.countDocuments({
      productionPlan: plan._id,
      status: { $in: ['IN_PROGRESS', 'PRODUCTION_COMPLETED', 'QC_PENDING', 'QC_APPROVED'] },
    });
    if (activeWorkBatches > 0) {
      throw new AppError(
        'Cannot cancel ProductionPlan while batches are IN_PROGRESS or completed.',
        400
      );
    }

    await ProductionBatch.updateMany(
      { productionPlan: plan._id, status: { $in: ['PLANNED', 'READY', 'ON_HOLD'] } },
      { $set: { status: 'CANCELLED', updatedBy: requester._id } }
    );

    if (payload?.cancellationReason) {
      plan.cancellationReason = String(payload.cancellationReason).trim();
    }

    await releaseOrderReservations(plan.order.toString(), requester, { ignoreIfNone: true });
  }

  plan.status = normalized;
  plan.updatedBy = requester._id;
  await plan.save();

  return populatePlanQuery(ProductionPlan.findById(plan._id));
}

export async function reviseProductionPlanQuantity(planId, payload, requester) {
  validateObjectId(planId, 'productionPlan ID');
  const { product: productId, revisedQuantity, reason } = payload || {};

  validateObjectId(productId, 'product ID');
  validatePositiveInteger(revisedQuantity, 'revisedQuantity');
  if (!reason || typeof reason !== 'string' || !reason.trim()) {
    throw new AppError('Revision reason is required.', 400);
  }

  const plan = await ProductionPlan.findById(planId);
  if (!plan) throw new AppError('ProductionPlan not found.', 404);
  await assertPlanClusterAccess(plan.cluster, requester, { write: true });

  if (plan.status === 'CANCELLED' || plan.status === 'QC_APPROVED') {
    throw new AppError(
      `Cannot revise quantities for a plan in "${plan.status}" status.`,
      400
    );
  }

  const item = plan.items.find((i) => i.product.toString() === productId.toString());
  if (!item) {
    throw new AppError('Product not found in this ProductionPlan.', 404);
  }

  if (revisedQuantity < (item.goodQuantity || 0)) {
    throw new AppError(
      `revisedQuantity (${revisedQuantity}) cannot be less than already accepted goodQuantity (${item.goodQuantity}).`,
      400
    );
  }

  const previousQuantity = item.revisedQuantity ?? item.orderedQuantity;
  item.revisedQuantity = revisedQuantity;
  item.remainingQuantity = Math.max(0, revisedQuantity - (item.goodQuantity || 0));

  plan.quantityRevisionHistory.push({
    product: item.product,
    previousQuantity,
    newQuantity: revisedQuantity,
    reason: reason.trim(),
    approvedBy: requester._id,
    approvedAt: new Date(),
  });
  plan.updatedBy = requester._id;
  await plan.save();

  return populatePlanQuery(ProductionPlan.findById(plan._id));
}
