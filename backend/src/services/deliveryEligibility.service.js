/**
 * Delivery Eligibility Service
 *
 * A batch/plan is delivery-eligible only when:
 * - Its QC decision is APPROVED (batch.status === 'QC_APPROVED')
 * - It has NOT been rejected without subsequent approval
 * - acceptedQuantity > 0 (at least some quantity cleared QC)
 *
 * Order delivery eligibility is derived from actual QC results, never from
 * order completion status alone.
 */
import { Cluster } from '../models/cluster.model.js';
import { Order } from '../models/order.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { ProductionPlan } from '../models/productionPlan.model.js';
import { QCInspection } from '../models/qcInspection.model.js';
import { AppError } from '../utils/appError.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

async function assertEligibilityAccess(clusterId, requester) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (requester.role === 'FINANCE_MANAGER' || requester.role === 'QUALITY_INSPECTOR') return;
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
    return;
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

/**
 * Returns the delivery eligibility status for a single order,
 * derived from actual QC batch results.
 */
export async function getOrderDeliveryEligibility(orderId, requester) {
  validateObjectId(orderId, 'order ID');

  const order = await Order.findById(orderId)
    .populate('cluster', 'clusterName clusterCode')
    .populate('customer', 'customerName');
  if (!order) throw new AppError('Order not found.', 404);

  await assertEligibilityAccess(order.cluster._id || order.cluster, requester);

  // Get active production plan for this order
  const plan = await ProductionPlan.findOne({
    order: order._id,
    status: { $ne: 'CANCELLED' },
  }).select('status items cluster');

  if (!plan) {
    return {
      orderId: order._id,
      orderNumber: order.orderNumber,
      orderStatus: order.status,
      deliveryEligible: false,
      reason: 'No active production plan found for this order.',
      qcSummary: null,
      approvedQuantities: [],
    };
  }

  // Get all batches for this plan
  const batches = await ProductionBatch.find({
    productionPlan: plan._id,
    status: { $ne: 'CANCELLED' },
  }).select('status goodQuantity rejectedQuantity product plannedQuantity batchType');

  if (!batches.length) {
    return {
      orderId: order._id,
      orderNumber: order.orderNumber,
      orderStatus: order.status,
      deliveryEligible: false,
      reason: 'No production batches found.',
      qcSummary: null,
      approvedQuantities: [],
    };
  }

  const approvedBatches = batches.filter((b) => b.status === 'QC_APPROVED');
  const pendingBatches = batches.filter((b) =>
    ['QC_PENDING', 'IN_PROGRESS', 'READY', 'PLANNED', 'PRODUCTION_COMPLETED', 'ON_HOLD'].includes(
      b.status
    )
  );
  const rejectedBatches = batches.filter((b) => b.status === 'REWORK_REQUIRED');

  // Get the latest QC inspection for each batch
  const batchIds = batches.map((b) => b._id);
  const latestInspections = await QCInspection.aggregate([
    { $match: { productionBatch: { $in: batchIds } } },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: '$productionBatch',
        latestDecision: { $first: '$decision' },
        acceptedQuantity: { $first: '$acceptedQuantity' },
        rejectedQuantity: { $first: '$rejectedQuantity' },
        inspectionDate: { $first: '$inspectionDate' },
      },
    },
  ]);

  // Build a map of batchId → latest inspection
  const inspectionMap = {};
  for (const insp of latestInspections) {
    inspectionMap[insp._id.toString()] = insp;
  }

  // Per-product approved quantity totals (from QC-approved batches)
  const approvedQuantities = [];
  const productMap = {};
  for (const batch of approvedBatches) {
    const pid = batch.product.toString();
    const insp = inspectionMap[batch._id.toString()];
    // Use actual accepted quantity from latest inspection if available, else batch goodQuantity
    const qty = insp?.acceptedQuantity ?? batch.goodQuantity;
    if (!productMap[pid]) {
      productMap[pid] = {
        product: batch.product,
        approvedQuantity: 0,
        totalOrderedQuantity: 0,
      };
    }
    productMap[pid].approvedQuantity += qty;
  }

  // Add ordered quantities from plan items
  for (const item of plan.items) {
    const pid = item.product.toString();
    if (productMap[pid]) {
      productMap[pid].totalOrderedQuantity = item.revisedQuantity ?? item.orderedQuantity;
    }
  }

  for (const val of Object.values(productMap)) {
    approvedQuantities.push(val);
  }

  const hasRejectedWithoutApproval = rejectedBatches.length > 0;
  const hasUncompletedBatches = pendingBatches.length > 0;
  const allBatchesApproved = approvedBatches.length === batches.length;
  const planQcApproved = plan.status === 'QC_APPROVED';

  let deliveryEligible = false;
  let reason = '';

  if (hasRejectedWithoutApproval) {
    reason = `${rejectedBatches.length} batch(es) require rework and have not been re-approved.`;
  } else if (hasUncompletedBatches) {
    reason = `${pendingBatches.length} batch(es) have not completed QC.`;
  } else if (!allBatchesApproved) {
    reason = 'Not all production batches are QC-approved.';
  } else if (!planQcApproved) {
    reason = 'Production plan has not received final QC approval.';
  } else {
    deliveryEligible = true;
    reason = 'All production batches and plan are QC-approved.';
  }

  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    orderStatus: order.status,
    planStatus: plan.status,
    deliveryEligible,
    reason,
    qcSummary: {
      totalBatches: batches.length,
      approvedBatches: approvedBatches.length,
      pendingBatches: pendingBatches.length,
      rejectedBatches: rejectedBatches.length,
    },
    approvedQuantities,
  };
}

