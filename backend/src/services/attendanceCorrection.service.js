import { randomUUID } from 'node:crypto';
import { Artisan } from '../models/artisan.model.js';
import {
  ArtisanAttendance,
  BREAK_TYPES,
} from '../models/artisanAttendance.model.js';
import {
  AttendanceCorrectionRequest,
  CORRECTION_REQUEST_TYPES,
  CORRECTION_STATUSES,
} from '../models/attendanceCorrection.model.js';
import { Cluster } from '../models/cluster.model.js';
import { AppError } from '../utils/appError.js';
import { computeCheckoutMetrics } from '../utils/attendanceCalculations.js';
import { isTransactionUnsupportedError, runWithTransactionFallback } from '../utils/transaction.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import {
  acquireResolutionLock,
  releaseResolutionLock,
  updateGuardedAttendance,
} from './attendanceMutation.service.js';
import { assertClusterAccess } from './cluster.service.js';

const MAX_CORRECTION_SESSION_MS = 24 * 60 * 60 * 1000;
const MAX_CORRECTION_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function populateCorrectionQuery(query) {
  return query
    .populate({
      path: 'artisan',
      select: 'artisanCode employmentStatus cluster user',
      populate: { path: 'user', select: 'name email role' },
    })
    .populate('cluster', 'clusterName clusterCode')
    .populate('submittedBy', 'name email role')
    .populate('reviewedBy', 'name email role')
    .populate('cancelledBy', 'name email role');
}

function buildPreviousSnapshot(attendance) {
  return {
    checkInTime: attendance.checkInTime || null,
    checkOutTime: attendance.checkOutTime || null,
    status: attendance.status,
    approvalStatus: attendance.approvalStatus,
    breaks: (attendance.breaks || []).map((b) => ({
      _id: b._id,
      startTime: b.startTime,
      endTime: b.endTime || null,
      durationMinutes: b.durationMinutes || 0,
      breakType: b.breakType || 'OTHER',
      notes: b.notes,
    })),
    totalBreakMinutes: attendance.totalBreakMinutes || 0,
    excessBreakMinutes: attendance.excessBreakMinutes || 0,
    isBreakExceeded: Boolean(attendance.isBreakExceeded),
    grossMinutes: attendance.grossMinutes || 0,
    netWorkedMinutes: attendance.netWorkedMinutes || 0,
    overtimeMinutes: attendance.overtimeMinutes || 0,
    isLate: Boolean(attendance.isLate),
    lateByMinutes: attendance.lateByMinutes || 0,
    isEarlyDeparture: Boolean(attendance.isEarlyDeparture),
    earlyDepartureMinutes: attendance.earlyDepartureMinutes || 0,
    attendanceVersionAtSubmission: attendance.__v,
  };
}

function validateMissedCheckOutRequest(attendance, payload, now) {
  if (!attendance.checkInTime) {
    throw new AppError('Cannot submit MISSED_CHECK_OUT without a checkInTime.', 400);
  }
  if (
    attendance.checkOutTime !== null ||
    !['CHECKED_IN', 'ON_BREAK'].includes(attendance.status)
  ) {
    throw new AppError(
      `MISSED_CHECK_OUT is only allowed for open sessions (current status: ${attendance.status}).`,
      400
    );
  }

  const rawOut = payload?.requestedCheckOutTime;
  if (!rawOut) {
    throw new AppError('requestedCheckOutTime is required for MISSED_CHECK_OUT.', 400);
  }
  const checkOutTime = new Date(rawOut);
  if (Number.isNaN(checkOutTime.getTime())) {
    throw new AppError('Invalid requestedCheckOutTime format.', 400);
  }
  if (checkOutTime.getTime() > now.getTime()) {
    throw new AppError('requestedCheckOutTime cannot be in the future.', 400);
  }
  if (checkOutTime.getTime() <= attendance.checkInTime.getTime()) {
    throw new AppError('requestedCheckOutTime must be after checkInTime.', 400);
  }
  if (checkOutTime.getTime() - attendance.checkInTime.getTime() > MAX_CORRECTION_SESSION_MS) {
    throw new AppError(
      'Actual session duration (requestedCheckOutTime - checkInTime) cannot exceed 24 hours.',
      400
    );
  }

  for (const b of attendance.breaks || []) {
    if (checkOutTime.getTime() < new Date(b.startTime).getTime()) {
      throw new AppError(
        'requestedCheckOutTime cannot be earlier than an existing break startTime.',
        400
      );
    }
    if (b.endTime && checkOutTime.getTime() < new Date(b.endTime).getTime()) {
      throw new AppError(
        'requestedCheckOutTime cannot be earlier than an existing break endTime.',
        400
      );
    }
  }

  return { checkOutTime };
}

function validateBreakAdjustmentRequest(attendance, payload, now) {
  if (!attendance.checkInTime) {
    throw new AppError('Cannot submit BREAK_ADJUSTMENT without a checkInTime.', 400);
  }
  if (attendance.status === 'ON_BREAK') {
    throw new AppError(
      'Cannot submit BREAK_ADJUSTMENT while a break is currently open. End the break or submit MISSED_CHECK_OUT first.',
      400
    );
  }
  if (!['CHECKED_IN', 'CHECKED_OUT', 'PRESENT', 'HALF_DAY'].includes(attendance.status)) {
    throw new AppError(
      `BREAK_ADJUSTMENT is not allowed for attendance in "${attendance.status}" status.`,
      400
    );
  }

  const rawBreaks = payload?.requestedBreaks;
  if (!Array.isArray(rawBreaks)) {
    throw new AppError('requestedBreaks must be an array.', 400);
  }

  const upperBoundMs = attendance.checkOutTime
    ? attendance.checkOutTime.getTime()
    : now.getTime();
  const checkInMs = attendance.checkInTime.getTime();

  const normalized = rawBreaks.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new AppError(`requestedBreaks[${idx}] must be an object.`, 400);
    }
    const startTime = new Date(item.startTime);
    const endTime = new Date(item.endTime);
    if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) {
      throw new AppError(`requestedBreaks[${idx}] has invalid startTime or endTime.`, 400);
    }
    if (endTime.getTime() <= startTime.getTime()) {
      throw new AppError(`requestedBreaks[${idx}] endTime must be after startTime.`, 400);
    }
    if (startTime.getTime() < checkInMs || endTime.getTime() > upperBoundMs) {
      throw new AppError(
        `requestedBreaks[${idx}] must fall within [checkInTime, checkOutTime/now].`,
        400
      );
    }

    const breakType = item.breakType
      ? String(item.breakType).trim().toUpperCase()
      : 'OTHER';
    if (!BREAK_TYPES.includes(breakType)) {
      throw new AppError(
        `Invalid breakType "${item.breakType}" in requestedBreaks[${idx}].`,
        400
      );
    }

    return {
      startTime,
      endTime,
      breakType,
      notes: item.notes ? String(item.notes).trim() : undefined,
    };
  });

  normalized.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  for (let i = 0; i < normalized.length - 1; i += 1) {
    if (normalized[i].endTime.getTime() > normalized[i + 1].startTime.getTime()) {
      throw new AppError('requestedBreaks cannot contain overlapping break intervals.', 400);
    }
  }

  return { breaks: normalized };
}

