import {
  createQCInspection,
  getBatchInspectionHistory,
  getQCInspectionById,
  listQCInspections,
} from '../services/qcInspection.service.js';

export async function createQCInspectionHandler(req, res) {
  const inspection = await createQCInspection(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'QC inspection recorded.',
    data: { inspection },
  });
}

export async function listQCInspectionsHandler(req, res) {
  const result = await listQCInspections(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getBatchInspectionHistoryHandler(req, res) {
  const result = await getBatchInspectionHistory(req.params.batchId, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getQCInspectionByIdHandler(req, res) {
  const inspection = await getQCInspectionById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { inspection } });
}
