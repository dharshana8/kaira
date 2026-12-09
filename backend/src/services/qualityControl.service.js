import { Cluster } from '../models/cluster.model.js';
import { Order } from '../models/order.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { ProductionPlan } from '../models/productionPlan.model.js';
import { AppError } from '../utils/appError.js';
import { assertValidBatchTransition, assertValidPlanTransition } from '../utils/productionTransitions.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

function populateBatch(query) {
  return query
    .populate('productionPlan', 'planNumber status')
    .populate('order', 'orderNumber status')
    .populate('cluster', 'clusterName clusterCode')
    .populate('product', 'productName productCode unit')
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role');
}

function populatePlan(query) {
  return query
    .populate('order', 'orderNumber status priority')
    .populate('cluster', 'clusterName clusterCode')
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role');
}

async function assertQcAccess(clusterId, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (!write && requester.role === 'FINANCE_MANAGER') return;
  if (!write && requester.role === 'QUALITY_INSPECTOR') return;
  if (write && requester.role === 'QUALITY_INSPECTOR') return;
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
    return;
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

export async function listQcQueue(query, requester) {
  const { page, limit, skip } = parsePagination(query);

  const batchFilter = { status: 'QC_PENDING' };
  const planFilter = { status: 'QC_PENDING' };

  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    const ids = managed.map((c) => c._id);
    batchFilter.cluster = { $in: ids };
    planFilter.cluster = { $in: ids };
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'QUALITY_INSPECTOR' &&
    requester.role !== 'FINANCE_MANAGER'
  ) {
    throw new AppError('Access denied.', 403);
  }

  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    await assertQcAccess(query.cluster, requester);
    batchFilter.cluster = query.cluster;
    planFilter.cluster = query.cluster;
  }

  const [batches, plans, batchTotal, planTotal] = await Promise.all([
    populateBatch(ProductionBatch.find(batchFilter).sort({ updatedAt: -1 }).skip(skip).limit(limit)),
    populatePlan(ProductionPlan.find(planFilter).sort({ updatedAt: -1 }).skip(skip).limit(limit)),
    ProductionBatch.countDocuments(batchFilter),
    ProductionPlan.countDocuments(planFilter),
  ]);

  return {
    batches,
    plans,
    pagination: {
      page,
      limit,
      batchTotal,
      planTotal,
      totalPages: Math.ceil(Math.max(batchTotal, planTotal) / limit) || 1,
    },
  };
}

export async function approveBatch(batchId, payload, requester) {
  validateObjectId(batchId, 'batch ID');
  const batch = await ProductionBatch.findById(batchId);
  if (!batch) throw new AppError('ProductionBatch not found.', 404);

  await assertQcAccess(batch.cluster, requester, { write: true });
  assertValidBatchTransition(batch.status, 'QC_APPROVED');

  if (payload?.notes) batch.notes = String(payload.notes).trim();
  batch.status = 'QC_APPROVED';
  batch.updatedBy = requester._id;
  await batch.save();

  // If all non-cancelled batches for this plan are QC_APPROVED, approve the plan too
  const plan = await ProductionPlan.findById(batch.productionPlan);
  if (plan && plan.status === 'QC_PENDING') {
    const nonApproved = await ProductionBatch.countDocuments({
      productionPlan: plan._id,
      status: { $nin: ['QC_APPROVED', 'CANCELLED'] },
    });
    if (nonApproved === 0) {
      plan.status = 'QC_APPROVED';
      plan.updatedBy = requester._id;
      await plan.save();

      // Complete the order
      const order = await Order.findById(batch.order);
      if (order && order.status === 'PROCESSING') {
        order.status = 'COMPLETED';
        order.updatedBy = requester._id;
        await order.save();
      }
    }
  }

  return populateBatch(ProductionBatch.findById(batch._id));
}

export async function rejectBatch(batchId, payload, requester) {
  validateObjectId(batchId, 'batch ID');
  const batch = await ProductionBatch.findById(batchId);
  if (!batch) throw new AppError('ProductionBatch not found.', 404);

  await assertQcAccess(batch.cluster, requester, { write: true });
  assertValidBatchTransition(batch.status, 'REWORK_REQUIRED');

  if (payload?.notes) batch.notes = String(payload.notes).trim();
  batch.status = 'REWORK_REQUIRED';
  batch.updatedBy = requester._id;
  await batch.save();

  // Move plan back to IN_PROGRESS if it was QC_PENDING
  const plan = await ProductionPlan.findById(batch.productionPlan);
  if (plan && plan.status === 'QC_PENDING') {
    plan.status = 'IN_PROGRESS';
    plan.updatedBy = requester._id;
    await plan.save();
  }

  return populateBatch(ProductionBatch.findById(batch._id));
}

export async function approvePlan(planId, payload, requester) {
  validateObjectId(planId, 'plan ID');
  const plan = await ProductionPlan.findById(planId);
  if (!plan) throw new AppError('ProductionPlan not found.', 404);

  await assertQcAccess(plan.cluster, requester, { write: true });

  const nonApprovedBatches = await ProductionBatch.countDocuments({
    productionPlan: plan._id,
    status: { $nin: ['QC_APPROVED', 'CANCELLED'] },
  });
  if (nonApprovedBatches > 0) {
    throw new AppError('All production batches must be QC-approved before approving the plan.', 409);
  }
  assertValidPlanTransition(plan.status, 'QC_APPROVED');

  if (payload?.notes) plan.notes = String(payload.notes).trim();
  plan.status = 'QC_APPROVED';
  plan.updatedBy = requester._id;
  await plan.save();

  // Complete the order
  const order = await Order.findById(plan.order);
  if (order && order.status === 'PROCESSING') {
    order.status = 'COMPLETED';
    order.updatedBy = requester._id;
    await order.save();
  }

  return populatePlan(ProductionPlan.findById(plan._id));
}

export async function getQcStats(query, requester) {
  const filter = {};
  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    filter.cluster = { $in: managed.map((c) => c._id) };
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'QUALITY_INSPECTOR' &&
    requester.role !== 'FINANCE_MANAGER'
  ) {
    throw new AppError('Access denied.', 403);
  }
  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    await assertQcAccess(query.cluster, requester);
    filter.cluster = query.cluster;
  }

  const [batchPending, batchApproved, batchRework, planPending, planApproved] = await Promise.all([
    ProductionBatch.countDocuments({ ...filter, status: 'QC_PENDING' }),
    ProductionBatch.countDocuments({ ...filter, status: 'QC_APPROVED' }),
    ProductionBatch.countDocuments({ ...filter, status: 'REWORK_REQUIRED' }),
    ProductionPlan.countDocuments({ ...filter, status: 'QC_PENDING' }),
    ProductionPlan.countDocuments({ ...filter, status: 'QC_APPROVED' }),
  ]);

  return { batchPending, batchApproved, batchRework, planPending, planApproved };
}