/**
 * Submits a MISSED_CHECK_OUT or BREAK_ADJUSTMENT correction request for the authenticated ARTISAN.
 */
export async function submitCorrection(payload, requester) {
  const { attendanceId, requestType: rawType, reason } = payload || {};
  validateObjectId(attendanceId, 'attendance ID');

  const requestType = rawType ? String(rawType).trim().toUpperCase() : '';
  if (!CORRECTION_REQUEST_TYPES.includes(requestType)) {
    throw new AppError(
      `Invalid requestType "${rawType}". Allowed: ${CORRECTION_REQUEST_TYPES.join(', ')}.`,
      400
    );
  }
  if (!reason || typeof reason !== 'string' || reason.trim().length < 5) {
    throw new AppError('reason is required and must be at least 5 characters.', 400);
  }

  const artisan = await Artisan.findOne({ user: requester._id });
  if (!artisan) {
    throw new AppError('Artisan profile not found for authenticated user.', 403);
  }

  const attendance = await ArtisanAttendance.findById(attendanceId);
  if (!attendance) {
    throw new AppError('Attendance record not found.', 404);
  }
  if (attendance.artisan.toString() !== artisan._id.toString()) {
    throw new AppError(
      'Access denied. You can only submit corrections for your own attendance.',
      403
    );
  }

  const now = new Date();
  if (
    !attendance.checkInTime ||
    now.getTime() - attendance.checkInTime.getTime() > MAX_CORRECTION_AGE_MS
  ) {
    throw new AppError(
      'Correction submission window (30 days from check-in) has expired.',
      400
    );
  }

  const requestedChanges =
    requestType === 'MISSED_CHECK_OUT'
      ? validateMissedCheckOutRequest(attendance, payload, now)
      : validateBreakAdjustmentRequest(attendance, payload, now);

  const previousSnapshot = buildPreviousSnapshot(attendance);
  const V0 = attendance.__v;
  const opId = randomUUID();

  const createdId = await runWithTransactionFallback(
    async (session) => {
      try {
        const [corr] = await AttendanceCorrectionRequest.create(
          [
            {
              artisan: artisan._id,
              user: requester._id,
              cluster: attendance.cluster,
              attendance: attendance._id,
              attendanceDate: attendance.attendanceDate,
              requestType,
              reason: reason.trim(),
              previousSnapshot,
              requestedChanges,
              attendanceVersionAfterCorrectionRequest: V0 + 1,
              status: 'PENDING',
              syncState: 'SYNCED',
              activeOperation: null,
              submittedAt: now,
              submittedBy: requester._id,
            },
          ],
          { session }
        );

        await updateGuardedAttendance({
          attendanceId: attendance._id,
          expectedVersion: V0,
          setFields: {
            approvalStatus: 'CORRECTION_REQUESTED',
            lastCorrectionOperationId: opId,
          },
          actorId: requester._id,
          now,
          session,
          conflictMessage:
            'Attendance record was modified concurrently. Please retry submission.',
        });

        return corr._id;
      } catch (err) {
        if (err.code === 11000) {
          throw new AppError(
            'A PENDING correction request already exists for this attendance record.',
            409
          );
        }
        throw err;
      }
    },
    async () => {
      let corr;
      try {
        corr = await AttendanceCorrectionRequest.create({
          artisan: artisan._id,
          user: requester._id,
          cluster: attendance.cluster,
          attendance: attendance._id,
          attendanceDate: attendance.attendanceDate,
          requestType,
          reason: reason.trim(),
          previousSnapshot,
          requestedChanges,
          attendanceVersionAfterCorrectionRequest: null,
          status: 'PENDING',
          syncState: 'SYNC_PENDING_SUBMIT',
          activeOperation: {
            operationId: opId,
            action: 'SUBMIT',
            expectedBeforeVersion: V0,
            expectedAfterVersion: V0 + 1,
            startedAt: now,
          },
          submittedAt: now,
          submittedBy: requester._id,
        });
      } catch (err) {
        if (err.code === 11000) {
          throw new AppError(
            'A PENDING correction request already exists for this attendance record.',
            409
          );
        }
        throw err;
      }

      try {
        await updateGuardedAttendance({
          attendanceId: attendance._id,
          expectedVersion: V0,
          setFields: {
            approvalStatus: 'CORRECTION_REQUESTED',
            lastCorrectionOperationId: opId,
          },
          actorId: requester._id,
          now,
          conflictMessage:
            'Attendance record was modified concurrently. Please retry submission.',
        });
      } catch (err) {
        // Confirmed failure (AppError 4xx) -> delete unapplied SYNC_PENDING_SUBMIT (never PENDING + SYNCED)
        if (err instanceof AppError && err.statusCode < 500 && !isTransactionUnsupportedError(err)) {
          await AttendanceCorrectionRequest.deleteOne({
            _id: corr._id,
            syncState: 'SYNC_PENDING_SUBMIT',
          }).catch(() => {});
        }
        // Unknown outcome -> keep SYNC_PENDING_SUBMIT intact for reconcileIncompleteCorrections()
        throw err;
      }

      await AttendanceCorrectionRequest.findOneAndUpdate(
        {
          _id: corr._id,
          syncState: 'SYNC_PENDING_SUBMIT',
          'activeOperation.operationId': opId,
        },
        {
          $set: {
            syncState: 'SYNCED',
            attendanceVersionAfterCorrectionRequest: V0 + 1,
            activeOperation: null,
          },
        }
      );

      return corr._id;
    }
  );

  return populateCorrectionQuery(AttendanceCorrectionRequest.findById(createdId));
}

