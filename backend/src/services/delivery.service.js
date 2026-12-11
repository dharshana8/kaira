import { Cluster } from '../models/cluster.model.js';
import { DeliveryRecord, DELIVERY_STATUSES } from '../models/deliveryRecord.model.js';
import { generateDeliveryNumber } from '../models/deliveryCounter.model.js';
import { Order } from '../models/order.model.js';
import { AppError } from '../utils/appError.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';
import { getOrderDeliveryEligibility } from './deliveryEligibility.service.js';

const WRITE_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'];
const READ_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'];

const TRANSITIONS = {
  PENDING: ['SCHEDULED', 'CANCELLED'],
  SCHEDULED: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['IN_TRANSIT', 'DELIVERED', 'FAILED'],
  IN_TRANSIT: ['DELIVERED', 'FAILED', 'CANCELLED'],
  FAILED: ['SCHEDULED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

function validDate(value, label) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AppError(`${label} must be a valid date.`, 400);
  return date;
}

function addHistory(record, requester, action, status, notes, reason) {
  record.history.push({
    status,
    action,
    notes: notes ? String(notes).trim() : undefined,
    reason: reason ? String(reason).trim() : undefined,
    changedAt: new Date(),
    changedBy: requester._id,
  });
}

async function saveDeliveryRecord(record) {
  try {
    await record.save();
  } catch (error) {
    if (error.name === 'VersionError') {
      throw new AppError('Delivery was updated by another request. Reload and retry.', 409);
    }
    throw error;
  }
}

async function assertDeliveryAccess(clusterId, requester, write = false) {
  const allowedRoles = write ? WRITE_ROLES : READ_ROLES;
  if (!allowedRoles.includes(requester.role)) {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }
  if (requester.role === 'SUPER_ADMIN') return;
  if (requester.role === 'FINANCE_MANAGER') return;
  if (requester.role === 'QUALITY_INSPECTOR' && !write) return;
  const cluster = await Cluster.findById(clusterId);
  if (!cluster) throw new AppError('Cluster not found.', 404);
  assertClusterAccess(cluster, requester);
}

function populateDelivery(query) {
  return query
    .populate('order', 'orderNumber status cluster customer grandTotal')
    .populate('cluster', 'clusterName clusterCode')
    .populate('customer', 'customerName phoneNumber')
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role')
    .populate('history.changedBy', 'name email role');
}

export async function createDelivery(payload, requester) {
  if (!WRITE_ROLES.includes(requester.role)) throw new AppError('Access denied. Insufficient permissions.', 403);
  const orderId = payload?.orderId || payload?.order;
  validateObjectId(orderId, 'order ID');
  const order = await Order.findById(orderId).select('cluster customer status');
  if (!order) throw new AppError('Order not found.', 404);

  await assertDeliveryAccess(order.cluster, requester, true);
  const eligibility = await getOrderDeliveryEligibility(orderId, requester);
  if (!eligibility.deliveryEligible) {
    throw new AppError(`Order is not QC delivery-eligible. ${eligibility.reason}`, 409);
  }
  const duplicate = await DeliveryRecord.exists({ order: order._id });
  if (duplicate) throw new AppError('A delivery record already exists for this order.', 409);

  const record = await DeliveryRecord.create({
    deliveryNumber: await generateDeliveryNumber(),
    order: order._id,
    cluster: order.cluster,
    customer: order.customer,
    status: 'PENDING',
    shippingAddress: payload?.shippingAddress ? String(payload.shippingAddress).trim() : undefined,
    notes: payload?.notes ? String(payload.notes).trim() : undefined,
    createdBy: requester._id,
    updatedBy: requester._id,
  });
  addHistory(record, requester, 'CREATED', 'PENDING', payload?.notes);
  await saveDeliveryRecord(record);
  return populateDelivery(DeliveryRecord.findById(record._id));
}

export async function listDeliveries(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};
  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    filter.cluster = { $in: managed.map((c) => c._id) };
  } else if (!READ_ROLES.includes(requester.role)) {
    throw new AppError('Access denied.', 403);
  }
  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    if (filter.cluster) {
      const allowed = filter.cluster.$in.map((id) => id.toString());
      if (!allowed.includes(query.cluster)) throw new AppError('Access denied. You are not authorized to access this cluster.', 403);
    }
    filter.cluster = query.cluster;
  }
  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!DELIVERY_STATUSES.includes(status)) throw new AppError(`Invalid status: ${status}`, 400);
    filter.status = status;
  }
  if (query.order) {
    validateObjectId(query.order, 'order ID');
    filter.order = query.order;
  }
  const [deliveries, total] = await Promise.all([
    populateDelivery(DeliveryRecord.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)),
    DeliveryRecord.countDocuments(filter),
  ]);
  return { deliveries, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } };
}

