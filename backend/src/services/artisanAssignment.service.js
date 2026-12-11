import { Artisan } from '../models/artisan.model.js';
import { ArtisanAssignment } from '../models/artisanAssignment.model.js';
import { Cluster } from '../models/cluster.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { AppError } from '../utils/appError.js';
import { assertValidAssignmentTransition } from '../utils/productionTransitions.js';
import {
  validateCrossClusterMatch,
  validatePositiveInteger,
} from '../utils/productionValidation.js';
import { runWithTransactionFallback } from '../utils/transaction.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

const NON_ASSIGNABLE_BATCH_STATUSES = new Set([
  'PRODUCTION_COMPLETED',
  'QC_PENDING',
  'QC_APPROVED',
  'CANCELLED',
]);

async function assertAssignmentClusterAccess(clusterId, requester) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
    return;
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

function populateAssignmentQuery(query) {
  return query
    .populate('productionBatch', 'batchNumber batchType plannedQuantity status')
    .populate('productionPlan', 'planNumber status')
    .populate('cluster', 'clusterName clusterCode')
    .populate({
      path: 'artisan',
      select: 'artisanCode employmentStatus skills cluster user',
      populate: { path: 'user', select: 'name email role' },
    })
    .populate('assignedBy', 'name email role')
    .populate('reassignedFrom', 'artisan status assignedQuantity');
}

/**
 * Assigns an active same-cluster artisan to a production batch.
 */
export async function createArtisanAssignment(payload, requester) {
  const {
    productionBatch: batchId,
    artisan: artisanId,
    assignedQuantity,
    expectedCompletionDate: expectedDateInput,
    notes,
  } = payload || {};

  validateObjectId(batchId, 'productionBatch ID');
  validateObjectId(artisanId, 'artisan ID');
  validatePositiveInteger(assignedQuantity, 'assignedQuantity');

  if (!expectedDateInput) {
    throw new AppError('expectedCompletionDate is required.', 400);
  }
  const expectedCompletionDate = new Date(expectedDateInput);
  if (Number.isNaN(expectedCompletionDate.getTime())) {
    throw new AppError('Invalid expectedCompletionDate format.', 400);
  }

  const batch = await ProductionBatch.findById(batchId);
  if (!batch) {
    throw new AppError('ProductionBatch not found.', 404);
  }

  await assertAssignmentClusterAccess(batch.cluster, requester);

  if (NON_ASSIGNABLE_BATCH_STATUSES.has(batch.status)) {
    throw new AppError(
      `Cannot assign artisans to a batch in "${batch.status}" status.`,
      400
    );
  }

  const artisan = await Artisan.findById(artisanId);
  if (!artisan) {
    throw new AppError('Artisan not found.', 404);
  }
  if (artisan.employmentStatus !== 'ACTIVE') {
    throw new AppError(
      `Cannot assign artisan with employmentStatus "${artisan.employmentStatus}".`,
      400
    );
  }
  validateCrossClusterMatch(artisan.cluster, batch.cluster, 'Artisan');

  const duplicate = await ArtisanAssignment.findOne({
    productionBatch: batch._id,
    artisan: artisan._id,
    status: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'] },
  });
  if (duplicate) {
    throw new AppError(
      'This artisan already has an active assignment on the specified batch.',
      409
    );
  }

  const existingAssignments = await ArtisanAssignment.find({
    productionBatch: batch._id,
    status: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED'] },
  }).select('assignedQuantity');

  const alreadyAssigned = existingAssignments.reduce(
    (sum, item) => sum + item.assignedQuantity,
    0
  );
  const remainingAssignable = batch.plannedQuantity - alreadyAssigned;
  if (assignedQuantity > remainingAssignable) {
    throw new AppError(
      `Over-assignment prevented: requested ${assignedQuantity}, remaining assignable batch quantity is ${Math.max(0, remainingAssignable)}.`,
      400
    );
  }

  const created = await ArtisanAssignment.create({
    productionBatch: batch._id,
    productionPlan: batch.productionPlan,
    cluster: batch.cluster,
    artisan: artisan._id,
    assignedQuantity,
    assignedDate: new Date(),
    expectedCompletionDate,
    status: 'ASSIGNED',
    assignedBy: requester._id,
    notes: notes ? String(notes).trim() : undefined,
  });

  return populateAssignmentQuery(ArtisanAssignment.findById(created._id));
}

/**
 * Atomically reassigns an active assignment to another active same-cluster artisan,
 * preserving the previous assignment record with status REASSIGNED.
 */