export async function listMyCorrections(query, requester) {
  const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
  if (!artisan) {
    throw new AppError('Artisan profile not found.', 403);
  }

  const { page, limit, skip } = parsePagination(query);
  const filter = { artisan: artisan._id };
  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!CORRECTION_STATUSES.includes(status)) {
      throw new AppError(`Invalid status filter: ${status}`, 400);
    }
    filter.status = status;
  }
  if (query.requestType) {
    const rt = String(query.requestType).trim().toUpperCase();
    if (!CORRECTION_REQUEST_TYPES.includes(rt)) {
      throw new AppError(`Invalid requestType filter: ${rt}`, 400);
    }
    filter.requestType = rt;
  }

  const [corrections, total] = await Promise.all([
    populateCorrectionQuery(
      AttendanceCorrectionRequest.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
    ),
    AttendanceCorrectionRequest.countDocuments(filter),
  ]);

  return {
    corrections,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function listCorrections(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managed.map((c) => c._id.toString());
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError('Access denied. Cannot view corrections for another cluster.', 403);
      }
      filter.cluster = query.cluster;
    } else {
      filter.cluster = { $in: managed.map((c) => c._id) };
    }
  } else if (
    requester.role === 'SUPER_ADMIN' ||
    requester.role === 'FINANCE_MANAGER' ||
    requester.role === 'QUALITY_INSPECTOR'
  ) {
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      filter.cluster = query.cluster;
    }
  } else {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.artisan) {
    validateObjectId(query.artisan, 'artisan ID');
    filter.artisan = query.artisan;
  }
  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!CORRECTION_STATUSES.includes(status)) {
      throw new AppError(`Invalid status filter: ${status}`, 400);
    }
    filter.status = status;
  }

  const [corrections, total] = await Promise.all([
    populateCorrectionQuery(
      AttendanceCorrectionRequest.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
    ),
    AttendanceCorrectionRequest.countDocuments(filter),
  ]);

  return {
    corrections,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function getCorrectionById(correctionId, requester) {
  validateObjectId(correctionId, 'correction ID');
  const correction = await populateCorrectionQuery(
    AttendanceCorrectionRequest.findById(correctionId)
  );
  if (!correction) {
    throw new AppError('AttendanceCorrectionRequest not found.', 404);
  }

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan || artisan._id.toString() !== correction.artisan._id.toString()) {
      throw new AppError('Access denied. You can only view your own corrections.', 403);
    }
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(correction.cluster._id || correction.cluster);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'FINANCE_MANAGER' &&
    requester.role !== 'QUALITY_INSPECTOR'
  ) {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  return correction;
}

export async function getAttendanceCorrectionHistory(attendanceId, requester) {
  validateObjectId(attendanceId, 'attendance ID');
  const attendance = await ArtisanAttendance.findById(attendanceId).select('artisan cluster');
  if (!attendance) {
    throw new AppError('Attendance record not found.', 404);
  }

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan || artisan._id.toString() !== attendance.artisan.toString()) {
      throw new AppError('Access denied. You can only view your own correction history.', 403);
    }
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(attendance.cluster);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'FINANCE_MANAGER' &&
    requester.role !== 'QUALITY_INSPECTOR'
  ) {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  return populateCorrectionQuery(
    AttendanceCorrectionRequest.find({ attendance: attendance._id }).sort({ createdAt: -1 })
  );
}

/**
 * Cancels a PENDING correction request by the submitting ARTISAN.
 */
export async function cancelCorrection(correctionId, requester) {
  validateObjectId(correctionId, 'correction ID');

  const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
  if (!artisan) {
    throw new AppError('Artisan profile not found.', 403);
  }

  const existing = await AttendanceCorrectionRequest.findById(correctionId);
  if (!existing) {
    throw new AppError('AttendanceCorrectionRequest not found.', 404);
  }
  if (existing.artisan.toString() !== artisan._id.toString()) {
    throw new AppError('Access denied. You can only cancel your own correction.', 403);
  }
  if (existing.status !== 'PENDING' || existing.syncState !== 'SYNCED') {
    throw new AppError(
      `Cannot cancel correction in status "${existing.status}" (syncState: ${existing.syncState}).`,
      409
    );
  }

  const now = new Date();
  const opId = randomUUID();
  const expectedBefore = existing.attendanceVersionAfterCorrectionRequest;

  await runWithTransactionFallback(
    async (session) => {
      const claimed = await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: existing._id, status: 'PENDING', syncState: 'SYNCED' },
        {
          $set: {
            status: 'CANCELLED',
            syncState: 'SYNCED',
            cancelledAt: now,
            cancelledBy: requester._id,
            activeOperation: null,
          },
        },
        { returnDocument: 'after', session }
      );
      if (!claimed) {
        throw new AppError('Correction is no longer PENDING.', 409);
      }

      await updateGuardedAttendance({
        attendanceId: existing.attendance,
        expectedVersion: expectedBefore,
        extraFilter: { approvalStatus: 'CORRECTION_REQUESTED' },
        setFields: {
          approvalStatus: existing.previousSnapshot.approvalStatus,
          lastCorrectionOperationId: opId,
        },
        actorId: requester._id,
        now,
        session,
        conflictMessage: 'Attendance was modified concurrently during cancellation.',
      });
    },
    async () => {
      const claimed = await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: existing._id, status: 'PENDING', syncState: 'SYNCED' },
        {
          $set: {
            status: 'CANCELLED',
            syncState: 'SYNC_PENDING_CANCEL',
            cancelledAt: now,
            cancelledBy: requester._id,
            activeOperation: {
              operationId: opId,
              action: 'CANCEL',
              expectedBeforeVersion: expectedBefore,
              expectedAfterVersion: expectedBefore + 1,
              startedAt: now,
            },
          },
        },
        { returnDocument: 'after' }
      );
      if (!claimed) {
        throw new AppError('Correction is no longer PENDING.', 409);
      }

      try {
        await updateGuardedAttendance({
          attendanceId: existing.attendance,
          expectedVersion: expectedBefore,
          extraFilter: { approvalStatus: 'CORRECTION_REQUESTED' },
          setFields: {
            approvalStatus: existing.previousSnapshot.approvalStatus,
            lastCorrectionOperationId: opId,
          },
          actorId: requester._id,
          now,
          conflictMessage: 'Attendance was modified concurrently during cancellation.',
        });
      } catch (err) {
        if (err instanceof AppError && err.statusCode < 500) {
          await AttendanceCorrectionRequest.findOneAndUpdate(
            {
              _id: existing._id,
              status: 'CANCELLED',
              syncState: 'SYNC_PENDING_CANCEL',
              'activeOperation.operationId': opId,
            },
            {
              $set: {
                status: 'PENDING',
                syncState: 'SYNCED',
                cancelledAt: null,
                cancelledBy: null,
                activeOperation: null,
              },
            }
          ).catch(() => {});
        }
        throw err;
      }

      await AttendanceCorrectionRequest.findOneAndUpdate(
        {
          _id: existing._id,
          status: 'CANCELLED',
          syncState: 'SYNC_PENDING_CANCEL',
          'activeOperation.operationId': opId,
        },
        { $set: { syncState: 'SYNCED', activeOperation: null } }
      );
    }
  );

  const [correction, attendance] = await Promise.all([
    populateCorrectionQuery(AttendanceCorrectionRequest.findById(existing._id)),
    ArtisanAttendance.findById(existing.attendance),
  ]);

  return { correction, attendance };
}

async function assertReviewerAccess(correction, requester) {
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(correction.cluster);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
  } else if (requester.role !== 'SUPER_ADMIN') {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (
    correction.submittedBy.toString() === requester._id.toString() ||
    correction.user.toString() === requester._id.toString()
  ) {
    throw new AppError(
      'Self-approval or self-rejection of attendance corrections is prohibited.',
      403
    );
  }

  const reviewerArtisan = await Artisan.findOne({ user: requester._id }).select('_id');
  if (reviewerArtisan && reviewerArtisan._id.toString() === correction.artisan.toString()) {
    throw new AppError(
      'Self-approval or self-rejection of attendance corrections is prohibited.',
      403
    );
  }
}

