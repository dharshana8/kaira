import {
  checkInArtisan,
  checkOutArtisan,
  endArtisanBreak,
  getAttendanceById,
  getShiftPolicy,
  listAttendanceRecords,
  listMyAttendance,
  startArtisanBreak,
  upsertShiftPolicy,
} from '../services/attendance.service.js';

export async function upsertShiftPolicyHandler(req, res) {
  const policy = await upsertShiftPolicy(req.params.clusterId, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Shift policy saved successfully.',
    data: { policy },
  });
}

export async function getShiftPolicyHandler(req, res) {
  const policy = await getShiftPolicy(req.params.clusterId, req.user);
  res.status(200).json({ success: true, data: { policy } });
}

export async function checkInHandler(req, res) {
  const attendance = await checkInArtisan(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Checked in successfully.',
    data: { attendance },
  });
}

export async function checkOutHandler(req, res) {
  const attendance = await checkOutArtisan(req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Checked out successfully.',
    data: { attendance },
  });
}

export async function startBreakHandler(req, res) {
  const attendance = await startArtisanBreak(req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Break started successfully.',
    data: { attendance },
  });
}

export async function endBreakHandler(req, res) {
  const attendance = await endArtisanBreak(req.user);
  res.status(200).json({
    success: true,
    message: 'Break ended successfully.',
    data: { attendance },
  });
}

export async function listMyAttendanceHandler(req, res) {
  const result = await listMyAttendance(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function listAttendanceHandler(req, res) {
  const result = await listAttendanceRecords(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getAttendanceByIdHandler(req, res) {
  const attendance = await getAttendanceById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { attendance } });
}
