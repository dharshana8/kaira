import mongoose from 'mongoose';
import { Artisan } from '../models/artisan.model.js';
import { ArtisanAttendance } from '../models/artisanAttendance.model.js';
import { Cluster } from '../models/cluster.model.js';
import {
  PaymentProductionAllocation,
  PaymentRecord,
  PAYMENT_STATUSES,
  PAYMENT_TYPES,
} from '../models/paymentRecord.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { ProductionProgress } from '../models/productionProgress.model.js';
import { QCInspection } from '../models/qcInspection.model.js';
import { WAGE_RATE_TYPES, WageRate } from '../models/wageRate.model.js';
import { AppError } from '../utils/appError.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';
import { round2 } from '../utils/transaction.js';

function populatePayment(query) {
  return query
    .populate({ path: 'artisan', select: 'artisanCode employmentStatus', populate: { path: 'user', select: 'name email' } })
    .populate('cluster', 'clusterName clusterCode')
    .populate('wageRate', 'rateType rateAmount currency')
    .populate('productionAllocations.productionBatch', 'batchNumber')
    .populate('productionAllocations.qcInspection', 'inspectionNumber decision acceptedQuantity')
    .populate('productionAllocations.productionProgress', 'goodQuantityDelta createdAt')
    .populate('approvedBy', 'name email role')
    .populate('paidBy', 'name email role')
    .populate('createdBy', 'name email role');
}

async function assertPaymentAccess(clusterId, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (!write && requester.role === 'FINANCE_MANAGER') return;
  if (write && requester.role === 'FINANCE_MANAGER') return;
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
    return;
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

// ── Wage Rates ────────────────────────────────────────────────────────────────

export async function createWageRate(payload, requester) {
  const { cluster: clusterId, artisan: artisanId, rateType, rateAmount, effectiveFrom, effectiveTo, notes } = payload || {};
  validateObjectId(clusterId, 'cluster ID');

  const rateTypeNorm = String(rateType || '').trim().toUpperCase();
  if (!WAGE_RATE_TYPES.includes(rateTypeNorm)) {
    throw new AppError(`Invalid rateType. Allowed: ${WAGE_RATE_TYPES.join(', ')}.`, 400);
  }
  if (typeof rateAmount !== 'number' || !Number.isFinite(rateAmount) || rateAmount < 0) {
    throw new AppError('rateAmount must be a non-negative number.', 400);
  }
  if (!effectiveFrom) throw new AppError('effectiveFrom is required.', 400);
  const startDate = new Date(effectiveFrom);
  const endDate = effectiveTo ? new Date(effectiveTo) : null;
  if (Number.isNaN(startDate.getTime()) || (endDate && Number.isNaN(endDate.getTime()))) {
    throw new AppError('Wage rate effective dates must be valid dates.', 400);
  }
  if (endDate && endDate < startDate) {
    throw new AppError('effectiveTo cannot be before effectiveFrom.', 400);
  }

  await assertPaymentAccess(clusterId, requester, { write: true });

  if (artisanId) {
    validateObjectId(artisanId, 'artisan ID');
    const artisan = await Artisan.findById(artisanId).select('cluster');
    if (!artisan) throw new AppError('Artisan not found.', 404);
    if (String(artisan.cluster) !== String(clusterId)) {
      throw new AppError('Artisan does not belong to the selected cluster.', 403);
    }
  }

  const rate = await WageRate.create({
    cluster: clusterId,
    artisan: artisanId || null,
    rateType: rateTypeNorm,
    rateAmount,
    effectiveFrom: startDate,
    effectiveTo: endDate,
    notes: notes ? String(notes).trim() : undefined,
    createdBy: requester._id,
    updatedBy: requester._id,
  });

  return WageRate.findById(rate._id)
    .populate('cluster', 'clusterName clusterCode')
    .populate({ path: 'artisan', select: 'artisanCode', populate: { path: 'user', select: 'name' } });
}

export async function listWageRates(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    filter.cluster = { $in: managed.map((c) => c._id) };
  } else if (requester.role !== 'SUPER_ADMIN' && requester.role !== 'FINANCE_MANAGER') {
    throw new AppError('Access denied.', 403);
  }

  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    await assertPaymentAccess(query.cluster, requester);
    filter.cluster = query.cluster;
  }
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';

  const [rates, total] = await Promise.all([
    WageRate.find(filter)
      .populate('cluster', 'clusterName clusterCode')
      .populate({ path: 'artisan', select: 'artisanCode', populate: { path: 'user', select: 'name' } })
      .sort({ createdAt: -1 }).skip(skip).limit(limit),
    WageRate.countDocuments(filter),
  ]);

  return { rates, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } };
}