function buildMissedCheckoutUpdateFields(attendance, requestedCheckOutTime, requesterId, now) {
  const updatedBreaks = (attendance.breaks || []).map((b) => {
    const plain = b.toObject ? b.toObject() : { ...b };
    if (!plain.endTime) {
      plain.endTime = requestedCheckOutTime;
      plain.durationMinutes = Math.max(
        0,
        Math.round(
          (requestedCheckOutTime.getTime() - new Date(plain.startTime).getTime()) / 60000
        )
      );
    }
    return plain;
  });

  const metrics = computeCheckoutMetrics({
    attendanceDate: attendance.attendanceDate,
    checkInTime: attendance.checkInTime,
    checkOutTime: requestedCheckOutTime,
    breaks: updatedBreaks,
    snapshot: attendance.shiftPolicySnapshot,
  });

  return {
    breaks: updatedBreaks,
    checkOutTime: requestedCheckOutTime,
    ...metrics,
    approvalStatus: 'APPROVED',
    approvedBy: requesterId,
    approvedAt: now,
  };
}

function buildBreakAdjustmentUpdateFields(attendance, requestedBreaks, requesterId, now) {
  const updatedBreaks = (requestedBreaks || []).map((b) => {
    const startTime = new Date(b.startTime);
    const endTime = new Date(b.endTime);
    const durationMinutes = Math.max(
      0,
      Math.round((endTime.getTime() - startTime.getTime()) / 60000)
    );
    return {
      startTime,
      endTime,
      durationMinutes,
      breakType: b.breakType || 'OTHER',
      ...(b.notes ? { notes: b.notes } : {}),
    };
  });

  if (attendance.checkOutTime) {
    const metrics = computeCheckoutMetrics({
      attendanceDate: attendance.attendanceDate,
      checkInTime: attendance.checkInTime,
      checkOutTime: attendance.checkOutTime,
      breaks: updatedBreaks,
      snapshot: attendance.shiftPolicySnapshot,
    });
    return {
      breaks: updatedBreaks,
      ...metrics,
      approvalStatus: 'APPROVED',
      approvedBy: requesterId,
      approvedAt: now,
    };
  }

  const totalBreakMinutes = updatedBreaks.reduce(
    (sum, b) => sum + (Number(b.durationMinutes) || 0),
    0
  );
  const maxBreak = attendance.shiftPolicySnapshot.maxBreakMinutes;
  const excessBreakMinutes = Math.max(0, totalBreakMinutes - maxBreak);
  return {
    breaks: updatedBreaks,
    totalBreakMinutes,
    excessBreakMinutes,
    isBreakExceeded: excessBreakMinutes > 0,
    approvalStatus: 'APPROVED',
    approvedBy: requesterId,
    approvedAt: now,
  };
}

/**
 * Approves a PENDING MISSED_CHECK_OUT correction request.
 */
export async function approveCorrection(correctionId, payload, requester) {
  validateObjectId(correctionId, 'correction ID');

  const existing = await AttendanceCorrectionRequest.findById(correctionId);
  if (!existing) {
    throw new AppError('AttendanceCorrectionRequest not found.', 404);
  }

  await assertReviewerAccess(existing, requester);

  if (!['MISSED_CHECK_OUT', 'BREAK_ADJUSTMENT'].includes(existing.requestType)) {
    throw new AppError(
      `Approval for requestType "${existing.requestType}" is not supported.`,
      400
    );
  }
  if (existing.status !== 'PENDING' || existing.syncState !== 'SYNCED') {
    throw new AppError(
      `Cannot approve correction in status "${existing.status}" (syncState: ${existing.syncState}).`,
      409
    );
  }

  const attendance = await ArtisanAttendance.findById(existing.attendance);
  if (!attendance) {
    throw new AppError('Associated ArtisanAttendance record not found.', 404);
  }

  const now = new Date();
  const opId = randomUUID();
  const expectedBefore = existing.attendanceVersionAfterCorrectionRequest;
  const reviewerComments = payload?.reviewerComments
    ? String(payload.reviewerComments).trim()
    : undefined;

  const isMissedCheckout = existing.requestType === 'MISSED_CHECK_OUT';
  const updateFields = isMissedCheckout
    ? buildMissedCheckoutUpdateFields(
        attendance,
        new Date(existing.requestedChanges.checkOutTime),
        requester._id,
        now
      )
    : buildBreakAdjustmentUpdateFields(
        attendance,
        existing.requestedChanges.breaks,
        requester._id,
        now
      );

  const attendanceExtraFilter = isMissedCheckout
    ? {
        approvalStatus: 'CORRECTION_REQUESTED',
        checkOutTime: null,
        status: { $in: ['CHECKED_IN', 'ON_BREAK'] },
      }
    : {
        approvalStatus: 'CORRECTION_REQUESTED',
        status: { $ne: 'ON_BREAK' },
        checkInTime: { $ne: null },
      };

  await runWithTransactionFallback(
    async (session) => {
      const claimed = await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: existing._id, status: 'PENDING', syncState: 'SYNCED' },
        {
          $set: {
            status: 'APPROVED',
            syncState: 'SYNCED',
            reviewedAt: now,
            reviewedBy: requester._id,
            ...(reviewerComments !== undefined ? { reviewerComments } : {}),
            appliedAt: now,
            activeOperation: null,
          },
        },
        { returnDocument: 'after', session }
      );
      if (!claimed) {
        throw new AppError('Correction is no longer PENDING.', 409);
      }

      await updateGuardedAttendance({
        attendanceId: existing.attendance,
        expectedVersion: expectedBefore,
        extraFilter: attendanceExtraFilter,
        setFields: {
          ...updateFields,
          lastCorrectionOperationId: opId,
        },
        actorId: requester._id,
        now,
        session,
        conflictMessage:
          'Attendance record was modified after submission. Cannot approve stale correction.',
      });
    },
    async () => {
      const claimed = await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: existing._id, status: 'PENDING', syncState: 'SYNCED' },
        {
          $set: {
            status: 'APPROVED',
            syncState: 'SYNC_PENDING_APPROVE',
            reviewedAt: now,
            reviewedBy: requester._id,
            ...(reviewerComments !== undefined ? { reviewerComments } : {}),
            appliedAt: null,
            activeOperation: {
              operationId: opId,
              action: 'APPROVE',
              expectedBeforeVersion: expectedBefore,
              expectedAfterVersion: expectedBefore + 1,
              startedAt: now,
            },
          },
        },
        { returnDocument: 'after' }
      );
      if (!claimed) {
        throw new AppError('Correction is no longer PENDING.', 409);
      }

      try {
        await updateGuardedAttendance({
          attendanceId: existing.attendance,
          expectedVersion: expectedBefore,
          extraFilter: attendanceExtraFilter,
          setFields: {
            ...updateFields,
            lastCorrectionOperationId: opId,
          },
          actorId: requester._id,
          now,
          conflictMessage:
            'Attendance record was modified after submission. Cannot approve stale correction.',
        });
      } catch (err) {
        if (err instanceof AppError && err.statusCode < 500) {
          await AttendanceCorrectionRequest.findOneAndUpdate(
            {
              _id: existing._id,
              status: 'APPROVED',
              syncState: 'SYNC_PENDING_APPROVE',
              'activeOperation.operationId': opId,
            },
            {
              $set: {
                status: 'PENDING',
                syncState: 'SYNCED',
                reviewedAt: null,
                reviewedBy: null,
                appliedAt: null,
                activeOperation: null,
              },
              $unset: { reviewerComments: 1 },
            }
          ).catch(() => {});
        }
        throw err;
      }

      await AttendanceCorrectionRequest.findOneAndUpdate(
        {
          _id: existing._id,
          status: 'APPROVED',
          syncState: 'SYNC_PENDING_APPROVE',
          'activeOperation.operationId': opId,
        },
        { $set: { syncState: 'SYNCED', appliedAt: now, activeOperation: null } }
      );
    }
  );

  const [correction, updatedAttendance] = await Promise.all([
    populateCorrectionQuery(AttendanceCorrectionRequest.findById(existing._id)),
    ArtisanAttendance.findById(existing.attendance),
  ]);

  return { correction, attendance: updatedAttendance };
}

