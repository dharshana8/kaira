import {
  approveBatch,
  approvePlan,
  getQcStats,
  listQcQueue,
  rejectBatch,
} from '../services/qualityControl.service.js';

export async function listQcQueueHandler(req, res) {
  const result = await listQcQueue(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function approveBatchHandler(req, res) {
  const batch = await approveBatch(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Batch approved.', data: { batch } });
}

export async function rejectBatchHandler(req, res) {
  const batch = await rejectBatch(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Batch marked REWORK_REQUIRED.', data: { batch } });
}

export async function approvePlanHandler(req, res) {
  const plan = await approvePlan(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Plan QC approved.', data: { plan } });
}

export async function getQcStatsHandler(req, res) {
  const stats = await getQcStats(req.query, req.user);
  res.status(200).json({ success: true, data: stats });
}