// ── Payment Records ───────────────────────────────────────────────────────────

export async function calculateAndCreatePayment(payload, requester) {
  const { artisan: artisanId, cluster: clusterId, periodStart, periodEnd, paymentType, notes } = payload || {};

  validateObjectId(artisanId, 'artisan ID');
  validateObjectId(clusterId, 'cluster ID');
  if (!periodStart || !periodEnd) throw new AppError('periodStart and periodEnd are required.', 400);

  const start = new Date(periodStart);
  const end = new Date(periodEnd);
  if (end < start) throw new AppError('periodEnd must be after periodStart.', 400);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new AppError('periodStart and periodEnd must be valid dates.', 400);
  }

  const typeNorm = String(paymentType || 'ATTENDANCE_WAGE').trim().toUpperCase();
  if (!PAYMENT_TYPES.includes(typeNorm)) throw new AppError(`Invalid paymentType.`, 400);

  await assertPaymentAccess(clusterId, requester, { write: true });

  const artisan = await Artisan.findById(artisanId);
  if (!artisan) throw new AppError('Artisan not found.', 404);
  if (String(artisan.cluster) !== String(clusterId)) {
    throw new AppError('Artisan does not belong to the selected cluster.', 403);
  }

  const duplicate = await PaymentRecord.exists({
    artisan: artisanId,
    cluster: clusterId,
    periodStart: start,
    periodEnd: end,
    paymentType: typeNorm,
  });
  if (duplicate) {
    throw new AppError('A payment already exists for this artisan, period, and payment type.', 409);
  }

  // Fetch attendance records for the period
  const attendanceRecords = await ArtisanAttendance.find({
    artisan: artisanId,
    attendanceDate: {
      $gte: start.toISOString().slice(0, 10),
      $lte: end.toISOString().slice(0, 10),
    },
    approvalStatus: 'APPROVED',
  });

  const presentDays = attendanceRecords.filter((r) => r.status === 'PRESENT').length;
  const halfDays = attendanceRecords.filter((r) => r.status === 'HALF_DAY').length;
  const totalNetMinutes = attendanceRecords.reduce((s, r) => s + (r.netWorkedMinutes || 0), 0);

  // Find applicable wage rate
  const wageRateFilter = {
    cluster: clusterId,
    isActive: true,
    effectiveFrom: { $lte: end },
    $and: [
      { $or: [{ effectiveTo: null }, { effectiveTo: { $gte: start } }] },
      { $or: [{ artisan: artisanId }, { artisan: null }] },
    ],
  };
  if (typeNorm === 'PIECE_RATE') wageRateFilter.rateType = 'PIECE_RATE';
  else if (typeNorm === 'ATTENDANCE_WAGE') wageRateFilter.rateType = { $in: ['DAILY', 'HOURLY'] };
  const wageRate = await WageRate.findOne(wageRateFilter)
    .sort({ artisan: -1, effectiveFrom: -1 }); // artisan-specific first

  let grossAmount = 0;
  let rateAmount = 0;
  let rateType = null;
  let productionAllocations = [];

  if (wageRate) {
    rateAmount = wageRate.rateAmount;
    rateType = wageRate.rateType;
    if (wageRate.rateType === 'DAILY') {
      grossAmount = (presentDays + halfDays * 0.5) * rateAmount;
    } else if (wageRate.rateType === 'HOURLY') {
      grossAmount = (totalNetMinutes / 60) * rateAmount;
    } else if (wageRate.rateType === 'PIECE_RATE') {
      if (typeNorm !== 'PIECE_RATE') {
        throw new AppError('A PIECE_RATE wage rate requires paymentType PIECE_RATE.', 400);
      }
      productionAllocations = await getPieceRateAllocations({
        artisanId,
        clusterId,
        start,
        end,
        rateAmount,
      });
      if (!productionAllocations.length) {
        throw new AppError('No unallocated QC-approved production quantity exists for this period.', 400);
      }
      grossAmount = round2(
        productionAllocations.reduce((total, allocation) => total + allocation.amount, 0)
      );
    }
  } else if (payload?.grossAmount !== undefined) {
    grossAmount = Number(payload.grossAmount);
    if (!Number.isFinite(grossAmount) || grossAmount < 0) {
      throw new AppError('grossAmount must be a non-negative number.', 400);
    }
  }
  if (typeNorm === 'PIECE_RATE' && !wageRate) {
    throw new AppError('An active PIECE_RATE wage rate is required to generate piece-rate payroll.', 400);
  }

  const deductions = Number(payload?.deductions || 0);
  if (!Number.isFinite(deductions) || deductions < 0) {
    throw new AppError('deductions must be a non-negative number.', 400);
  }
  grossAmount = round2(grossAmount);
  const netAmount = Math.max(0, grossAmount - deductions);

  const recordId = new PaymentRecord()._id;
  const recordPayload = {
    _id: recordId,
    artisan: artisanId,
    cluster: clusterId,
    periodStart: start,
    periodEnd: end,
    paymentType: typeNorm,
    presentDays,
    halfDays,
    totalNetMinutes,
    wageRate: wageRate?._id || null,
    rateAmount,
    rateType,
    productionAllocations,
    grossAmount,
    deductions,
    netAmount,
    notes: notes ? String(notes).trim() : undefined,
    status: 'PENDING',
    createdBy: requester._id,
    updatedBy: requester._id,
  };

  if (productionAllocations.length) {
    try {
      await PaymentProductionAllocation.insertMany(
        productionAllocations.map((allocation) => ({
          productionProgress: allocation.productionProgress,
          paymentRecord: recordId,
          quantity: allocation.quantity,
          createdBy: requester._id,
        })),
        { ordered: true }
      );
    } catch (error) {
      await PaymentProductionAllocation.deleteMany({ paymentRecord: recordId });
      if (error.code === 11000) {
        throw new AppError('One or more production quantities have already been allocated to payroll.', 409);
      }
      throw error;
    }
  }

  let record;
  try {
    record = await PaymentRecord.create(recordPayload);
  } catch (error) {
    if (productionAllocations.length) {
      await PaymentProductionAllocation.deleteMany({ paymentRecord: recordId });
    }
    if (error.code === 11000) {
      throw new AppError('A payment already exists for this artisan, period, and payment type.', 409);
    }
    throw error;
  }

  return populatePayment(PaymentRecord.findById(record._id));
}

