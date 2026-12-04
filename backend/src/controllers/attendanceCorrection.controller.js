import {
  approveCorrection,
  cancelCorrection,
  getAttendanceCorrectionHistory,
  getCorrectionById,
  listCorrections,
  listMyCorrections,
  reconcileCorrectionById,
  rejectCorrection,
  resolveConflict,
  submitCorrection,
} from '../services/attendanceCorrection.service.js';

export async function submitCorrectionHandler(req, res) {
  const correction = await submitCorrection(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Attendance correction request submitted successfully.',
    data: { correction },
  });
}

export async function listMyCorrectionsHandler(req, res) {
  const result = await listMyCorrections(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function listCorrectionsHandler(req, res) {
  const result = await listCorrections(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getCorrectionByIdHandler(req, res) {
  const correction = await getCorrectionById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { correction } });
}

export async function getAttendanceCorrectionHistoryHandler(req, res) {
  const corrections = await getAttendanceCorrectionHistory(
    req.params.attendanceId,
    req.user
  );
  res.status(200).json({ success: true, data: { corrections } });
}

export async function cancelCorrectionHandler(req, res) {
  const result = await cancelCorrection(req.params.id, req.user);
  res.status(200).json({
    success: true,
    message: 'Attendance correction request cancelled successfully.',
    data: result,
  });
}

export async function approveCorrectionHandler(req, res) {
  const result = await approveCorrection(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Attendance correction request approved successfully.',
    data: result,
  });
}

export async function rejectCorrectionHandler(req, res) {
  const result = await rejectCorrection(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Attendance correction request rejected successfully.',
    data: result,
  });
}

export async function resolveConflictHandler(req, res) {
  const correction = await resolveConflict(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Attendance correction conflict resolved.',
    data: { correction },
  });
}

export async function reconcileCorrectionHandler(req, res) {
  const result = await reconcileCorrectionById(req.params.id, req.user);
  res.status(200).json({
    success: true,
    message: 'Reconciliation completed.',
    data: result,
  });
}
