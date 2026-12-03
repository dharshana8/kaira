import { Artisan } from '../models/artisan.model.js';
import { ArtisanAssignment } from '../models/artisanAssignment.model.js';
import { Cluster } from '../models/cluster.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { ProductionPlan } from '../models/productionPlan.model.js';
import { ProductionProgress } from '../models/productionProgress.model.js';
import { ProductionTask } from '../models/productionTask.model.js';
import { AppError } from '../utils/appError.js';
import {
  validateCrossClusterMatch,
  validateProgressAccounting,
} from '../utils/productionValidation.js';
import { runWithTransactionFallback } from '../utils/transaction.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

const ACTIVE_ASSIGNMENT_STATUSES = ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'];

function populateProgressQuery(query) {
  return query
    .populate('productionBatch', 'batchNumber batchType plannedQuantity goodQuantity rejectedQuantity remainingQuantity status')
    .populate('productionPlan', 'planNumber status')
    .populate('artisanAssignment', 'status assignedQuantity goodQuantity rejectedQuantity')
    .populate('productionTask', 'taskName status')
    .populate('product', 'productName productCode unit')
    .populate({
      path: 'artisan',
      select: 'artisanCode user',
      populate: { path: 'user', select: 'name email role' },
    })
    .populate('recordedBy', 'name email role');
}

async function resolveProgressActorAndAssignment(batch, payload, requester) {
  const { artisanAssignment: assignmentId, artisan: artisanIdInput, productionTask: taskId } = payload;

  if (taskId !== undefined && taskId !== null) {
    validateObjectId(taskId, 'productionTask ID');
    const task = await ProductionTask.findById(taskId);
    if (!task) throw new AppError('ProductionTask not found.', 404);
    if (task.productionBatch.toString() !== batch._id.toString()) {
      throw new AppError('ProductionTask does not belong to this batch.', 400);
    }
  }

  if (requester.role === 'ARTISAN') {
    const artisanDoc = await Artisan.findOne({ user: requester._id });
    if (!artisanDoc) {
      throw new AppError('Artisan profile not found.', 403);
    }

    let assignment;
    if (assignmentId) {
      validateObjectId(assignmentId, 'artisanAssignment ID');
      assignment = await ArtisanAssignment.findById(assignmentId);
      if (!assignment) throw new AppError('ArtisanAssignment not found.', 404);
      if (assignment.productionBatch.toString() !== batch._id.toString()) {
        throw new AppError('ArtisanAssignment does not belong to this batch.', 400);
      }
      if (assignment.artisan.toString() !== artisanDoc._id.toString()) {
        throw new AppError('Access denied. You can only record progress for your own assignment.', 403);
      }
      if (!ACTIVE_ASSIGNMENT_STATUSES.includes(assignment.status)) {
        throw new AppError(
          `Cannot record progress on assignment in "${assignment.status}" status.`,
          400
        );
      }
    } else {
      assignment = await ArtisanAssignment.findOne({
        productionBatch: batch._id,
        artisan: artisanDoc._id,
        status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
      });
      if (!assignment) {
        throw new AppError(
          'Access denied. You do not have an active assignment on this batch.',
          403
        );
      }
    }

    return { artisanId: artisanDoc._id, assignment };
  }

  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(batch.cluster);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
  } else if (requester.role !== 'SUPER_ADMIN') {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  let assignment = null;
  let resolvedArtisanId = null;

  if (assignmentId) {
    validateObjectId(assignmentId, 'artisanAssignment ID');
    assignment = await ArtisanAssignment.findById(assignmentId);
    if (!assignment) throw new AppError('ArtisanAssignment not found.', 404);
    if (assignment.productionBatch.toString() !== batch._id.toString()) {
      throw new AppError('ArtisanAssignment does not belong to this batch.', 400);
    }
    if (!ACTIVE_ASSIGNMENT_STATUSES.includes(assignment.status)) {
      throw new AppError(
        `Cannot record progress on assignment in "${assignment.status}" status.`,
        400
      );
    }
    resolvedArtisanId = assignment.artisan;
  } else if (artisanIdInput) {
    validateObjectId(artisanIdInput, 'artisan ID');
    const artisanDoc = await Artisan.findById(artisanIdInput);
    if (!artisanDoc) throw new AppError('Artisan not found.', 404);
    validateCrossClusterMatch(artisanDoc.cluster, batch.cluster, 'Artisan');
    resolvedArtisanId = artisanDoc._id;

    assignment = await ArtisanAssignment.findOne({
      productionBatch: batch._id,
      artisan: artisanDoc._id,
      status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    });
  } else {
    const activeAssignments = await ArtisanAssignment.find({
      productionBatch: batch._id,
      status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    });
    if (activeAssignments.length === 1) {
      assignment = activeAssignments[0];
      resolvedArtisanId = assignment.artisan;
    } else {
      throw new AppError(
        'artisanAssignment or artisan ID is required when recording progress.',
        400
      );
    }
  }

  return { artisanId: resolvedArtisanId, assignment };
}