async function getPieceRateAllocations({ artisanId, clusterId, start, end, rateAmount }) {
  const periodEnd = new Date(end);
  periodEnd.setUTCHours(23, 59, 59, 999);

  const [batches, latestInspections] = await Promise.all([
    ProductionBatch.find({ cluster: clusterId, status: 'QC_APPROVED' }).select('_id'),
    QCInspection.aggregate([
      { $match: { cluster: new mongoose.Types.ObjectId(clusterId) } },
      { $sort: { createdAt: -1, inspectionDate: -1 } },
      {
        $group: {
          _id: '$productionBatch',
          inspectionId: { $first: '$_id' },
          decision: { $first: '$decision' },
          acceptedQuantity: { $first: '$acceptedQuantity' },
        },
      },
    ]),
  ]);
  const approvedBatchIds = new Set(batches.map((batch) => String(batch._id)));
  const inspectionByBatch = new Map(
    latestInspections
      .filter((inspection) => inspection.decision === 'APPROVED' && approvedBatchIds.has(String(inspection._id)))
      .map((inspection) => [String(inspection._id), inspection])
  );
  const batchIds = [...inspectionByBatch.keys()];
  if (!batchIds.length) return [];

  const progress = await ProductionProgress.find({
    productionBatch: { $in: batchIds },
    createdAt: { $lte: periodEnd },
    goodQuantityDelta: { $gt: 0 },
  }).sort({ createdAt: 1, _id: 1 });
  const remainingByBatch = new Map(
    [...inspectionByBatch].map(([batchId, inspection]) => [batchId, inspection.acceptedQuantity])
  );
  const allocations = [];

  for (const entry of progress) {
    const batchId = String(entry.productionBatch);
    const remaining = remainingByBatch.get(batchId) || 0;
    const approvedQuantity = Math.min(entry.goodQuantityDelta, remaining);
    remainingByBatch.set(batchId, remaining - approvedQuantity);
    if (
      approvedQuantity < 1 ||
      String(entry.artisan) !== String(artisanId) ||
      entry.createdAt < start ||
      entry.createdAt > periodEnd
    ) {
      continue;
    }

    const inspection = inspectionByBatch.get(batchId);
    allocations.push({
      productionProgress: entry._id,
      productionBatch: entry.productionBatch,
      qcInspection: inspection.inspectionId,
      quantity: approvedQuantity,
      rateAmount,
      amount: round2(approvedQuantity * rateAmount),
    });
  }

  if (!allocations.length) return [];
  const claimed = await PaymentProductionAllocation.find({
    productionProgress: { $in: allocations.map((allocation) => allocation.productionProgress) },
  }).select('productionProgress');
  const claimedIds = new Set(claimed.map((allocation) => String(allocation.productionProgress)));
  if (allocations.length && allocations.every((allocation) => claimedIds.has(String(allocation.productionProgress)))) {
    throw new AppError('QC-approved production quantities have already been allocated to payroll.', 409);
  }
  return allocations.filter((allocation) => !claimedIds.has(String(allocation.productionProgress)));
}