/**
 * Lists all orders with their delivery eligibility status.
 */
export async function listOrdersWithDeliveryEligibility(query, requester) {
  const { page, limit, skip } = parsePagination(query);

  const orderFilter = {};
  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    orderFilter.cluster = { $in: managed.map((c) => c._id) };
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'FINANCE_MANAGER' &&
    requester.role !== 'QUALITY_INSPECTOR'
  ) {
    throw new AppError('Access denied.', 403);
  }

  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    await assertEligibilityAccess(query.cluster, requester);
    orderFilter.cluster = query.cluster;
  }

  // Only orders that could be eligible (PROCESSING or COMPLETED)
  orderFilter.status = { $in: ['PROCESSING', 'COMPLETED'] };

  if (query.status) {
    const s = String(query.status).trim().toUpperCase();
    orderFilter.status = s;
  }

  const orders = await Order.find(orderFilter)
    .select('orderNumber status cluster customer')
    .populate('cluster', 'clusterName clusterCode')
    .populate('customer', 'customerName')
    .sort({ updatedAt: -1 })
    .skip(skip)
    .limit(limit);

  const total = await Order.countDocuments(orderFilter);

  // Get QC-approved plans for these orders
  const orderIds = orders.map((o) => o._id);
  const plans = await ProductionPlan.find({
    order: { $in: orderIds },
    status: { $ne: 'CANCELLED' },
  }).select('order status');
  const planMap = {};
  for (const p of plans) {
    planMap[p.order.toString()] = p;
  }

  // Get batch stats per plan
  const planIds = plans.map((p) => p._id);
  const batchStats = await ProductionBatch.aggregate([
    { $match: { productionPlan: { $in: planIds }, status: { $ne: 'CANCELLED' } } },
    {
      $group: {
        _id: '$productionPlan',
        total: { $sum: 1 },
        approved: {
          $sum: { $cond: [{ $eq: ['$status', 'QC_APPROVED'] }, 1, 0] },
        },
        rework: {
          $sum: { $cond: [{ $eq: ['$status', 'REWORK_REQUIRED'] }, 1, 0] },
        },
      },
    },
  ]);
  const batchStatMap = {};
  for (const stat of batchStats) {
    batchStatMap[stat._id.toString()] = stat;
  }

  const results = orders.map((order) => {
    const plan = planMap[order._id.toString()];
    if (!plan) {
      return {
        orderId: order._id,
        orderNumber: order.orderNumber,
        orderStatus: order.status,
        deliveryEligible: false,
        reason: 'No active production plan.',
      };
    }

    const stat = batchStatMap[plan._id.toString()];
    const eligible = plan.status === 'QC_APPROVED' && stat && stat.rework === 0 && stat.total === stat.approved;
    return {
      orderId: order._id,
      orderNumber: order.orderNumber,
      orderStatus: order.status,
      planStatus: plan.status,
      deliveryEligible: eligible,
      qcSummary: stat
        ? { totalBatches: stat.total, approvedBatches: stat.approved, rejectedBatches: stat.rework }
        : null,
    };
  });

  return {
    results,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}
