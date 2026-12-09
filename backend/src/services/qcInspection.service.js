import { Cluster } from '../models/cluster.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { generateQCInspectionNumber } from '../models/productionPlanCounter.model.js';
import { QCInspection, QC_DECISIONS } from '../models/qcInspection.model.js';
import { AppError } from '../utils/appError.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

function populateInspection(query) {
  return query
    .populate('productionBatch', 'batchNumber status batchType')
    .populate('product', 'productName productCode unit')
    .populate('cluster', 'clusterName clusterCode')
    .populate('inspector', 'name email role')
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role');
}

async function assertInspectionAccess(clusterId, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (!write && requester.role === 'FINANCE_MANAGER') return;
  if (requester.role === 'QUALITY_INSPECTOR') return;
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
    return;
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

/**
 * Records a new QC inspection for a production batch.
 * Does NOT overwrite previous inspections — each call creates a new record.
 */
export async function createQCInspection(payload, requester) {
  const {
    productionBatch: batchId,
    inspectedQuantity,
    acceptedQuantity,
    rejectedQuantity,
    reworkedQuantity = 0,
    decision,
    defectDetails,
    remarks,
    inspectionDate,
  } = payload || {};

  validateObjectId(batchId, 'productionBatch ID');

  const batch = await ProductionBatch.findById(batchId)
    .populate('product', '_id productName productCode')
    .populate('cluster', '_id');

  if (!batch) throw new AppError('ProductionBatch not found.', 404);

  // QC inspection only valid for QC-eligible batches
  if (!['QC_PENDING', 'QC_APPROVED', 'REWORK_REQUIRED'].includes(batch.status)) {
    throw new AppError(
      `Cannot inspect a batch in "${batch.status}" status. Batch must be QC_PENDING, QC_APPROVED, or REWORK_REQUIRED.`,
      400
    );
  }

  await assertInspectionAccess(batch.cluster._id, requester, { write: true });

  // Validate quantities
  const inspected = Number(inspectedQuantity);
  const accepted = Number(acceptedQuantity);
  const rejected = Number(rejectedQuantity);
  const reworked = Number(reworkedQuantity);

  if (!Number.isInteger(inspected) || inspected < 1) {
    throw new AppError('inspectedQuantity must be a positive integer.', 400);
  }
  if (!Number.isInteger(accepted) || accepted < 0) {
    throw new AppError('acceptedQuantity must be a non-negative integer.', 400);
  }
  if (!Number.isInteger(rejected) || rejected < 0) {
    throw new AppError('rejectedQuantity must be a non-negative integer.', 400);
  }
  if (!Number.isInteger(reworked) || reworked < 0) {
    throw new AppError('reworkedQuantity must be a non-negative integer.', 400);
  }
  if (accepted + rejected > inspected) {
    throw new AppError(
      'Sum of acceptedQuantity and rejectedQuantity cannot exceed inspectedQuantity.',
      400
    );
  }
  if (reworked > rejected) {
    throw new AppError('reworkedQuantity cannot exceed rejectedQuantity.', 400);
  }

  const decisionNorm = String(decision || '').trim().toUpperCase();
  if (!QC_DECISIONS.includes(decisionNorm)) {
    throw new AppError(`Invalid decision. Must be one of: ${QC_DECISIONS.join(', ')}.`, 400);
  }
  if (defectDetails !== undefined && !Array.isArray(defectDetails)) {
    throw new AppError('defectDetails must be an array.', 400);
  }
  if (inspectionDate && Number.isNaN(new Date(inspectionDate).getTime())) {
    throw new AppError('inspectionDate must be a valid date.', 400);
  }

  const inspectionNumber = await generateQCInspectionNumber();

  const inspection = await QCInspection.create({
    inspectionNumber,
    productionBatch: batchId,
    product: batch.product._id,
    cluster: batch.cluster._id,
    inspector: requester._id,
    inspectionDate: inspectionDate ? new Date(inspectionDate) : new Date(),
    inspectedQuantity: inspected,
    acceptedQuantity: accepted,
    rejectedQuantity: rejected,
    reworkedQuantity: reworked,
    decision: decisionNorm,
    defectDetails: defectDetails || [],
    remarks: remarks ? String(remarks).trim() : undefined,
    createdBy: requester._id,
    updatedBy: requester._id,
  });

  return populateInspection(QCInspection.findById(inspection._id));
}

/**
 * Returns the full inspection history for a batch, with optional filters.
 */
export async function listQCInspections(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  // Scope by role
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

  // Apply filters
  if (query.batch) {
    validateObjectId(query.batch, 'batch ID');
    filter.productionBatch = query.batch;
  }
  if (query.product) {
    validateObjectId(query.product, 'product ID');
    filter.product = query.product;
  }
  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    await assertInspectionAccess(query.cluster, requester);
    filter.cluster = query.cluster;
  }
  if (query.inspector) {
    validateObjectId(query.inspector, 'inspector ID');
    filter.inspector = query.inspector;
  }
  if (query.decision) {
    const d = String(query.decision).trim().toUpperCase();
    if (!QC_DECISIONS.includes(d)) throw new AppError(`Invalid decision filter: ${d}.`, 400);
    filter.decision = d;
  }
  if (query.dateFrom || query.dateTo) {
    filter.inspectionDate = {};
    if (query.dateFrom) filter.inspectionDate.$gte = new Date(query.dateFrom);
    if (query.dateTo) filter.inspectionDate.$lte = new Date(query.dateTo);
  }

  const [inspections, total] = await Promise.all([
    populateInspection(
      QCInspection.find(filter)
        .sort({ inspectionDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
    ),
    QCInspection.countDocuments(filter),
  ]);

  return {
    inspections,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

/**
 * Returns the inspection history for a specific batch, in chronological order.
 */
export async function getBatchInspectionHistory(batchId, requester) {
  validateObjectId(batchId, 'batch ID');

  const batch = await ProductionBatch.findById(batchId).select('cluster');
  if (!batch) throw new AppError('ProductionBatch not found.', 404);

  await assertInspectionAccess(batch.cluster, requester);

  const inspections = await populateInspection(
    QCInspection.find({ productionBatch: batchId }).sort({ inspectionDate: 1, createdAt: 1 })
  );

  return { batchId, inspections };
}

/**
 * Returns a single QC inspection record by ID.
 */
export async function getQCInspectionById(inspectionId, requester) {
  validateObjectId(inspectionId, 'inspection ID');

  const inspection = await populateInspection(QCInspection.findById(inspectionId));
  if (!inspection) throw new AppError('QCInspection not found.', 404);

  await assertInspectionAccess(inspection.cluster._id || inspection.cluster, requester);

  return inspection;
}