export async function bulkGeneratePayments(payload, requester) {
  const { cluster: clusterId, artisanIds, ...paymentPayload } = payload || {};
  validateObjectId(clusterId, 'cluster ID');
  await assertPaymentAccess(clusterId, requester, { write: true });

  let artisans;
  if (artisanIds !== undefined) {
    if (!Array.isArray(artisanIds) || artisanIds.length === 0) {
      throw new AppError('artisanIds must be a non-empty array when provided.', 400);
    }
    for (const artisanId of artisanIds) validateObjectId(artisanId, 'artisan ID');
    artisans = await Artisan.find({ _id: { $in: artisanIds }, cluster: clusterId }).select('_id');
    if (artisans.length !== new Set(artisanIds.map(String)).size) {
      throw new AppError('One or more artisans were not found in the selected cluster.', 400);
    }
  } else {
    artisans = await Artisan.find({ cluster: clusterId, employmentStatus: 'ACTIVE' }).select('_id');
  }
  if (!artisans.length) throw new AppError('No active artisans found in the selected cluster.', 404);

  const results = await Promise.all(
    artisans.map(async ({ _id }) => {
      try {
        const payment = await calculateAndCreatePayment(
          { ...paymentPayload, artisan: String(_id), cluster: clusterId },
          requester
        );
        return { artisan: String(_id), success: true, payment };
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        return { artisan: String(_id), success: false, message: error.message, statusCode: error.statusCode };
      }
    })
  );
  return {
    results,
    created: results.filter((result) => result.success).length,
    failed: results.filter((result) => !result.success).length,
  };
}

export async function listPayments(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan) throw new AppError('Artisan profile not found.', 403);
    filter.artisan = artisan._id;
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    filter.cluster = { $in: managed.map((c) => c._id) };
  } else if (requester.role !== 'SUPER_ADMIN' && requester.role !== 'FINANCE_MANAGER') {
    throw new AppError('Access denied.', 403);
  }

  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    await assertPaymentAccess(query.cluster, requester);
    filter.cluster = query.cluster;
  }
  if (query.artisan) {
    validateObjectId(query.artisan, 'artisan ID');
    if (requester.role === 'ARTISAN' && String(filter.artisan) !== query.artisan) {
      throw new AppError('Access denied. You can only view your own payment records.', 403);
    }
    filter.artisan = query.artisan;
  }
  if (query.status) {
    const s = String(query.status).trim().toUpperCase();
    if (!PAYMENT_STATUSES.includes(s)) throw new AppError(`Invalid status: ${s}`, 400);
    filter.status = s;
  }

  const [payments, total] = await Promise.all([
    populatePayment(PaymentRecord.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)),
    PaymentRecord.countDocuments(filter),
  ]);

  return { payments, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } };
}

