import { Artisan } from '../models/artisan.model.js';
import { Cluster } from '../models/cluster.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { ProductionTask } from '../models/productionTask.model.js';
import { AppError } from '../utils/appError.js';
import { assertValidTaskTransition } from '../utils/productionTransitions.js';
import {
  validateCrossClusterMatch,
  validatePositiveInteger,
} from '../utils/productionValidation.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

async function assertTaskClusterAccess(clusterId, requester) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
    return;
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

function populateTaskQuery(query) {
  return query
    .populate('productionBatch', 'batchNumber status scheduledStartDate scheduledEndDate')
    .populate('productionPlan', 'planNumber status')
    .populate('cluster', 'clusterName clusterCode')
    .populate({
      path: 'assignedArtisan',
      select: 'artisanCode employmentStatus user',
      populate: { path: 'user', select: 'name email role' },
    })
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role');
}

/**
 * Creates a task for a production batch with sequence ordering and optional artisan validation.
 */
export async function createProductionTask(payload, requester) {
  const {
    productionBatch: batchId,
    taskName,
    description,
    assignedArtisan: artisanId,
    sequenceOrder = 1,
    deadline: deadlineInput,
  } = payload || {};

  validateObjectId(batchId, 'productionBatch ID');
  if (!taskName || typeof taskName !== 'string' || !taskName.trim()) {
    throw new AppError('taskName is required.', 400);
  }
  validatePositiveInteger(sequenceOrder, 'sequenceOrder');

  const batch = await ProductionBatch.findById(batchId);
  if (!batch) {
    throw new AppError('ProductionBatch not found.', 404);
  }

  await assertTaskClusterAccess(batch.cluster, requester);

  if (batch.status === 'CANCELLED' || batch.status === 'QC_APPROVED') {
    throw new AppError(
      `Cannot create tasks for a batch in "${batch.status}" status.`,
      400
    );
  }

  let deadline;
  if (deadlineInput !== undefined && deadlineInput !== null) {
    deadline = new Date(deadlineInput);
    if (Number.isNaN(deadline.getTime())) {
      throw new AppError('Invalid deadline format.', 400);
    }
    if (deadline.getTime() < batch.scheduledStartDate.getTime()) {
      throw new AppError(
        'Task deadline cannot be earlier than batch scheduledStartDate.',
        400
      );
    }
  }

  let resolvedArtisanId = null;
  if (artisanId !== undefined && artisanId !== null) {
    validateObjectId(artisanId, 'assignedArtisan ID');
    const artisan = await Artisan.findById(artisanId);
    if (!artisan) {
      throw new AppError('Assigned artisan not found.', 404);
    }
    if (artisan.employmentStatus !== 'ACTIVE') {
      throw new AppError(
        `Cannot assign task to artisan with employmentStatus "${artisan.employmentStatus}".`,
        400
      );
    }
    validateCrossClusterMatch(artisan.cluster, batch.cluster, 'Artisan');
    resolvedArtisanId = artisan._id;
  }

  const task = await ProductionTask.create({
    productionBatch: batch._id,
    productionPlan: batch.productionPlan,
    cluster: batch.cluster,
    taskName: taskName.trim(),
    description: description ? String(description).trim() : undefined,
    assignedArtisan: resolvedArtisanId,
    sequenceOrder,
    deadline,
    status: 'PENDING',
    createdBy: requester._id,
    updatedBy: requester._id,
  });

  return populateTaskQuery(ProductionTask.findById(task._id));
}

/**
 * Updates a ProductionTask status with transition and ownership checks.
 * Completed tasks cannot be reopened.
 */
export async function updateProductionTaskStatus(taskId, nextStatus, requester) {
  validateObjectId(taskId, 'task ID');

  const task = await ProductionTask.findById(taskId);
  if (!task) {
    throw new AppError('ProductionTask not found.', 404);
  }

  const normalized = assertValidTaskTransition(task.status, nextStatus);

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (
      !artisan ||
      !task.assignedArtisan ||
      artisan._id.toString() !== task.assignedArtisan.toString()
    ) {
      throw new AppError(
        'Access denied. You can only update tasks assigned to you.',
        403
      );
    }
    if (normalized === 'CANCELLED') {
      throw new AppError('Artisans cannot cancel production tasks.', 403);
    }
  } else {
    await assertTaskClusterAccess(task.cluster, requester);
  }

  if (normalized === 'IN_PROGRESS' && !task.startedAt) {
    task.startedAt = new Date();
  }
  if (normalized === 'COMPLETED') {
    task.completedAt = new Date();
  }

  task.status = normalized;
  task.updatedBy = requester._id;
  await task.save();

  return populateTaskQuery(ProductionTask.findById(task._id));
}

export async function listProductionTasks(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};
  let managedClusterIds = null;

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan) throw new AppError('Artisan profile not found.', 403);
    filter.assignedArtisan = artisan._id;
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    managedClusterIds = managed.map((cluster) => cluster._id.toString());
    filter.cluster = { $in: managed.map((c) => c._id) };
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'FINANCE_MANAGER' &&
    requester.role !== 'QUALITY_INSPECTOR'
  ) {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.cluster) {
    validateObjectId(query.cluster, 'cluster ID');
    if (managedClusterIds && !managedClusterIds.includes(String(query.cluster))) {
      throw new AppError('Access denied. Cannot list tasks from another cluster.', 403);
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

  const [tasks, total] = await Promise.all([
    populateTaskQuery(
      ProductionTask.find(filter)
        .sort({ sequenceOrder: 1, createdAt: 1 })
        .skip(skip)
        .limit(limit)
    ),
    ProductionTask.countDocuments(filter),
  ]);

  return {
    tasks,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function getProductionTaskById(taskId, requester) {
  validateObjectId(taskId, 'task ID');
  const task = await populateTaskQuery(ProductionTask.findById(taskId));
  if (!task) throw new AppError('ProductionTask not found.', 404);

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (
      !artisan ||
      !task.assignedArtisan ||
      artisan._id.toString() !== task.assignedArtisan._id.toString()
    ) {
      throw new AppError('Access denied. You can only view tasks assigned to you.', 403);
    }
  } else if (requester.role === 'CLUSTER_MANAGER') {
    await assertTaskClusterAccess(task.cluster._id || task.cluster, requester);
  }

  return task;
}
