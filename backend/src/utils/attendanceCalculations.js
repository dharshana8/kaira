import { DEFAULT_SHIFT_POLICY, TIME_HH_MM_REGEX } from '../models/shiftPolicy.model.js';
import { AppError } from './appError.js';

function getFormatter(timezone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
}

function getZonedParts(date, timezone) {
  const parts = getFormatter(timezone).formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  return map;
}

/**
 * Validates an IANA timezone string using Intl.DateTimeFormat.
 *
 * @param {string} timezone
 */
export function assertValidTimezone(timezone) {
  if (!timezone || typeof timezone !== 'string' || !timezone.trim()) {
    throw new AppError('timezone is required.', 400);
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone.trim() });
  } catch {
    throw new AppError(`Invalid IANA timezone "${timezone}".`, 400);
  }
}

/**
 * Formats an instant as YYYY-MM-DD in the specified IANA timezone.
 *
 * @param {Date} date
 * @param {string} timezone
 * @returns {string}
 */
export function getLocalDateString(date, timezone) {
  const { year, month, day } = getZonedParts(date, timezone);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Adds a signed integer number of calendar days to a YYYY-MM-DD string.
 *
 * @param {string} dateStr
 * @param {number} days
 * @returns {string}
 */
export function addDaysToDateString(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Converts a local (YYYY-MM-DD, HH:mm) wall-clock timestamp in `timezone` to a UTC Date.
 *
 * @param {string} dateStr
 * @param {string} timeHHMM
 * @param {string} timezone
 * @returns {Date}
 */
export function zonedDateTimeToUtc(dateStr, timeHHMM, timezone) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeHHMM.split(':').map(Number);
  const guessUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);

  const p1 = getZonedParts(new Date(guessUtcMs), timezone);
  const localAsUtc1 = Date.UTC(p1.year, p1.month - 1, p1.day, p1.hour, p1.minute, p1.second);
  const offset1 = localAsUtc1 - guessUtcMs;
  const candidateMs = guessUtcMs - offset1;

  const p2 = getZonedParts(new Date(candidateMs), timezone);
  const localAsUtc2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute, p2.second);
  const offset2 = localAsUtc2 - candidateMs;

  return new Date(guessUtcMs - offset2);
}

/**
 * Validates and normalizes ShiftPolicy input values according to v1.2 threshold rules.
 *
 * @param {Record<string, unknown>} payload
 * @param {Record<string, unknown>} [existing]
 */