export async function approvePayment(paymentId, requester) {
  validateObjectId(paymentId, 'payment ID');
  const record = await PaymentRecord.findById(paymentId);
  if (!record) throw new AppError('PaymentRecord not found.', 404);

  await assertPaymentAccess(record.cluster, requester, { write: true });

  if (record.status !== 'PENDING') {
    throw new AppError(`Cannot approve payment in "${record.status}" status.`, 409);
  }

  const updated = await PaymentRecord.findOneAndUpdate(
    { _id: record._id, status: 'PENDING' },
    { $set: { status: 'APPROVED', approvedBy: requester._id, approvedAt: new Date(), updatedBy: requester._id } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new AppError('Payment status changed; reload and try again.', 409);

  return populatePayment(PaymentRecord.findById(record._id));
}

export async function markPaymentPaid(paymentId, requester) {
  validateObjectId(paymentId, 'payment ID');
  const record = await PaymentRecord.findById(paymentId);
  if (!record) throw new AppError('PaymentRecord not found.', 404);

  await assertPaymentAccess(record.cluster, requester, { write: true });

  if (record.status !== 'APPROVED') {
    throw new AppError(`Cannot mark as paid: payment is "${record.status}". Approve first.`, 409);
  }

  const updated = await PaymentRecord.findOneAndUpdate(
    { _id: record._id, status: 'APPROVED' },
    { $set: { status: 'PAID', paidAt: new Date(), paidBy: requester._id, updatedBy: requester._id } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new AppError('Payment status changed; reload and try again.', 409);

  return populatePayment(PaymentRecord.findById(record._id));
}

export async function cancelPayment(paymentId, requester) {
  validateObjectId(paymentId, 'payment ID');
  const record = await PaymentRecord.findById(paymentId);
  if (!record) throw new AppError('PaymentRecord not found.', 404);
  await assertPaymentAccess(record.cluster, requester, { write: true });

  const cancelled = await PaymentRecord.findOneAndUpdate(
    { _id: record._id, status: 'PENDING' },
    { $set: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: requester._id, updatedBy: requester._id } },
    { returnDocument: 'after' }
  );
  if (!cancelled) throw new AppError('Only PENDING payments can be cancelled.', 409);

  await PaymentProductionAllocation.deleteMany({ paymentRecord: record._id });
  return populatePayment(PaymentRecord.findById(record._id));
}

export async function getPaymentSummary(query, requester) {
  const filter = {};
  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    filter.cluster = { $in: managed.map((c) => c._id) };
  } else if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan) throw new AppError('Artisan profile not found.', 403);
    filter.artisan = artisan._id;
  } else if (requester.role !== 'SUPER_ADMIN' && requester.role !== 'FINANCE_MANAGER') {
    throw new AppError('Access denied.', 403);
  }
  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    await assertPaymentAccess(query.cluster, requester);
    filter.cluster = query.cluster;
  }

  const [pending, approved, paid, totalPaidAmount] = await Promise.all([
    PaymentRecord.countDocuments({ ...filter, status: 'PENDING' }),
    PaymentRecord.countDocuments({ ...filter, status: 'APPROVED' }),
    PaymentRecord.countDocuments({ ...filter, status: 'PAID' }),
    PaymentRecord.aggregate([
      { $match: { ...filter, status: 'PAID' } },
      { $group: { _id: null, total: { $sum: '$netAmount' } } },
    ]),
  ]);

  return {
    pending,
    approved,
    paid,
    totalPaidAmount: totalPaidAmount[0]?.total || 0,
  };
}

export async function exportPaymentsCsv(query, requester) {
  const filter = {};
  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan) throw new AppError('Artisan profile not found.', 403);
    filter.artisan = artisan._id;
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    filter.cluster = { $in: managed.map((cluster) => cluster._id) };
  } else if (requester.role !== 'SUPER_ADMIN' && requester.role !== 'FINANCE_MANAGER') {
    throw new AppError('Access denied.', 403);
  }

  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    await assertPaymentAccess(query.cluster, requester);
    filter.cluster = query.cluster;
  }
  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!PAYMENT_STATUSES.includes(status)) throw new AppError(`Invalid status: ${status}`, 400);
    filter.status = status;
  }

  const payments = await PaymentRecord.find(filter)
    .sort({ createdAt: -1 })
    .populate({ path: 'artisan', select: 'artisanCode', populate: { path: 'user', select: 'name' } })
    .populate('cluster', 'clusterName');
  const columns = [
    'artisan',
    'artisanCode',
    'cluster',
    'periodStart',
    'periodEnd',
    'paymentType',
    'presentDays',
    'halfDays',
    'totalNetMinutes',
    'grossAmount',
    'deductions',
    'netAmount',
    'status',
    'createdAt',
    'approvedAt',
    'paidAt',
  ];
  const escape = (value) => {
    const text = String(value ?? '');
    const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safeText.replace(/"/g, '""')}"`;
  };
  return [
    columns.join(','),
    ...payments.map((payment) =>
      [
        payment.artisan?.user?.name,
        payment.artisan?.artisanCode,
        payment.cluster?.clusterName,
        payment.periodStart?.toISOString(),
        payment.periodEnd?.toISOString(),
        payment.paymentType,
        payment.presentDays,
        payment.halfDays,
        payment.totalNetMinutes,
        payment.grossAmount,
        payment.deductions,
        payment.netAmount,
        payment.status,
        payment.createdAt?.toISOString(),
        payment.approvedAt?.toISOString(),
        payment.paidAt?.toISOString(),
      ].map(escape).join(',')
    ),
  ].join('\r\n');
}