/**
 * Rejects a PENDING correction request without applying requested changes.
 */
export async function rejectCorrection(correctionId, payload, requester) {
  validateObjectId(correctionId, 'correction ID');

  const reviewerComments = payload?.reviewerComments;
  if (
    !reviewerComments ||
    typeof reviewerComments !== 'string' ||
    reviewerComments.trim().length < 5
  ) {
    throw new AppError(
      'reviewerComments is required for rejection and must be at least 5 characters.',
      400
    );
  }

  const existing = await AttendanceCorrectionRequest.findById(correctionId);
  if (!existing) {
    throw new AppError('AttendanceCorrectionRequest not found.', 404);
  }

  await assertReviewerAccess(existing, requester);

  if (existing.status !== 'PENDING' || existing.syncState !== 'SYNCED') {
    throw new AppError(
      `Cannot reject correction in status "${existing.status}" (syncState: ${existing.syncState}).`,
      409
    );
  }

  const now = new Date();
  const opId = randomUUID();
  const expectedBefore = existing.attendanceVersionAfterCorrectionRequest;

  await runWithTransactionFallback(
    async (session) => {
      const claimed = await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: existing._id, status: 'PENDING', syncState: 'SYNCED' },
        {
          $set: {
            status: 'REJECTED',
            syncState: 'SYNCED',
            reviewedAt: now,
            reviewedBy: requester._id,
            reviewerComments: reviewerComments.trim(),
            activeOperation: null,
          },
        },
        { returnDocument: 'after', session }
      );
      if (!claimed) {
        throw new AppError('Correction is no longer PENDING.', 409);
      }

      await updateGuardedAttendance({
        attendanceId: existing.attendance,
        expectedVersion: expectedBefore,
        extraFilter: { approvalStatus: 'CORRECTION_REQUESTED' },
        setFields: {
          approvalStatus: existing.previousSnapshot.approvalStatus,
          lastCorrectionOperationId: opId,
        },
        actorId: requester._id,
        now,
        session,
        conflictMessage: 'Attendance was modified concurrently during rejection.',
      });
    },
    async () => {
      const claimed = await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: existing._id, status: 'PENDING', syncState: 'SYNCED' },
        {
          $set: {
            status: 'REJECTED',
            syncState: 'SYNC_PENDING_REJECT',
            reviewedAt: now,
            reviewedBy: requester._id,
            reviewerComments: reviewerComments.trim(),
            activeOperation: {
              operationId: opId,
              action: 'REJECT',
              expectedBeforeVersion: expectedBefore,
              expectedAfterVersion: expectedBefore + 1,
              startedAt: now,
            },
          },
        },
        { returnDocument: 'after' }
      );
      if (!claimed) {
        throw new AppError('Correction is no longer PENDING.', 409);
      }

      try {
        await updateGuardedAttendance({
          attendanceId: existing.attendance,
          expectedVersion: expectedBefore,
          extraFilter: { approvalStatus: 'CORRECTION_REQUESTED' },
          setFields: {
            approvalStatus: existing.previousSnapshot.approvalStatus,
            lastCorrectionOperationId: opId,
          },
          actorId: requester._id,
          now,
          conflictMessage: 'Attendance was modified concurrently during rejection.',
        });
      } catch (err) {
        if (err instanceof AppError && err.statusCode < 500) {
          await AttendanceCorrectionRequest.findOneAndUpdate(
            {
              _id: existing._id,
              status: 'REJECTED',
              syncState: 'SYNC_PENDING_REJECT',
              'activeOperation.operationId': opId,
            },
            {
              $set: {
                status: 'PENDING',
                syncState: 'SYNCED',
                reviewedAt: null,
                reviewedBy: null,
                activeOperation: null,
              },
              $unset: { reviewerComments: 1 },
            }
          ).catch(() => {});
        }
        throw err;
      }

      await AttendanceCorrectionRequest.findOneAndUpdate(
        {
          _id: existing._id,
          status: 'REJECTED',
          syncState: 'SYNC_PENDING_REJECT',
          'activeOperation.operationId': opId,
        },
        { $set: { syncState: 'SYNCED', activeOperation: null } }
      );
    }
  );

  const [correction, updatedAttendance] = await Promise.all([
    populateCorrectionQuery(AttendanceCorrectionRequest.findById(existing._id)),
    ArtisanAttendance.findById(existing.attendance),
  ]);

  return { correction, attendance: updatedAttendance };
}

/**
 * Idempotently reconciles incomplete Phase 2.1 operations (SYNC_PENDING_SUBMIT, SYNC_PENDING_CANCEL).
 */