export async function getDelivery(deliveryId, requester) {
  validateObjectId(deliveryId, 'delivery ID');
  const record = await DeliveryRecord.findById(deliveryId);
  if (!record) throw new AppError('Delivery record not found.', 404);
  await assertDeliveryAccess(record.cluster, requester, false);
  return populateDelivery(DeliveryRecord.findById(record._id));
}

export async function assignDeliveryDetails(deliveryId, payload, requester) {
  validateObjectId(deliveryId, 'delivery ID');
  const record = await DeliveryRecord.findById(deliveryId);
  if (!record) throw new AppError('Delivery record not found.', 404);
  await assertDeliveryAccess(record.cluster, requester, true);
  if (['DELIVERED', 'CANCELLED'].includes(record.status)) {
    throw new AppError(`Cannot update delivery details in "${record.status}" status.`, 409);
  }
  const carrier = payload?.carrierName ?? payload?.carrier;
  const tracking = payload?.trackingNumber ?? payload?.tracking;
  if (carrier !== undefined) record.carrier = record.carrierName = String(carrier).trim();
  if (tracking !== undefined) record.trackingNumber = String(tracking).trim();
  if (payload?.scheduledDeliveryDate !== undefined || payload?.scheduledDate !== undefined) {
    record.scheduledDeliveryDate = validDate(payload.scheduledDeliveryDate ?? payload.scheduledDate, 'scheduledDeliveryDate');
  }
  if (payload?.shippingAddress !== undefined) record.shippingAddress = String(payload.shippingAddress).trim();
  if (payload?.notes !== undefined) record.notes = String(payload.notes).trim();
  if (record.status === 'PENDING' && record.scheduledDeliveryDate) record.status = 'SCHEDULED';
  record.updatedBy = requester._id;
  addHistory(record, requester, 'DETAILS_UPDATED', record.status, payload?.notes);
  await saveDeliveryRecord(record);
  return populateDelivery(DeliveryRecord.findById(record._id));
}

export async function dispatchDelivery(deliveryId, payload, requester) {
  validateObjectId(deliveryId, 'delivery ID');
  const record = await DeliveryRecord.findById(deliveryId);
  if (!record) throw new AppError('Delivery record not found.', 404);
  await assertDeliveryAccess(record.cluster, requester, true);
  if (!['PENDING', 'SCHEDULED'].includes(record.status)) {
    throw new AppError(`Cannot dispatch delivery in "${record.status}" status.`, 409);
  }
  const carrier = payload?.carrierName ?? payload?.carrier ?? record.carrierName ?? record.carrier;
  const tracking = payload?.trackingNumber ?? payload?.tracking ?? record.trackingNumber;
  const scheduled = payload?.scheduledDeliveryDate ?? payload?.scheduledDate ?? record.scheduledDeliveryDate;
  if (!carrier || !String(carrier).trim()) throw new AppError('carrierName is required before dispatch.', 400);
  if (!tracking || !String(tracking).trim()) throw new AppError('trackingNumber is required before dispatch.', 400);
  const date = scheduled ? validDate(scheduled, 'scheduledDeliveryDate') : null;
  if (!date) throw new AppError('scheduledDeliveryDate is required before dispatch.', 400);
  record.carrier = record.carrierName = String(carrier).trim();
  record.trackingNumber = String(tracking).trim();
  record.scheduledDeliveryDate = date;
  record.status = 'DISPATCHED';
  record.dispatchedAt = validDate(payload?.dispatchedAt, 'dispatchedAt') || new Date();
  record.updatedBy = requester._id;
  addHistory(record, requester, 'DISPATCHED', 'DISPATCHED', payload?.notes);
  await saveDeliveryRecord(record);
  return populateDelivery(DeliveryRecord.findById(record._id));
}

export async function updateDeliveryStatus(deliveryId, payload, requester) {
  validateObjectId(deliveryId, 'delivery ID');
  const record = await DeliveryRecord.findById(deliveryId);
  if (!record) throw new AppError('Delivery record not found.', 404);
  await assertDeliveryAccess(record.cluster, requester, true);
  const status = String(payload?.status || '').trim().toUpperCase();
  if (!DELIVERY_STATUSES.includes(status)) throw new AppError(`Invalid delivery status: ${status}`, 400);
  if (!TRANSITIONS[record.status].includes(status)) {
    throw new AppError(`Cannot change delivery status from "${record.status}" to "${status}".`, 409);
  }
  if (status === 'FAILED') {
    const reason = payload?.failureReason ?? payload?.reason;
    if (!reason || !String(reason).trim()) throw new AppError('failureReason is required.', 400);
    record.failureReason = String(reason).trim();
    record.failedAt = validDate(payload?.failedAt, 'failedAt') || new Date();
  }
  if (status === 'DELIVERED') {
    record.deliveredAt = validDate(payload?.deliveredAt, 'deliveredAt') || new Date();
    record.receivedBy = payload?.receivedBy ? String(payload.receivedBy).trim() : null;
  }
  if (status === 'SCHEDULED') {
    const date = validDate(payload?.scheduledDeliveryDate ?? payload?.scheduledDate, 'scheduledDeliveryDate');
    if (!date) throw new AppError('scheduledDeliveryDate is required.', 400);
    record.scheduledDeliveryDate = date;
    record.failureReason = null;
    record.failedAt = null;
  }
  record.status = status;
  record.updatedBy = requester._id;
  addHistory(record, requester, 'STATUS_UPDATED', status, payload?.notes);
  await saveDeliveryRecord(record);
  return populateDelivery(DeliveryRecord.findById(record._id));
}