export function validateShiftPolicyPayload(payload = {}, existing = DEFAULT_SHIFT_POLICY) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  const shiftStartTime =
    payload.shiftStartTime !== undefined
      ? String(payload.shiftStartTime).trim()
      : existing.shiftStartTime;
  const shiftEndTime =
    payload.shiftEndTime !== undefined
      ? String(payload.shiftEndTime).trim()
      : existing.shiftEndTime;

  if (!TIME_HH_MM_REGEX.test(shiftStartTime)) {
    throw new AppError('shiftStartTime must be in HH:mm (24-hour) format.', 400);
  }
  if (!TIME_HH_MM_REGEX.test(shiftEndTime)) {
    throw new AppError('shiftEndTime must be in HH:mm (24-hour) format.', 400);
  }
  if (shiftStartTime === shiftEndTime) {
    throw new AppError('shiftStartTime and shiftEndTime cannot be identical.', 400);
  }

  const crossesMidnight = shiftEndTime <= shiftStartTime;

  const earlyCheckInBufferMinutes =
    payload.earlyCheckInBufferMinutes !== undefined
      ? payload.earlyCheckInBufferMinutes
      : existing.earlyCheckInBufferMinutes;
  const graceMinutes =
    payload.graceMinutes !== undefined ? payload.graceMinutes : existing.graceMinutes;
  const standardWorkMinutes =
    payload.standardWorkMinutes !== undefined
      ? payload.standardWorkMinutes
      : existing.standardWorkMinutes;
  const fullDayThresholdMinutes =
    payload.fullDayThresholdMinutes !== undefined
      ? payload.fullDayThresholdMinutes
      : existing.fullDayThresholdMinutes;
  const halfDayThresholdMinutes =
    payload.halfDayThresholdMinutes !== undefined
      ? payload.halfDayThresholdMinutes
      : existing.halfDayThresholdMinutes;
  const maxBreakMinutes =
    payload.maxBreakMinutes !== undefined
      ? payload.maxBreakMinutes
      : existing.maxBreakMinutes;
  const timezone =
    payload.timezone !== undefined ? String(payload.timezone).trim() : existing.timezone;

  assertValidTimezone(timezone);

  const intChecks = [
    ['earlyCheckInBufferMinutes', earlyCheckInBufferMinutes, 0, 240],
    ['graceMinutes', graceMinutes, 0, 120],
    ['standardWorkMinutes', standardWorkMinutes, 60, 960],
    ['fullDayThresholdMinutes', fullDayThresholdMinutes, 30, 960],
    ['halfDayThresholdMinutes', halfDayThresholdMinutes, 15, 960],
    ['maxBreakMinutes', maxBreakMinutes, 0, 180],
  ];

  for (const [label, val, min, max] of intChecks) {
    if (typeof val !== 'number' || !Number.isInteger(val) || val < min || val > max) {
      throw new AppError(`${label} must be an integer between ${min} and ${max}.`, 400);
    }
  }

  if (halfDayThresholdMinutes >= fullDayThresholdMinutes) {
    throw new AppError(
      'halfDayThresholdMinutes must be strictly less than fullDayThresholdMinutes.',
      400
    );
  }
  if (fullDayThresholdMinutes > standardWorkMinutes) {
    throw new AppError(
      'fullDayThresholdMinutes cannot exceed standardWorkMinutes.',
      400
    );
  }

  return {
    shiftStartTime,
    shiftEndTime,
    crossesMidnight,
    earlyCheckInBufferMinutes,
    graceMinutes,
    standardWorkMinutes,
    fullDayThresholdMinutes,
    halfDayThresholdMinutes,
    maxBreakMinutes,
    timezone,
  };
}

/**
 * Builds an immutable ShiftPolicy snapshot object for ArtisanAttendance.
 *
 * @param {Record<string, any>} policy
 */
export function buildShiftPolicySnapshot(policy) {
  return {
    shiftStartTime: policy.shiftStartTime,
    shiftEndTime: policy.shiftEndTime,
    crossesMidnight: Boolean(policy.crossesMidnight),
    earlyCheckInBufferMinutes: policy.earlyCheckInBufferMinutes,
    graceMinutes: policy.graceMinutes,
    standardWorkMinutes: policy.standardWorkMinutes,
    fullDayThresholdMinutes: policy.fullDayThresholdMinutes,
    halfDayThresholdMinutes: policy.halfDayThresholdMinutes,
    maxBreakMinutes: policy.maxBreakMinutes,
    timezone: policy.timezone,
  };
}

/**
 * Deterministically resolves attendanceDate and shift window [shiftStart, shiftEnd]
 * for standard and overnight (crossesMidnight) shifts per v1.2 specification.
 *
 * @param {Date} checkInTime
 * @param {Record<string, any>} policy
 * @returns {{ attendanceDate: string, shiftStart: Date, shiftEnd: Date }}
 */