export async function reconcileIncompleteCorrections(correctionId = null) {
  const now = new Date();
  const filter = {
    syncState: {
      $in: [
        'SYNC_PENDING_SUBMIT',
        'SYNC_PENDING_APPROVE',
        'SYNC_PENDING_REJECT',
        'SYNC_PENDING_CANCEL',
        'SYNC_PENDING_RESOLVE',
      ],
    },
    ...(correctionId ? { _id: correctionId } : {}),
  };

  const pending = await AttendanceCorrectionRequest.find(filter);
  const results = [];

  for (const corr of pending) {
    if (corr.syncState === 'SYNC_PENDING_RESOLVE') {
      const pr = corr.pendingResolution;
      const origOp = corr.activeOperation;
      if (!pr || !origOp) {
        await AttendanceCorrectionRequest.findByIdAndUpdate(corr._id, {
          $set: { syncState: 'SYNC_CONFLICT', pendingResolution: null },
        });
        results.push({ id: corr._id, syncState: 'SYNC_CONFLICT' });
        continue;
      }

      const attendance = await ArtisanAttendance.findById(corr.attendance);
      const lockOwned =
        attendance?.resolutionLock?.operationId === pr.resolutionOperationId &&
        attendance?.resolutionLock?.fencingToken === pr.fencingToken &&
        attendance?.resolutionLock?.leaseExpiresAt >= now;

      if (
        !attendance ||
        attendance.__v !== pr.expectedAttendanceVersion ||
        !lockOwned
      ) {
        if (
          attendance?.resolutionLock?.operationId === pr.resolutionOperationId &&
          attendance?.resolutionLock?.fencingToken === pr.fencingToken
        ) {
          await releaseResolutionLock({
            attendanceId: attendance._id,
            operationId: pr.resolutionOperationId,
            fencingToken: pr.fencingToken,
          }).catch(() => {});
        }
        await AttendanceCorrectionRequest.findOneAndUpdate(
          {
            _id: corr._id,
            syncState: 'SYNC_PENDING_RESOLVE',
            'pendingResolution.resolutionOperationId': pr.resolutionOperationId,
          },
          { $set: { syncState: 'SYNC_CONFLICT', pendingResolution: null } }
        );
        results.push({ id: corr._id, syncState: 'SYNC_CONFLICT' });
        continue;
      }

      try {
        const { isConsistent } = validateConflictResolutionEvidence(corr, attendance, {
          resolutionAction: pr.resolutionAction,
          confirmInterveningUpdates: pr.confirmInterveningUpdates,
        });
        const conflictResolution = buildConflictResolutionRecord({
          correction: corr,
          originalOperation: origOp,
          resolvedBy: pr.resolvedBy,
          resolvedAt: now,
          resolutionAction: pr.resolutionAction,
          resolutionNotes: pr.resolutionNotes,
          observedAttendanceVersion: attendance.__v,
          resultingSyncState: 'MANUAL_INTERVENTION_REQUIRED',
        });

        await AttendanceCorrectionRequest.findOneAndUpdate(
          {
            _id: corr._id,
            syncState: 'SYNC_PENDING_RESOLVE',
            'pendingResolution.resolutionOperationId': pr.resolutionOperationId,
            'pendingResolution.fencingToken': pr.fencingToken,
          },
          {
            $set: {
              ...(pr.resolutionAction === 'CANCEL_CORRECTION' && isConsistent
                ? { status: 'CANCELLED', cancelledBy: pr.resolvedBy, cancelledAt: now }
                : {}),
              syncState: 'MANUAL_INTERVENTION_REQUIRED',
              conflictResolution,
              activeOperation: null,
              pendingResolution: null,
            },
          }
        );
        await releaseResolutionLock({
          attendanceId: attendance._id,
          operationId: pr.resolutionOperationId,
          fencingToken: pr.fencingToken,
        }).catch(() => {});
        results.push({ id: corr._id, syncState: 'MANUAL_INTERVENTION_REQUIRED' });
      } catch {
        await releaseResolutionLock({
          attendanceId: attendance._id,
          operationId: pr.resolutionOperationId,
          fencingToken: pr.fencingToken,
        }).catch(() => {});
        await AttendanceCorrectionRequest.findOneAndUpdate(
          {
            _id: corr._id,
            syncState: 'SYNC_PENDING_RESOLVE',
            'pendingResolution.resolutionOperationId': pr.resolutionOperationId,
          },
          { $set: { syncState: 'SYNC_CONFLICT', pendingResolution: null } }
        );
        results.push({ id: corr._id, syncState: 'SYNC_CONFLICT' });
      }
      continue;
    }

    const op = corr.activeOperation;
    if (!op) continue;

    const attendance = await ArtisanAttendance.findById(corr.attendance);
    if (!attendance) {
      await AttendanceCorrectionRequest.findByIdAndUpdate(corr._id, {
        $set: {
          syncState: 'SYNC_CONFLICT',
          conflictDetectedAt: new Date(),
          conflictReason: 'ATTENDANCE_NOT_FOUND',
        },
      });
      results.push({ id: corr._id, syncState: 'SYNC_CONFLICT' });
      continue;
    }

    const ownershipOk =
      attendance.artisan.toString() === corr.artisan.toString() &&
      attendance.cluster.toString() === corr.cluster.toString();

    if (
      ownershipOk &&
      attendance.lastCorrectionOperationId === op.operationId &&
      attendance.__v >= op.expectedAfterVersion
    ) {
      await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: corr._id, syncState: corr.syncState, 'activeOperation.operationId': op.operationId },
        {
          $set: {
            syncState: 'SYNCED',
            ...(corr.syncState === 'SYNC_PENDING_SUBMIT'
              ? { attendanceVersionAfterCorrectionRequest: op.expectedAfterVersion }
              : {}),
            ...(corr.syncState === 'SYNC_PENDING_APPROVE'
              ? { appliedAt: corr.appliedAt || new Date() }
              : {}),
            activeOperation: null,
          },
        }
      );
      results.push({ id: corr._id, syncState: 'SYNCED' });
      continue;
    }

    if (
      ownershipOk &&
      attendance.lastCorrectionOperationId !== op.operationId &&
      attendance.__v === op.expectedBeforeVersion
    ) {
      if (corr.syncState === 'SYNC_PENDING_SUBMIT') {
        await AttendanceCorrectionRequest.findOneAndUpdate(
          { _id: corr._id, syncState: 'SYNC_PENDING_SUBMIT', 'activeOperation.operationId': op.operationId },
          {
            $set: {
              status: 'CANCELLED',
              syncState: 'SYNC_ABORTED',
              cancelledAt: new Date(),
              activeOperation: null,
            },
          }
        );
        results.push({ id: corr._id, syncState: 'SYNC_ABORTED' });
        continue;
      }

      if (
        corr.syncState === 'SYNC_PENDING_APPROVE' &&
        corr.status === 'APPROVED' &&
        attendance.approvalStatus === 'CORRECTION_REQUESTED' &&
        ((corr.requestType === 'MISSED_CHECK_OUT' &&
          attendance.checkOutTime === null &&
          ['CHECKED_IN', 'ON_BREAK'].includes(attendance.status)) ||
          (corr.requestType === 'BREAK_ADJUSTMENT' &&
            attendance.status !== 'ON_BREAK' &&
            attendance.checkInTime !== null))
      ) {
        try {
          const isMc = corr.requestType === 'MISSED_CHECK_OUT';
          const updateFields = isMc
            ? buildMissedCheckoutUpdateFields(
                attendance,
                new Date(corr.requestedChanges.checkOutTime),
                corr.reviewedBy,
                corr.reviewedAt || new Date()
              )
            : buildBreakAdjustmentUpdateFields(
                attendance,
                corr.requestedChanges.breaks,
                corr.reviewedBy,
                corr.reviewedAt || new Date()
              );
          await updateGuardedAttendance({
            attendanceId: attendance._id,
            expectedVersion: op.expectedBeforeVersion,
            extraFilter: isMc
              ? {
                  approvalStatus: 'CORRECTION_REQUESTED',
                  checkOutTime: null,
                  status: { $in: ['CHECKED_IN', 'ON_BREAK'] },
                }
              : {
                  approvalStatus: 'CORRECTION_REQUESTED',
                  status: { $ne: 'ON_BREAK' },
                  checkInTime: { $ne: null },
                },
            setFields: {
              ...updateFields,
              lastCorrectionOperationId: op.operationId,
            },
            actorId: corr.reviewedBy,
          });
          await AttendanceCorrectionRequest.findOneAndUpdate(
            {
              _id: corr._id,
              syncState: 'SYNC_PENDING_APPROVE',
              'activeOperation.operationId': op.operationId,
            },
            {
              $set: {
                syncState: 'SYNCED',
                appliedAt: new Date(),
                activeOperation: null,
              },
            }
          );
          results.push({ id: corr._id, syncState: 'SYNCED' });
          continue;
        } catch {
          // Fall through to SYNC_CONFLICT
        }
      }

      if (
        (corr.syncState === 'SYNC_PENDING_CANCEL' ||
          corr.syncState === 'SYNC_PENDING_REJECT') &&
        attendance.approvalStatus === 'CORRECTION_REQUESTED'
      ) {
        try {
          await updateGuardedAttendance({
            attendanceId: attendance._id,
            expectedVersion: op.expectedBeforeVersion,
            extraFilter: { approvalStatus: 'CORRECTION_REQUESTED' },
            setFields: {
              approvalStatus: corr.previousSnapshot.approvalStatus,
              lastCorrectionOperationId: op.operationId,
            },
            actorId: corr.reviewedBy || corr.cancelledBy || corr.submittedBy,
          });
          await AttendanceCorrectionRequest.findOneAndUpdate(
            { _id: corr._id, syncState: corr.syncState, 'activeOperation.operationId': op.operationId },
            { $set: { syncState: 'SYNCED', activeOperation: null } }
          );
          results.push({ id: corr._id, syncState: 'SYNCED' });
          continue;
        } catch {
          // Fall through to SYNC_CONFLICT
        }
      }
    }

    await AttendanceCorrectionRequest.findOneAndUpdate(
      { _id: corr._id, syncState: corr.syncState },
      {
        $set: {
          syncState: 'SYNC_CONFLICT',
          conflictDetectedAt: new Date(),
          conflictReason: 'DIVERGED_BEFORE_OPERATION_WRITE',
        },
      }
    );
    results.push({ id: corr._id, syncState: 'SYNC_CONFLICT' });
  }

  return results;
}