/**
 * Records immutable production progress and updates batch, plan, and assignment counters
 * using optimistic concurrency control to prevent race-condition overproduction.
 */
export async function recordBatchProgress(batchId, payload, requester) {
  validateObjectId(batchId, 'productionBatch ID');

  const {
    goodQuantityDelta = 0,
    rejectedQuantityDelta = 0,
    reworkedQuantityDelta = 0,
    productionTask = null,
    submissionKey,
    remarks,
  } = payload || {};

  const initialBatch = await ProductionBatch.findById(batchId);
  if (!initialBatch) {
    throw new AppError('ProductionBatch not found.', 404);
  }
  if (initialBatch.status !== 'IN_PROGRESS') {
    throw new AppError(
      `Progress can only be recorded for IN_PROGRESS batches (current: ${initialBatch.status}).`,
      400
    );
  }

  const { artisanId, assignment } = await resolveProgressActorAndAssignment(
    initialBatch,
    payload || {},
    requester
  );

  const normalizedKey =
    submissionKey !== undefined && submissionKey !== null && String(submissionKey).trim() !== ''
      ? String(submissionKey).trim()
      : undefined;

  if (normalizedKey) {
    const dup = await ProductionProgress.findOne({
      productionBatch: initialBatch._id,
      submissionKey: normalizedKey,
    });
    if (dup) {
      throw new AppError(
        `Duplicate progress submission: submissionKey "${normalizedKey}" was already processed.`,
        409
      );
    }
  }

  let entryType = 'PROGRESS';
  if (reworkedQuantityDelta > 0) {
    entryType = 'REWORK_COMPLETION';
  } else if (goodQuantityDelta === 0 && rejectedQuantityDelta > 0) {
    entryType = 'REJECTION';
  }

  const MAX_RETRIES = 4;
  let lastResult = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    const executeUpdate = async (session = null) => {
      const batchQuery = ProductionBatch.findById(batchId);
      if (session) batchQuery.session(session);
      const batch = await batchQuery;

      if (!batch || batch.status !== 'IN_PROGRESS') {
        throw new AppError('ProductionBatch is not in IN_PROGRESS status.', 400);
      }

      const acct = validateProgressAccounting({
        batch,
        goodQuantityDelta,
        rejectedQuantityDelta,
        reworkedQuantityDelta,
      });

      const planQuery = ProductionPlan.findById(batch.productionPlan);
      if (session) planQuery.session(session);
      const plan = await planQuery;
      if (!plan) throw new AppError('Associated ProductionPlan not found.', 404);

      const planItem = plan.items.find(
        (i) => i.product.toString() === batch.product.toString()
      );
      if (!planItem) {
        throw new AppError('Product item not found in ProductionPlan.', 404);
      }

      const targetQty = planItem.revisedQuantity ?? planItem.orderedQuantity;
      const nextPlanGood = (planItem.goodQuantity || 0) + goodQuantityDelta;
      if (nextPlanGood > targetQty) {
        throw new AppError(
          `Production plan target exceeded: goodQuantity (${nextPlanGood}) > target (${targetQty}).`,
          400
        );
      }

      const updatedBatch = await ProductionBatch.findOneAndUpdate(
        {
          _id: batch._id,
          status: 'IN_PROGRESS',
          __v: batch.__v,
        },
        {
          $set: {
            goodQuantity: acct.nextGoodQuantity,
            rejectedQuantity: acct.nextRejectedQuantity,
            reworkedQuantity: acct.nextReworkedQuantity,
            remainingQuantity: acct.nextRemainingQuantity,
            updatedBy: requester._id,
          },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );

      if (!updatedBatch) {
        const conflictErr = new Error('CONCURRENT_BATCH_UPDATE');
        conflictErr.isConcurrencyConflict = true;
        throw conflictErr;
      }

      planItem.goodQuantity = nextPlanGood;
      planItem.rejectedQuantity = (planItem.rejectedQuantity || 0) + rejectedQuantityDelta;
      planItem.reworkedQuantity = (planItem.reworkedQuantity || 0) + reworkedQuantityDelta;
      planItem.remainingQuantity = Math.max(0, targetQty - nextPlanGood);
      plan.updatedBy = requester._id;
      await plan.save(session ? { session } : undefined);

      if (assignment) {
        await ArtisanAssignment.findByIdAndUpdate(
          assignment._id,
          {
            $inc: {
              goodQuantity: goodQuantityDelta,
              rejectedQuantity: rejectedQuantityDelta,
            },
          },
          session ? { session } : undefined
        );
      }

      const [progressEntry] = await ProductionProgress.create(
        [
          {
            productionPlan: plan._id,
            productionBatch: updatedBatch._id,
            artisanAssignment: assignment ? assignment._id : null,
            productionTask: productionTask || null,
            cluster: updatedBatch.cluster,
            product: updatedBatch.product,
            artisan: artisanId,
            entryType,
            goodQuantityDelta,
            rejectedQuantityDelta,
            reworkedQuantityDelta,
            cumulativeBatchGoodQuantity: updatedBatch.goodQuantity,
            cumulativeBatchRejectedQuantity: updatedBatch.rejectedQuantity,
            submissionKey: normalizedKey,
            remarks: remarks ? String(remarks).trim() : undefined,
            recordedBy: requester._id,
          },
        ],
        session ? { session } : undefined
      );

      return { progressId: progressEntry._id, batchId: updatedBatch._id };
    };

    try {
      lastResult = await runWithTransactionFallback(
        (session) => executeUpdate(session),
        () => executeUpdate(null)
      );
      break;
    } catch (error) {
      if (error.isConcurrencyConflict && attempt < MAX_RETRIES - 1) {
        continue;
      }
      if (error.isConcurrencyConflict) {
        throw new AppError(
          'Concurrent progress update conflict. Please retry.',
          409
        );
      }
      throw error;
    }
  }

  const [progress, batch] = await Promise.all([
    populateProgressQuery(ProductionProgress.findById(lastResult.progressId)),
    ProductionBatch.findById(lastResult.batchId),
  ]);

  return { progress, batch };
}

/**
 * Retrieves immutable chronological progress history for a batch.
 */
export async function getBatchProgressHistory(batchId, query, requester) {
  validateObjectId(batchId, 'productionBatch ID');

  const batch = await ProductionBatch.findById(batchId);
  if (!batch) {
    throw new AppError('ProductionBatch not found.', 404);
  }

  if (requester.role === 'ARTISAN') {
    const artisanDoc = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisanDoc) throw new AppError('Artisan profile not found.', 403);
    const hasAssignment = await ArtisanAssignment.findOne({
      productionBatch: batch._id,
      artisan: artisanDoc._id,
    }).select('_id');
    if (!hasAssignment) {
      throw new AppError(
        'Access denied. You can only view progress for batches assigned to you.',
        403
      );
    }
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(batch.cluster);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'QUALITY_INSPECTOR' &&
    requester.role !== 'FINANCE_MANAGER'
  ) {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  const { page, limit, skip } = parsePagination(query);
  const filter = { productionBatch: batch._id };

  const [entries, total] = await Promise.all([
    populateProgressQuery(
      ProductionProgress.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
    ),
    ProductionProgress.countDocuments(filter),
  ]);

  return {
    entries,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}
