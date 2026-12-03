import mongoose from 'mongoose';
import { Cluster } from '../models/cluster.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import {
  PRODUCTION_PLAN_STATUSES,
  ProductionPlan,
} from '../models/productionPlan.model.js';
import { AppError } from '../utils/appError.js';
import { validateObjectId } from '../utils/validation.js';

/**
 * Generates real MongoDB aggregation-based production summary reports.
 */
export async function getProductionSummaryReport(query, requester) {
  const match = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managed.map((c) => c._id.toString());
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError('Access denied. Cannot view reports for another cluster.', 403);
      }
      match.cluster = new mongoose.Types.ObjectId(query.cluster);
    } else {
      match.cluster = { $in: managed.map((c) => c._id) };
    }
  } else if (
    requester.role === 'SUPER_ADMIN' ||
    requester.role === 'FINANCE_MANAGER' ||
    requester.role === 'QUALITY_INSPECTOR'
  ) {
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      match.cluster = new mongoose.Types.ObjectId(query.cluster);
    }
  } else {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!PRODUCTION_PLAN_STATUSES.includes(status)) {
      throw new AppError(`Invalid status filter: ${status}`, 400);
    }
    match.status = status;
  }

  if (query.startDate || query.endDate) {
    const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
    match.createdAt = {};
    if (query.startDate) {
      const rawStart = String(query.startDate).trim();
      const start = new Date(rawStart);
      if (Number.isNaN(start.getTime())) throw new AppError('Invalid startDate format.', 400);
      if (DATE_ONLY_REGEX.test(rawStart)) start.setUTCHours(0, 0, 0, 0);
      match.createdAt.$gte = start;
    }
    if (query.endDate) {
      const rawEnd = String(query.endDate).trim();
      const end = new Date(rawEnd);
      if (Number.isNaN(end.getTime())) throw new AppError('Invalid endDate format.', 400);
      if (DATE_ONLY_REGEX.test(rawEnd)) end.setUTCHours(23, 59, 59, 999);
      match.createdAt.$lte = end;
    }
  }

  const [plansByStatusAgg, itemTotalsAgg, batchesByStatusAgg] = await Promise.all([
    ProductionPlan.aggregate([
      { $match: match },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    ProductionPlan.aggregate([
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: null,
          totalOrderedQuantity: { $sum: '$items.orderedQuantity' },
          totalPlannedQuantity: { $sum: '$items.plannedQuantity' },
          totalGoodQuantity: { $sum: '$items.goodQuantity' },
          totalRejectedQuantity: { $sum: '$items.rejectedQuantity' },
          totalReworkedQuantity: { $sum: '$items.reworkedQuantity' },
          totalRemainingQuantity: { $sum: '$items.remainingQuantity' },
        },
      },
    ]),
    ProductionBatch.aggregate([
      { $match: match.cluster ? { cluster: match.cluster } : {} },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const plansByStatus = {};
  let totalPlans = 0;
  for (const row of plansByStatusAgg) {
    plansByStatus[row._id] = row.count;
    totalPlans += row.count;
  }

  const batchesByStatus = {};
  for (const row of batchesByStatusAgg) {
    batchesByStatus[row._id] = row.count;
  }

  const totals = itemTotalsAgg[0]
    ? {
        totalOrderedQuantity: itemTotalsAgg[0].totalOrderedQuantity,
        totalPlannedQuantity: itemTotalsAgg[0].totalPlannedQuantity,
        totalGoodQuantity: itemTotalsAgg[0].totalGoodQuantity,
        totalRejectedQuantity: itemTotalsAgg[0].totalRejectedQuantity,
        totalReworkedQuantity: itemTotalsAgg[0].totalReworkedQuantity,
        totalRemainingQuantity: itemTotalsAgg[0].totalRemainingQuantity,
      }
    : {
        totalOrderedQuantity: 0,
        totalPlannedQuantity: 0,
        totalGoodQuantity: 0,
        totalRejectedQuantity: 0,
        totalReworkedQuantity: 0,
        totalRemainingQuantity: 0,
      };

  return {
    totalPlans,
    plansByStatus,
    batchesByStatus,
    totals,
  };
}