export async function confirmDelivered(deliveryId, payload, requester) {
  validateObjectId(deliveryId, 'delivery ID');
  const record = await DeliveryRecord.findById(deliveryId);
  if (!record) throw new AppError('Delivery record not found.', 404);
  await assertDeliveryAccess(record.cluster, requester, true);
  if (!['DISPATCHED', 'IN_TRANSIT'].includes(record.status)) {
    throw new AppError(`Cannot confirm delivery in "${record.status}" status.`, 409);
  }
  record.status = 'DELIVERED';
  record.deliveredAt = validDate(payload?.deliveredAt, 'deliveredAt') || new Date();
  record.receivedBy = payload?.receivedBy ? String(payload.receivedBy).trim() : (payload?.receivedByName ? String(payload.receivedByName).trim() : null);
  record.deliveryProof = payload?.deliveryProof ? String(payload.deliveryProof).trim() : undefined;
  record.updatedBy = requester._id;
  addHistory(record, requester, 'DELIVERED', 'DELIVERED', payload?.notes);
  await saveDeliveryRecord(record);
  return populateDelivery(DeliveryRecord.findById(record._id));
}

export async function failDelivery(deliveryId, payload, requester) {
  validateObjectId(deliveryId, 'delivery ID');
  const record = await DeliveryRecord.findById(deliveryId);
  if (!record) throw new AppError('Delivery record not found.', 404);
  await assertDeliveryAccess(record.cluster, requester, true);
  if (!['DISPATCHED', 'IN_TRANSIT'].includes(record.status)) {
    throw new AppError(`Cannot mark delivery failed in "${record.status}" status.`, 409);
  }
  const reason = payload?.failureReason ?? payload?.reason;
  if (!reason || !String(reason).trim()) throw new AppError('failureReason is required.', 400);
  record.status = 'FAILED';
  record.failedAt = validDate(payload?.failedAt, 'failedAt') || new Date();
  record.failureReason = String(reason).trim();
  record.updatedBy = requester._id;
  addHistory(record, requester, 'FAILED', 'FAILED', payload?.notes, record.failureReason);
  await saveDeliveryRecord(record);
  return populateDelivery(DeliveryRecord.findById(record._id));
}

export async function rescheduleDelivery(deliveryId, payload, requester) {
  validateObjectId(deliveryId, 'delivery ID');
  const record = await DeliveryRecord.findById(deliveryId);
  if (!record) throw new AppError('Delivery record not found.', 404);
  await assertDeliveryAccess(record.cluster, requester, true);
  if (!['PENDING', 'SCHEDULED', 'FAILED', 'DISPATCHED', 'IN_TRANSIT'].includes(record.status)) {
    throw new AppError(`Cannot reschedule delivery in "${record.status}" status.`, 409);
  }
  const dateValue = payload?.scheduledDeliveryDate ?? payload?.scheduledDate;
  const date = validDate(dateValue, 'scheduledDeliveryDate');
  if (!date) throw new AppError('scheduledDeliveryDate is required.', 400);
  record.scheduledDeliveryDate = date;
  record.status = 'SCHEDULED';
  record.failureReason = null;
  record.failedAt = null;
  record.updatedBy = requester._id;
  addHistory(record, requester, 'RESCHEDULED', 'SCHEDULED', payload?.notes);
  await saveDeliveryRecord(record);
  return populateDelivery(DeliveryRecord.findById(record._id));
}

export async function getDeliveryHistory(deliveryId, requester) {
  validateObjectId(deliveryId, 'delivery ID');
  const record = await DeliveryRecord.findById(deliveryId).populate('history.changedBy', 'name email role');
  if (!record) throw new AppError('Delivery record not found.', 404);
  await assertDeliveryAccess(record.cluster, requester, false);
  return { deliveryId: record._id, deliveryNumber: record.deliveryNumber, history: record.history };
}