export function resolveAttendanceDateAndShiftWindow(checkInTime, policy) {
  const dLocal = getLocalDateString(checkInTime, policy.timezone);

  if (!policy.crossesMidnight) {
    const shiftStart = zonedDateTimeToUtc(dLocal, policy.shiftStartTime, policy.timezone);
    const shiftEnd = zonedDateTimeToUtc(dLocal, policy.shiftEndTime, policy.timezone);
    return { attendanceDate: dLocal, shiftStart, shiftEnd };
  }

  const bufferMs = policy.earlyCheckInBufferMinutes * 60000;
  const nowMs = checkInTime.getTime();

  // 1. Check previous business date's overnight shift window
  const dPrev = addDaysToDateString(dLocal, -1);
  const prevStart = zonedDateTimeToUtc(dPrev, policy.shiftStartTime, policy.timezone);
  const prevEnd = zonedDateTimeToUtc(dLocal, policy.shiftEndTime, policy.timezone);
  const prevWindowOpenMs = prevStart.getTime() - bufferMs;

  if (nowMs >= prevWindowOpenMs && nowMs < prevEnd.getTime()) {
    return { attendanceDate: dPrev, shiftStart: prevStart, shiftEnd: prevEnd };
  }

  // 2. Check current business date's overnight shift window
  const dNext = addDaysToDateString(dLocal, 1);
  const currStart = zonedDateTimeToUtc(dLocal, policy.shiftStartTime, policy.timezone);
  const currEnd = zonedDateTimeToUtc(dNext, policy.shiftEndTime, policy.timezone);
  const currWindowOpenMs = currStart.getTime() - bufferMs;

  if (nowMs >= currWindowOpenMs && nowMs < currEnd.getTime()) {
    return { attendanceDate: dLocal, shiftStart: currStart, shiftEnd: currEnd };
  }

  throw new AppError(
    'Check-in timestamp is outside the eligible overnight shift window.',
    400
  );
}

/**
 * Computes late arrival flag and minutes against actual shiftStart + graceMinutes.
 *
 * @param {Date} checkInTime
 * @param {Date} shiftStart
 * @param {number} graceMinutes
 */
export function computeLateness(checkInTime, shiftStart, graceMinutes) {
  const graceDeadlineMs = shiftStart.getTime() + graceMinutes * 60000;
  const isLate = checkInTime.getTime() > graceDeadlineMs;
  const lateByMinutes = isLate
    ? Math.max(1, Math.round((checkInTime.getTime() - shiftStart.getTime()) / 60000))
    : 0;

  return { isLate, lateByMinutes };
}

/**
 * Computes gross, break, excess break, net, early departure, overtime, and status
 * using the stored shiftPolicySnapshot.
 */
export function computeCheckoutMetrics({
  attendanceDate,
  checkInTime,
  checkOutTime,
  breaks = [],
  snapshot,
}) {
  const grossMinutes = Math.max(
    0,
    Math.round((checkOutTime.getTime() - checkInTime.getTime()) / 60000)
  );
  const totalBreakMinutes = breaks.reduce(
    (sum, b) => sum + (Number(b.durationMinutes) || 0),
    0
  );
  const excessBreakMinutes = Math.max(0, totalBreakMinutes - snapshot.maxBreakMinutes);
  const isBreakExceeded = excessBreakMinutes > 0;
  const netWorkedMinutes = Math.max(0, grossMinutes - totalBreakMinutes);

  const shiftEndDate = snapshot.crossesMidnight
    ? addDaysToDateString(attendanceDate, 1)
    : attendanceDate;
  const shiftEnd = zonedDateTimeToUtc(
    shiftEndDate,
    snapshot.shiftEndTime,
    snapshot.timezone
  );

  const isEarlyDeparture = checkOutTime.getTime() < shiftEnd.getTime();
  const earlyDepartureMinutes = isEarlyDeparture
    ? Math.max(1, Math.round((shiftEnd.getTime() - checkOutTime.getTime()) / 60000))
    : 0;

  const overtimeMinutes = Math.max(0, netWorkedMinutes - snapshot.standardWorkMinutes);

  let status = 'CHECKED_OUT';
  if (netWorkedMinutes >= snapshot.fullDayThresholdMinutes) {
    status = 'PRESENT';
  } else if (netWorkedMinutes >= snapshot.halfDayThresholdMinutes) {
    status = 'HALF_DAY';
  }

  return {
    grossMinutes,
    totalBreakMinutes,
    excessBreakMinutes,
    isBreakExceeded,
    netWorkedMinutes,
    isEarlyDeparture,
    earlyDepartureMinutes,
    overtimeMinutes,
    status,
  };
}
