import { Artisan } from '../models/artisan.model.js';
import { ArtisanAttendance } from '../models/artisanAttendance.model.js';
import { Cluster } from '../models/cluster.model.js';
import { PaymentRecord, PAYMENT_STATUSES, PAYMENT_TYPES } from '../models/paymentRecord.model.js';
import { WAGE_RATE_TYPES, WageRate } from '../models/wageRate.model.js';
import { AppError } from '../utils/appError.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

function populatePayment(query) {
  return query
    .populate({ path: 'artisan', select: 'artisanCode employmentStatus', populate: { path: 'user', select: 'name email' } })
    .populate('cluster', 'clusterName clusterCode')
    .populate('wageRate', 'rateType rateAmount currency')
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
  if (typeof rateAmount !== 'number' || rateAmount < 0) {
    throw new AppError('rateAmount must be a non-negative number.', 400);
  }
  if (!effectiveFrom) throw new AppError('effectiveFrom is required.', 400);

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
    effectiveFrom: new Date(effectiveFrom),
    effectiveTo: effectiveTo ? new Date(effectiveTo) : null,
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

  if (query.cluster) { validateObjectId(query.cluster, 'cluster ID'); filter.cluster = query.cluster; }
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
  const wageRate = await WageRate.findOne({
    cluster: clusterId,
    isActive: true,
    effectiveFrom: { $lte: end },
    $and: [
      { $or: [{ effectiveTo: null }, { effectiveTo: { $gte: start } }] },
      { $or: [{ artisan: artisanId }, { artisan: null }] },
    ],
  }).sort({ artisan: -1, effectiveFrom: -1 }); // artisan-specific first

  let grossAmount = 0;
  let rateAmount = 0;
  let rateType = null;

  if (wageRate) {
    rateAmount = wageRate.rateAmount;
    rateType = wageRate.rateType;
    if (wageRate.rateType === 'DAILY') {
      grossAmount = (presentDays + halfDays * 0.5) * rateAmount;
    } else if (wageRate.rateType === 'HOURLY') {
      grossAmount = (totalNetMinutes / 60) * rateAmount;
    } else {
      grossAmount = payload?.grossAmount || 0;
    }
  } else if (payload?.grossAmount !== undefined) {
    grossAmount = Number(payload.grossAmount) || 0;
  }

  const deductions = Number(payload?.deductions || 0);
  const netAmount = Math.max(0, grossAmount - deductions);

  const record = await PaymentRecord.create({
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
    grossAmount,
    deductions,
    netAmount,
    notes: notes ? String(notes).trim() : undefined,
    status: 'PENDING',
    createdBy: requester._id,
    updatedBy: requester._id,
  });

  return populatePayment(PaymentRecord.findById(record._id));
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

  if (query.cluster) { validateObjectId(query.cluster, 'cluster ID'); filter.cluster = query.cluster; }
  if (query.artisan) { validateObjectId(query.artisan, 'artisan ID'); filter.artisan = query.artisan; }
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

  record.status = 'APPROVED';
  record.approvedBy = requester._id;
  record.approvedAt = new Date();
  record.updatedBy = requester._id;
  await record.save();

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

  record.status = 'PAID';
  record.paidAt = new Date();
  record.paidBy = requester._id;
  record.updatedBy = requester._id;
  await record.save();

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
  if (query.cluster) { validateObjectId(query.cluster, 'cluster ID'); filter.cluster = query.cluster; }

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
