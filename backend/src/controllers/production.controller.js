import {
  createArtisanAssignment,
  getArtisanAssignmentById,
  listArtisanAssignments,
  reassignArtisanAssignment,
  updateArtisanAssignmentStatus,
} from '../services/artisanAssignment.service.js';
import {
  createProductionBatch,
  getProductionBatchById,
  listProductionBatches,
  updateProductionBatch,
  updateProductionBatchStatus,
} from '../services/productionBatch.service.js';
import {
  allocateBatchMaterials,
  allocatePlanMaterials,
  consumeProductionBatchMaterials,
} from '../services/productionInventory.service.js';
import {
  createProductionPlan,
  getProductionPlanById,
  listProductionPlans,
  reviseProductionPlanQuantity,
  updateProductionPlan,
  updateProductionPlanStatus,
} from '../services/productionPlan.service.js';
import {
  getBatchProgressHistory,
  recordBatchProgress,
} from '../services/productionProgress.service.js';
import { getProductionSummaryReport } from '../services/productionReport.service.js';
import {
  createProductionTask,
  getProductionTaskById,
  listProductionTasks,
  updateProductionTaskStatus,
} from '../services/productionTask.service.js';

export async function createProductionPlanHandler(req, res) {
  const plan = await createProductionPlan(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Production plan created successfully.',
    data: { plan },
  });
}

export async function listProductionPlansHandler(req, res) {
  const result = await listProductionPlans(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getProductionPlanByIdHandler(req, res) {
  const plan = await getProductionPlanById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { plan } });
}

export async function updateProductionPlanHandler(req, res) {
  const plan = await updateProductionPlan(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Production plan updated successfully.',
    data: { plan },
  });
}

export async function updateProductionPlanStatusHandler(req, res) {
  const plan = await updateProductionPlanStatus(
    req.params.id,
    req.body?.status,
    req.body,
    req.user
  );
  res.status(200).json({
    success: true,
    message: `Production plan status updated to ${plan.status}.`,
    data: { plan },
  });
}

export async function reviseProductionPlanQuantityHandler(req, res) {
  const plan = await reviseProductionPlanQuantity(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Production plan quantity revised successfully.',
    data: { plan },
  });
}

export async function createProductionBatchHandler(req, res) {
  const batch = await createProductionBatch(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Production batch created successfully.',
    data: { batch },
  });
}

export async function listProductionBatchesHandler(req, res) {
  const result = await listProductionBatches(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getProductionBatchByIdHandler(req, res) {
  const batch = await getProductionBatchById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { batch } });
}

export async function updateProductionBatchHandler(req, res) {
  const batch = await updateProductionBatch(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Production batch updated successfully.',
    data: { batch },
  });
}

export async function updateProductionBatchStatusHandler(req, res) {
  const batch = await updateProductionBatchStatus(
    req.params.id,
    req.body?.status,
    req.user
  );
  res.status(200).json({
    success: true,
    message: `Production batch status updated to ${batch.status}.`,
    data: { batch },
  });
}

export async function createArtisanAssignmentHandler(req, res) {
  const assignment = await createArtisanAssignment(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Artisan assigned to production batch successfully.',
    data: { assignment },
  });
}

export async function listArtisanAssignmentsHandler(req, res) {
  const result = await listArtisanAssignments(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getArtisanAssignmentByIdHandler(req, res) {
  const assignment = await getArtisanAssignmentById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { assignment } });
}

export async function reassignArtisanAssignmentHandler(req, res) {
  const assignment = await reassignArtisanAssignment(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Artisan assignment reassigned successfully.',
    data: { assignment },
  });
}

export async function updateArtisanAssignmentStatusHandler(req, res) {
  const assignment = await updateArtisanAssignmentStatus(
    req.params.id,
    req.body?.status,
    req.user
  );
  res.status(200).json({
    success: true,
    message: `Assignment status updated to ${assignment.status}.`,
    data: { assignment },
  });
}

export async function createProductionTaskHandler(req, res) {
  const task = await createProductionTask(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Production task created successfully.',
    data: { task },
  });
}

export async function listProductionTasksHandler(req, res) {
  const result = await listProductionTasks(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getProductionTaskByIdHandler(req, res) {
  const task = await getProductionTaskById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { task } });
}

export async function updateProductionTaskStatusHandler(req, res) {
  const task = await updateProductionTaskStatus(
    req.params.id,
    req.body?.status,
    req.user
  );
  res.status(200).json({
    success: true,
    message: `Task status updated to ${task.status}.`,
    data: { task },
  });
}

export async function recordBatchProgressHandler(req, res) {
  const result = await recordBatchProgress(req.params.id, req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Production progress recorded successfully.',
    data: result,
  });
}

export async function getBatchProgressHistoryHandler(req, res) {
  const result = await getBatchProgressHistory(req.params.id, req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function allocatePlanMaterialsHandler(req, res) {
  const result = await allocatePlanMaterials(req.params.id, req.user);
  res.status(200).json({
    success: true,
    message: result.idempotentReplay
      ? 'Existing plan material reservations returned.'
      : 'Plan materials reserved successfully.',
    data: result,
  });
}

export async function allocateBatchMaterialsHandler(req, res) {
  const batch = await allocateBatchMaterials(
    req.params.id,
    req.body?.materialAllocations,
    req.user
  );
  res.status(200).json({
    success: true,
    message: 'Batch material allocations saved successfully.',
    data: { batch },
  });
}

export async function consumeBatchMaterialsHandler(req, res) {
  const result = await consumeProductionBatchMaterials(req.params.id, req.user);
  res.status(200).json({
    success: true,
    message: 'Batch materials consumed successfully.',
    data: result,
  });
}

export async function getProductionSummaryReportHandler(req, res) {
  const report = await getProductionSummaryReport(req.query, req.user);
  res.status(200).json({ success: true, data: report });
}