function validateConflictResolutionEvidence(
  correction,
  attendance,
  { resolutionAction, confirmInterveningUpdates = false }
) {
  const origOp = correction.activeOperation;
  if (!origOp) {
    throw new AppError('Missing activeOperation on conflicted correction.', 409);
  }

  if (resolutionAction === 'CONFIRM_EXTERNAL_SYNC') {
    if (attendance.lastCorrectionOperationId !== origOp.operationId) {
      throw new AppError(
        'Cannot confirm external sync: attendance.lastCorrectionOperationId does not match original operationId.',
        409
      );
    }

    let fieldsMatch = false;
    if (origOp.action === 'SUBMIT') {
      fieldsMatch = attendance.approvalStatus === 'CORRECTION_REQUESTED';
    } else if (origOp.action === 'APPROVE') {
      fieldsMatch =
        attendance.approvalStatus === 'APPROVED' &&
        (correction.requestType === 'MISSED_CHECK_OUT'
          ? attendance.checkOutTime !== null
          : Array.isArray(attendance.breaks));
    } else if (origOp.action === 'REJECT' || origOp.action === 'CANCEL') {
      fieldsMatch =
        attendance.approvalStatus === correction.previousSnapshot.approvalStatus;
    }

    if (!fieldsMatch) {
      throw new AppError(
        'Cannot confirm external sync: resulting attendance fields do not match the operation.',
        409
      );
    }

    if (attendance.__v < origOp.expectedAfterVersion) {
      throw new AppError(
        'Cannot confirm external sync: attendance version is lower than expectedAfterVersion.',
        409
      );
    }
    if (
      attendance.__v > origOp.expectedAfterVersion &&
      !confirmInterveningUpdates
    ) {
      throw new AppError(
        'Intervening attendance updates detected. Set confirmInterveningUpdates: true to confirm.',
        409
      );
    }

    return { isConsistent: true };
  }

  // CANCEL_CORRECTION
  let isConsistent = false;
  if (origOp.action === 'SUBMIT') {
    isConsistent = attendance.approvalStatus !== 'CORRECTION_REQUESTED';
  } else if (origOp.action === 'APPROVE') {
    isConsistent =
      attendance.lastCorrectionOperationId !== origOp.operationId &&
      ['PENDING', 'APPROVED'].includes(attendance.approvalStatus);
  } else if (origOp.action === 'REJECT' || origOp.action === 'CANCEL') {
    isConsistent =
      attendance.approvalStatus === correction.previousSnapshot.approvalStatus;
  }

  return { isConsistent };
}

function buildConflictResolutionRecord({
  correction,
  originalOperation,
  resolvedBy,
  resolvedAt,
  resolutionAction,
  resolutionNotes,
  observedAttendanceVersion,
  resultingSyncState,
}) {
  return {
    originalOperation: {
      operationId: originalOperation.operationId,
      action: originalOperation.action,
      expectedBeforeVersion: originalOperation.expectedBeforeVersion,
      expectedAfterVersion: originalOperation.expectedAfterVersion,
      startedAt: originalOperation.startedAt,
    },
    conflictDetectedAt: correction.conflictDetectedAt || null,
    conflictReason: correction.conflictReason || null,
    resolvedBy,
    resolvedAt,
    resolutionAction,
    resolutionNotes,
    observedAttendanceVersion,
    resultingSyncState,
  };
}

/**
 * Administrative resolution of a SYNC_CONFLICT correction request (CANCEL_CORRECTION | CONFIRM_EXTERNAL_SYNC).
 * On standalone MongoDB, never writes SYNCED or appliedAt; routes verified resolutions to MANUAL_INTERVENTION_REQUIRED.
 */
