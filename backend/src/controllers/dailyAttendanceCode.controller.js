import {
  getArtisanTodayStatus,
  getDailyCodeHistory,
  getDailyCodeStatus,
  submitDailyCodeAttendance,
  upsertDailyCode,
} from '../services/dailyAttendanceCode.service.js';

export async function getDailyCodeHandler(req, res) {
  const data = await getDailyCodeStatus(req.query, req.user);
  res.status(200).json({ success: true, data });
}

export async function upsertDailyCodeHandler(req, res) {
  const data = await upsertDailyCode(req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Daily attendance code updated and activated.',
    data,
  });
}

export async function getDailyCodeHistoryHandler(req, res) {
  const data = await getDailyCodeHistory(req.query, req.user);
  res.status(200).json({ success: true, data });
}

export async function getArtisanTodayHandler(req, res) {
  const data = await getArtisanTodayStatus(req.user);
  res.status(200).json({ success: true, data });
}

export async function submitDailyCodeHandler(req, res) {
  const attendance = await submitDailyCodeAttendance(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Attendance marked PRESENT for today.',
    data: { attendance },
  });
}