export async function reassignArtisanAssignment(assignmentId, payload, requester) {
  validateObjectId(assignmentId, 'assignment ID');

  const { newArtisan: newArtisanId, reason, expectedCompletionDate } = payload || {};
  validateObjectId(newArtisanId, 'newArtisan ID');
  if (!reason || typeof reason !== 'string' || !reason.trim()) {
    throw new AppError('Reassignment reason is required.', 400);
  }

  const existing = await ArtisanAssignment.findById(assignmentId);
  if (!existing) {
    throw new AppError('ArtisanAssignment not found.', 404);
  }

  await assertAssignmentClusterAccess(existing.cluster, requester);
  assertValidAssignmentTransition(existing.status, 'REASSIGNED');

  if (existing.artisan.toString() === newArtisanId.toString()) {
    throw new AppError('Cannot reassign to the same artisan.', 400);
  }

  const newArtisan = await Artisan.findById(newArtisanId);
  if (!newArtisan) {
    throw new AppError('New artisan not found.', 404);
  }
  if (newArtisan.employmentStatus !== 'ACTIVE') {
    throw new AppError(
      `Cannot reassign to artisan with employmentStatus "${newArtisan.employmentStatus}".`,
      400
    );
  }
  validateCrossClusterMatch(newArtisan.cluster, existing.cluster, 'Artisan');

  const duplicate = await ArtisanAssignment.findOne({
    productionBatch: existing.productionBatch,
    artisan: newArtisan._id,
    status: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'] },
  });
  if (duplicate) {
    throw new AppError(
      'New artisan already has an active assignment on this batch.',
      409
    );
  }

  let nextExpectedDate = existing.expectedCompletionDate;
  if (expectedCompletionDate !== undefined) {
    nextExpectedDate = new Date(expectedCompletionDate);
    if (Number.isNaN(nextExpectedDate.getTime())) {
      throw new AppError('Invalid expectedCompletionDate format.', 400);
    }
  }

  const remainingQty = Math.max(1, existing.assignedQuantity - (existing.goodQuantity || 0));

  const newAssignment = await runWithTransactionFallback(
    async (session) => {
      const freshOld = await ArtisanAssignment.findById(existing._id).session(session);
      freshOld.status = 'REASSIGNED';
      freshOld.reassignmentReason = reason.trim();
      await freshOld.save({ session });

      const [created] = await ArtisanAssignment.create(
        [
          {
            productionBatch: freshOld.productionBatch,
            productionPlan: freshOld.productionPlan,
            cluster: freshOld.cluster,
            artisan: newArtisan._id,
            assignedQuantity: remainingQty,
            assignedDate: new Date(),
            expectedCompletionDate: nextExpectedDate,
            status: 'ASSIGNED',
            assignedBy: requester._id,
            reassignedFrom: freshOld._id,
            reassignmentReason: reason.trim(),
          },
        ],
        { session }
      );
      return created;
    },
    async () => {
      const freshOld = await ArtisanAssignment.findById(existing._id);
      const prevStatus = freshOld.status;
      freshOld.status = 'REASSIGNED';
      freshOld.reassignmentReason = reason.trim();
      await freshOld.save();

      try {
        return await ArtisanAssignment.create({
          productionBatch: freshOld.productionBatch,
          productionPlan: freshOld.productionPlan,
          cluster: freshOld.cluster,
          artisan: newArtisan._id,
          assignedQuantity: remainingQty,
          assignedDate: new Date(),
          expectedCompletionDate: nextExpectedDate,
          status: 'ASSIGNED',
          assignedBy: requester._id,
          reassignedFrom: freshOld._id,
          reassignmentReason: reason.trim(),
        });
      } catch (err) {
        freshOld.status = prevStatus;
        freshOld.reassignmentReason = undefined;
        await freshOld.save().catch(() => {});
        throw err;
      }
    }
  );

  return populateAssignmentQuery(ArtisanAssignment.findById(newAssignment._id));
}

/**
 * Updates assignment status with role & ownership checks.
 */
export async function updateArtisanAssignmentStatus(assignmentId, nextStatus, requester) {
  validateObjectId(assignmentId, 'assignment ID');

  const assignment = await ArtisanAssignment.findById(assignmentId);
  if (!assignment) {
    throw new AppError('ArtisanAssignment not found.', 404);
  }

  const normalized = assertValidAssignmentTransition(assignment.status, nextStatus);

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan || artisan._id.toString() !== assignment.artisan.toString()) {
      throw new AppError(
        'Access denied. You can only update your own artisan assignments.',
        403
      );
    }
    if (normalized === 'CANCELLED' || normalized === 'REASSIGNED') {
      throw new AppError(
        `Artisans cannot set assignment status to "${normalized}".`,
        403
      );
    }
  } else {
    await assertAssignmentClusterAccess(assignment.cluster, requester);
  }

  assignment.status = normalized;
  await assignment.save();

  return populateAssignmentQuery(ArtisanAssignment.findById(assignment._id));
}

export async function listArtisanAssignments(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};
  let managedClusterIds = null;

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan) throw new AppError('Artisan profile not found.', 403);
    filter.artisan = artisan._id;
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    managedClusterIds = managed.map((cluster) => cluster._id.toString());
    filter.cluster = { $in: managed.map((c) => c._id) };
  } else if (requester.role !== 'SUPER_ADMIN' && requester.role !== 'FINANCE_MANAGER' && requester.role !== 'QUALITY_INSPECTOR') {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    if (managedClusterIds && !managedClusterIds.includes(String(query.cluster))) {
      throw new AppError('Access denied. Cannot list assignments from another cluster.', 403);
    }
    filter.cluster = query.cluster;
  }

  if (query.productionBatch) {
    validateObjectId(query.productionBatch, 'productionBatch ID');
    filter.productionBatch = query.productionBatch;
  }
  if (query.status) {
    filter.status = String(query.status).trim().toUpperCase();
  }

  const [assignments, total] = await Promise.all([
    populateAssignmentQuery(
      ArtisanAssignment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
    ),
    ArtisanAssignment.countDocuments(filter),
  ]);

  return {
    assignments,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function getArtisanAssignmentById(assignmentId, requester) {
  validateObjectId(assignmentId, 'assignment ID');
  const assignment = await populateAssignmentQuery(
    ArtisanAssignment.findById(assignmentId)
  );
  if (!assignment) throw new AppError('ArtisanAssignment not found.', 404);

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan || artisan._id.toString() !== assignment.artisan._id.toString()) {
      throw new AppError('Access denied. You can only view your own assignments.', 403);
    }
  } else if (requester.role === 'CLUSTER_MANAGER') {
    await assertAssignmentClusterAccess(assignment.cluster._id || assignment.cluster, requester);
  }

  return assignment;
}