export async function resolveConflict(correctionId, payload, requester) {
  validateObjectId(correctionId, 'correction ID');

  const {
    resolutionAction: rawAction,
    resolutionNotes,
    expectedAttendanceVersion,
    confirmInterveningUpdates = false,
  } = payload || {};

  const resolutionAction = rawAction ? String(rawAction).trim().toUpperCase() : '';
  if (!['CANCEL_CORRECTION', 'CONFIRM_EXTERNAL_SYNC'].includes(resolutionAction)) {
    throw new AppError(
      'Invalid resolutionAction. Allowed: CANCEL_CORRECTION, CONFIRM_EXTERNAL_SYNC.',
      400
    );
  }
  if (
    !resolutionNotes ||
    typeof resolutionNotes !== 'string' ||
    resolutionNotes.trim().length < 10
  ) {
    throw new AppError(
      'resolutionNotes is required and must be at least 10 characters.',
      400
    );
  }
  if (
    typeof expectedAttendanceVersion !== 'number' ||
    !Number.isInteger(expectedAttendanceVersion) ||
    expectedAttendanceVersion < 0
  ) {
    throw new AppError(
      'expectedAttendanceVersion must be a non-negative integer.',
      400
    );
  }

  const existing = await AttendanceCorrectionRequest.findById(correctionId);
  if (!existing) {
    throw new AppError('AttendanceCorrectionRequest not found.', 404);
  }

  await assertReviewerAccess(existing, requester);

  if (existing.syncState !== 'SYNC_CONFLICT') {
    throw new AppError(
      `Correction is not in SYNC_CONFLICT state (current: ${existing.syncState}).`,
      409
    );
  }

  const now = new Date();
  const resOpId = randomUUID();
  const notes = resolutionNotes.trim();

  await runWithTransactionFallback(
    async (session) => {
      const attendance = await ArtisanAttendance.findById(existing.attendance).session(
        session
      );
      if (!attendance) {
        throw new AppError('Associated ArtisanAttendance record not found.', 404);
      }
      if (attendance.__v !== expectedAttendanceVersion) {
        throw new AppError(
          'Attendance version changed since inspection. Re-inspect and retry.',
          409
        );
      }

      const { isConsistent } = validateConflictResolutionEvidence(existing, attendance, {
        resolutionAction,
        confirmInterveningUpdates,
      });

      const targetSyncState =
        resolutionAction === 'CONFIRM_EXTERNAL_SYNC' || isConsistent
          ? 'SYNCED'
          : 'MANUAL_INTERVENTION_REQUIRED';

      const conflictResolution = buildConflictResolutionRecord({
        correction: existing,
        originalOperation: existing.activeOperation,
        resolvedBy: requester._id,
        resolvedAt: now,
        resolutionAction,
        resolutionNotes: notes,
        observedAttendanceVersion: attendance.__v,
        resultingSyncState: targetSyncState,
      });

      const updated = await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: existing._id, syncState: 'SYNC_CONFLICT' },
        {
          $set: {
            ...(resolutionAction === 'CANCEL_CORRECTION' && isConsistent
              ? { status: 'CANCELLED', cancelledBy: requester._id, cancelledAt: now }
              : {}),
            ...(resolutionAction === 'CONFIRM_EXTERNAL_SYNC' &&
            existing.status === 'APPROVED' &&
            !existing.appliedAt
              ? { appliedAt: now }
              : {}),
            syncState: targetSyncState,
            conflictResolution,
            activeOperation: null,
            pendingResolution: null,
          },
        },
        { returnDocument: 'after', session }
      );
      if (!updated) {
        throw new AppError('Correction is no longer in SYNC_CONFLICT state.', 409);
      }
    },
    async () => {
      const claimed = await AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: existing._id, syncState: 'SYNC_CONFLICT' },
        {
          $set: {
            syncState: 'SYNC_PENDING_RESOLVE',
            pendingResolution: {
              resolutionOperationId: resOpId,
              fencingToken: null,
              resolutionAction,
              resolutionNotes: notes,
              expectedAttendanceVersion,
              confirmInterveningUpdates: Boolean(confirmInterveningUpdates),
              resolvedBy: requester._id,
              startedAt: now,
            },
          },
        },
        { returnDocument: 'after' }
      );
      if (!claimed) {
        throw new AppError('Correction is no longer in SYNC_CONFLICT state.', 409);
      }

      let fencingToken;
      let lockedAttendance;
      try {
        const lockRes = await acquireResolutionLock({
          attendanceId: existing.attendance,
          expectedVersion: expectedAttendanceVersion,
          correctionId: existing._id,
          operationId: resOpId,
          now,
        });
        fencingToken = lockRes.fencingToken;
        lockedAttendance = lockRes.attendance;
      } catch (err) {
        await AttendanceCorrectionRequest.findOneAndUpdate(
          {
            _id: existing._id,
            syncState: 'SYNC_PENDING_RESOLVE',
            'pendingResolution.resolutionOperationId': resOpId,
          },
          { $set: { syncState: 'SYNC_CONFLICT', pendingResolution: null } }
        ).catch(() => {});
        throw err;
      }

      await AttendanceCorrectionRequest.findOneAndUpdate(
        {
          _id: existing._id,
          syncState: 'SYNC_PENDING_RESOLVE',
          'pendingResolution.resolutionOperationId': resOpId,
        },
        { $set: { 'pendingResolution.fencingToken': fencingToken } }
      );

      let isConsistent;
      try {
        ({ isConsistent } = validateConflictResolutionEvidence(
          existing,
          lockedAttendance,
          { resolutionAction, confirmInterveningUpdates }
        ));
      } catch (err) {
        await releaseResolutionLock({
          attendanceId: existing.attendance,
          operationId: resOpId,
          fencingToken,
        }).catch(() => {});
        await AttendanceCorrectionRequest.findOneAndUpdate(
          {
            _id: existing._id,
            syncState: 'SYNC_PENDING_RESOLVE',
            'pendingResolution.resolutionOperationId': resOpId,
          },
          { $set: { syncState: 'SYNC_CONFLICT', pendingResolution: null } }
        ).catch(() => {});
        throw err;
      }

      const conflictResolution = buildConflictResolutionRecord({
        correction: existing,
        originalOperation: existing.activeOperation,
        resolvedBy: requester._id,
        resolvedAt: now,
        resolutionAction,
        resolutionNotes: notes,
        observedAttendanceVersion: lockedAttendance.__v,
        resultingSyncState: 'MANUAL_INTERVENTION_REQUIRED',
      });

      const finalized = await AttendanceCorrectionRequest.findOneAndUpdate(
        {
          _id: existing._id,
          syncState: 'SYNC_PENDING_RESOLVE',
          'pendingResolution.resolutionOperationId': resOpId,
          'pendingResolution.fencingToken': fencingToken,
        },
        {
          $set: {
            ...(resolutionAction === 'CANCEL_CORRECTION' && isConsistent
              ? { status: 'CANCELLED', cancelledBy: requester._id, cancelledAt: now }
              : {}),
            syncState: 'MANUAL_INTERVENTION_REQUIRED',
            conflictResolution,
            activeOperation: null,
            pendingResolution: null,
          },
        },
        { returnDocument: 'after' }
      );

      await releaseResolutionLock({
        attendanceId: existing.attendance,
        operationId: resOpId,
        fencingToken,
      }).catch(() => {});

      if (!finalized) {
        throw new AppError(
          'Stale resolution owner rejected: lock was taken over.',
          409
        );
      }
    }
  );

  return populateCorrectionQuery(AttendanceCorrectionRequest.findById(existing._id));
}

/**
 * Authorized on-demand reconciliation endpoint handler.
 */
export async function reconcileCorrectionById(correctionId, requester) {
  validateObjectId(correctionId, 'correction ID');
  const existing = await AttendanceCorrectionRequest.findById(correctionId);
  if (!existing) {
    throw new AppError('AttendanceCorrectionRequest not found.', 404);
  }
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(existing.cluster);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
  } else if (requester.role !== 'SUPER_ADMIN') {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  const results = await reconcileIncompleteCorrections(existing._id);
  const correction = await populateCorrectionQuery(
    AttendanceCorrectionRequest.findById(existing._id)
  );
  return { correction, reconciled: results.length > 0, results };
}
