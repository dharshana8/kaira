import { Artisan } from '../models/artisan.model.js';
import {
  ATTENDANCE_DATE_REGEX,
  ATTENDANCE_SOURCES,
  ATTENDANCE_STATUSES,
  ArtisanAttendance,
  BREAK_TYPES,
} from '../models/artisanAttendance.model.js';
import { Cluster } from '../models/cluster.model.js';
import { DEFAULT_SHIFT_POLICY, ShiftPolicy } from '../models/shiftPolicy.model.js';
import { AppError } from '../utils/appError.js';
import {
  buildShiftPolicySnapshot,
  computeCheckoutMetrics,
  computeLateness,
  resolveAttendanceDateAndShiftWindow,
  validateShiftPolicyPayload,
} from '../utils/attendanceCalculations.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';
import {
  createGuardedAttendance,
  updateGuardedAttendance,
} from './attendanceMutation.service.js';
import { assertClusterAccess } from './cluster.service.js';

const MAX_CONTINUOUS_SESSION_MS = 24 * 60 * 60 * 1000;

function populateAttendanceQuery(query) {
  return query
    .populate({
      path: 'artisan',
      select: 'artisanCode employmentStatus cluster user',
      populate: { path: 'user', select: 'name email role' },
    })
    .populate('cluster', 'clusterName clusterCode')
    .populate('user', 'name email role')
    .populate('approvedBy', 'name email role');
}

async function resolveActiveArtisan(requester) {
  const artisan = await Artisan.findOne({ user: requester._id });
  if (!artisan) {
    throw new AppError('Artisan profile not found for authenticated user.', 403);
  }
  if (artisan.employmentStatus !== 'ACTIVE') {
    throw new AppError(
      `Attendance action denied: artisan employmentStatus is "${artisan.employmentStatus}".`,
      403
    );
  }
  return artisan;
}

async function resolveArtisanForAttendance(payload, requester) {
  const rawCode =
    typeof payload?.artisanCode === 'string' ? payload.artisanCode.trim().toUpperCase() : '';

  // Only managers/admins may use the manual artisanCode path (which grants APPROVED status).
  // Artisans must always go through their own authenticated profile — never self-approve via code.
  if (rawCode && requester.role !== 'ARTISAN') {
    const artisan = await Artisan.findOne({ artisanCode: rawCode });
    if (!artisan) {
      throw new AppError(`Artisan profile not found for code "${rawCode}".`, 404);
    }
    if (artisan.employmentStatus !== 'ACTIVE') {
      throw new AppError(
        `Attendance action denied: artisan employmentStatus is "${artisan.employmentStatus}".`,
        403
      );
    }
    if (requester.role === 'CLUSTER_MANAGER') {
      const cluster = await Cluster.findById(artisan.cluster);
      if (!cluster) {
        throw new AppError('Cluster not found.', 404);
      }
      assertClusterAccess(cluster, requester);
    }
    return { artisan, manualCodeUsed: true };
  }

  if (requester.role !== 'ARTISAN') {
    throw new AppError('Please enter an Artisan Code to check in or check out.', 400);
  }

  const artisan = await resolveActiveArtisan(requester);
  return { artisan, manualCodeUsed: false };
}

async function getEffectiveClusterPolicy(clusterId) {
  const policy = await ShiftPolicy.findOne({ cluster: clusterId });
  return policy || DEFAULT_SHIFT_POLICY;
}

function assertNoProtectedBodyFields(payload, forbiddenFields) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  for (const field of forbiddenFields) {
    if (payload[field] !== undefined) {
      throw new AppError(`Protected field "${field}" cannot be supplied by client.`, 403);
    }
  }
}

/**
 * Creates or updates a cluster's ShiftPolicy.
 * Updates apply only to future attendance records.
 */
export async function upsertShiftPolicy(clusterId, payload, requester) {
  validateObjectId(clusterId, 'cluster ID');

  const cluster = await Cluster.findById(clusterId);
  if (!cluster) {
    throw new AppError('Cluster not found.', 404);
  }
  assertClusterAccess(cluster, requester);

  const existing = await ShiftPolicy.findOne({ cluster: cluster._id });
  const normalized = validateShiftPolicyPayload(
    payload,
    existing || DEFAULT_SHIFT_POLICY
  );

  const policy = await ShiftPolicy.findOneAndUpdate(
    { cluster: cluster._id },
    {
      $set: {
        ...normalized,
        cluster: cluster._id,
        updatedBy: requester._id,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true }
  ).populate('cluster', 'clusterName clusterCode');

  return policy;
}

/**
 * Retrieves a cluster's ShiftPolicy (or effective defaults if not customized yet).
 */
export async function getShiftPolicy(clusterId, requester) {
  validateObjectId(clusterId, 'cluster ID');

  const cluster = await Cluster.findById(clusterId);
  if (!cluster) {
    throw new AppError('Cluster not found.', 404);
  }

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('cluster');
    if (!artisan || artisan.cluster.toString() !== cluster._id.toString()) {
      throw new AppError('Access denied. You can only view your own cluster shift policy.', 403);
    }
  } else if (requester.role === 'CLUSTER_MANAGER') {
    assertClusterAccess(cluster, requester);
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'FINANCE_MANAGER' &&
    requester.role !== 'QUALITY_INSPECTOR'
  ) {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  const policy = await ShiftPolicy.findOne({ cluster: cluster._id }).populate(
    'cluster',
    'clusterName clusterCode'
  );
  if (policy) return policy;

  return {
    cluster: {
      _id: cluster._id,
      clusterName: cluster.clusterName,
      clusterCode: cluster.clusterCode,
    },
    ...DEFAULT_SHIFT_POLICY,
    isDefault: true,
  };
}

/**
 * Checks in the authenticated ARTISAN using server time and deterministic v1.2 date resolution.
 */
export async function checkInArtisan(payload = {}, requester) {
  assertNoProtectedBodyFields(payload, [
    'artisan',
    'user',
    'cluster',
    'attendanceDate',
    'status',
    'approvalStatus',
    'shiftPolicySnapshot',
    'checkInTime',
    'checkOutTime',
    'netWorkedMinutes',
  ]);

  const { artisan, manualCodeUsed } = await resolveArtisanForAttendance(payload, requester);
  const now = new Date();

  const openSession = await ArtisanAttendance.findOne({
    artisan: artisan._id,
    status: { $in: ['CHECKED_IN', 'ON_BREAK'] },
  }).select('attendanceDate status');

  if (openSession) {
    throw new AppError(
      `Cannot check in while an earlier attendance session (${openSession.attendanceDate}, status: ${openSession.status}) is still open.`,
      409
    );
  }

  const policy = await getEffectiveClusterPolicy(artisan.cluster);
  const { attendanceDate, shiftStart } = resolveAttendanceDateAndShiftWindow(now, policy);

  const existingForDate = await ArtisanAttendance.findOne({
    artisan: artisan._id,
    attendanceDate,
  }).select('_id status');

  if (existingForDate) {
    throw new AppError(
      `Attendance record already exists for ${attendanceDate} (status: ${existingForDate.status}).`,
      409
    );
  }

  let source = 'WEB';
  if (payload?.source !== undefined) {
    const normalizedSource = String(payload.source).trim().toUpperCase();
    if (!['WEB', 'MOBILE'].includes(normalizedSource)) {
      throw new AppError('source must be WEB or MOBILE for artisan check-in.', 400);
    }
    source = normalizedSource;
  }

  const { isLate, lateByMinutes } = computeLateness(now, shiftStart, policy.graceMinutes);
  const snapshot = buildShiftPolicySnapshot(policy);

  const created = await createGuardedAttendance({
    artisan: artisan._id,
    user: artisan.user || requester._id,
    cluster: artisan.cluster,
    attendanceDate,
    shiftPolicySnapshot: snapshot,
    checkInTime: now,
    status: 'CHECKED_IN',
    approvalStatus: manualCodeUsed ? 'APPROVED' : 'PENDING',
    ...(manualCodeUsed ? { approvedBy: requester._id, approvedAt: now } : {}),
    isLate,
    lateByMinutes,
    source,
    remarks: payload?.remarks ? String(payload.remarks).trim() : undefined,
    createdBy: requester._id,
    updatedBy: requester._id,
  });

  return populateAttendanceQuery(ArtisanAttendance.findById(created._id));
}

/**
 * Checks out the authenticated ARTISAN's single open session (auto-closing any open break).
 */
export async function checkOutArtisan(payload = {}, requester) {
  assertNoProtectedBodyFields(payload, [
    'artisan',
    'user',
    'cluster',
    'status',
    'approvalStatus',
    'checkOutTime',
    'netWorkedMinutes',
  ]);

  const operationStartedAt = new Date();
  const { artisan, manualCodeUsed } = await resolveArtisanForAttendance(payload, requester);
  const now = new Date();

  const openSession = await ArtisanAttendance.findOne({
    artisan: artisan._id,
    status: { $in: ['CHECKED_IN', 'ON_BREAK'] },
  });

  if (!openSession) {
    throw new AppError('No active check-in session found to check out.', 400);
  }

  if (openSession.status === 'ON_BREAK') {
    const activeBreak = openSession.breaks[openSession.breaks.length - 1];
    if (activeBreak?.startTime >= operationStartedAt) {
      throw new AppError(
        'Concurrent attendance state conflict. Please retry.',
        409
      );
    }
  }

  if (now.getTime() - openSession.checkInTime.getTime() > MAX_CONTINUOUS_SESSION_MS) {
    throw new AppError(
      'Open session exceeds 24 hours. Please submit a MISSED_CHECK_OUT correction request.',
      400
    );
  }

  const updatedBreaks = openSession.breaks.map((b) => {
    const plain = b.toObject ? b.toObject() : { ...b };
    if (!plain.endTime) {
      plain.endTime = now;
      plain.durationMinutes = Math.max(
        0,
        Math.round((now.getTime() - new Date(plain.startTime).getTime()) / 60000)
      );
    }
    return plain;
  });

  const metrics = computeCheckoutMetrics({
    attendanceDate: openSession.attendanceDate,
    checkInTime: openSession.checkInTime,
    checkOutTime: now,
    breaks: updatedBreaks,
    snapshot: openSession.shiftPolicySnapshot,
  });

  const updated = await updateGuardedAttendance({
    attendanceId: openSession._id,
    expectedVersion: openSession.__v,
    extraFilter: { status: openSession.status },
    setFields: {
      breaks: updatedBreaks,
      checkOutTime: now,
      ...metrics,
      // Auto-approve on checkout if still PENDING (normal check-in/out flow)
      ...(openSession.approvalStatus === 'PENDING'
        ? { approvalStatus: 'APPROVED', approvedBy: requester._id, approvedAt: now }
        : {}),
      ...(payload?.remarks !== undefined
        ? { remarks: payload.remarks ? String(payload.remarks).trim() : undefined }
        : {}),
    },
    actorId: requester._id,
    now,
    conflictMessage: 'Concurrent check-out conflict. Please retry.',
  });

  return populateAttendanceQuery(ArtisanAttendance.findById(updated._id));
}

/**
 * Starts a break on the authenticated ARTISAN's active CHECKED_IN session.
 */
export async function startArtisanBreak(payload = {}, requester) {
  const operationStartedAt = new Date();
  const artisan = await resolveActiveArtisan(requester);
  const now = new Date();

  const openSession = await ArtisanAttendance.findOne({
    artisan: artisan._id,
    status: { $in: ['CHECKED_IN', 'ON_BREAK'] },
  });

  if (!openSession) {
    const recentlyClosedSession = await ArtisanAttendance.findOne({
      artisan: artisan._id,
      checkOutTime: { $gte: operationStartedAt },
      updatedAt: { $gte: operationStartedAt },
    })
      .select('_id')
      .lean();
    if (recentlyClosedSession) {
      throw new AppError(
        'Concurrent attendance state conflict. Please retry.',
        409
      );
    }
    throw new AppError('Cannot start a break without an active check-in session.', 400);
  }
  if (openSession.status === 'ON_BREAK') {
    throw new AppError('A break is already in progress.', 409);
  }

  const maxBreak = openSession.shiftPolicySnapshot.maxBreakMinutes;
  if ((openSession.totalBreakMinutes || 0) >= maxBreak) {
    throw new AppError(
      `Maximum break allowance (${maxBreak} minutes) has already been reached.`,
      400
    );
  }

  let breakType = 'OTHER';
  if (payload?.breakType !== undefined) {
    const normalized = String(payload.breakType).trim().toUpperCase();
    if (!BREAK_TYPES.includes(normalized)) {
      throw new AppError(
        `Invalid breakType "${payload.breakType}". Allowed: ${BREAK_TYPES.join(', ')}.`,
        400
      );
    }
    breakType = normalized;
  }

  const updated = await updateGuardedAttendance({
    attendanceId: openSession._id,
    expectedVersion: openSession.__v,
    extraFilter: { status: 'CHECKED_IN' },
    setFields: { status: 'ON_BREAK' },
    pushFields: {
      breaks: {
        startTime: now,
        endTime: null,
        durationMinutes: 0,
        breakType,
        notes: payload?.notes ? String(payload.notes).trim() : undefined,
      },
    },
    actorId: requester._id,
    now,
    conflictMessage: 'Concurrent break start conflict. Please retry.',
  });

  return populateAttendanceQuery(ArtisanAttendance.findById(updated._id));
}

/**
 * Ends the currently open break on the authenticated ARTISAN's ON_BREAK session.
 */
export async function endArtisanBreak(requester) {
  const artisan = await resolveActiveArtisan(requester);
  const now = new Date();

  const openSession = await ArtisanAttendance.findOne({
    artisan: artisan._id,
    status: { $in: ['CHECKED_IN', 'ON_BREAK'] },
  });

  if (!openSession || openSession.status !== 'ON_BREAK') {
    throw new AppError('No active break found to end.', 400);
  }

  const updatedBreaks = openSession.breaks.map((b) => {
    const plain = b.toObject ? b.toObject() : { ...b };
    if (!plain.endTime) {
      plain.endTime = now;
      plain.durationMinutes = Math.max(
        0,
        Math.round((now.getTime() - new Date(plain.startTime).getTime()) / 60000)
      );
    }
    return plain;
  });

  const totalBreakMinutes = updatedBreaks.reduce(
    (sum, b) => sum + (Number(b.durationMinutes) || 0),
    0
  );
  const maxBreak = openSession.shiftPolicySnapshot.maxBreakMinutes;
  const excessBreakMinutes = Math.max(0, totalBreakMinutes - maxBreak);
  const isBreakExceeded = excessBreakMinutes > 0;

  const updated = await updateGuardedAttendance({
    attendanceId: openSession._id,
    expectedVersion: openSession.__v,
    extraFilter: { status: 'ON_BREAK' },
    setFields: {
      status: 'CHECKED_IN',
      breaks: updatedBreaks,
      totalBreakMinutes,
      excessBreakMinutes,
      isBreakExceeded,
    },
    actorId: requester._id,
    now,
    conflictMessage: 'Concurrent break end conflict. Please retry.',
  });

  return populateAttendanceQuery(ArtisanAttendance.findById(updated._id));
}

function buildDateAndStatusFilters(query, filter) {
  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!ATTENDANCE_STATUSES.includes(status)) {
      throw new AppError(`Invalid status filter: ${status}`, 400);
    }
    filter.status = status;
  }

  if (query.startDate || query.endDate) {
    filter.attendanceDate = {};
    if (query.startDate) {
      const start = String(query.startDate).trim();
      if (!ATTENDANCE_DATE_REGEX.test(start)) {
        throw new AppError('startDate must be in YYYY-MM-DD format.', 400);
      }
      filter.attendanceDate.$gte = start;
    }
    if (query.endDate) {
      const end = String(query.endDate).trim();
      if (!ATTENDANCE_DATE_REGEX.test(end)) {
        throw new AppError('endDate must be in YYYY-MM-DD format.', 400);
      }
      filter.attendanceDate.$lte = end;
    }
  }
}

/**
 * Lists the authenticated ARTISAN's own attendance history.
 */
export async function listMyAttendance(query, requester) {
  const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
  if (!artisan) {
    throw new AppError('Artisan profile not found.', 403);
  }

  const { page, limit, skip } = parsePagination(query);
  const filter = { artisan: artisan._id };
  buildDateAndStatusFilters(query, filter);

  const [records, total] = await Promise.all([
    populateAttendanceQuery(
      ArtisanAttendance.find(filter).sort({ attendanceDate: -1 }).skip(skip).limit(limit)
    ),
    ArtisanAttendance.countDocuments(filter),
  ]);

  return {
    records,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

/**
 * Lists attendance records for managers/admin/read-only roles with cluster scoping.
 */
export async function listAttendanceRecords(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managed.map((c) => c._id.toString());
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError('Access denied. Cannot view attendance for another cluster.', 403);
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
  buildDateAndStatusFilters(query, filter);

  const [records, total] = await Promise.all([
    populateAttendanceQuery(
      ArtisanAttendance.find(filter).sort({ attendanceDate: -1 }).skip(skip).limit(limit)
    ),
    ArtisanAttendance.countDocuments(filter),
  ]);

  return {
    records,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

/**
 * Retrieves a single attendance record with ownership and cluster access checks.
 */
export async function getAttendanceById(attendanceId, requester) {
  validateObjectId(attendanceId, 'attendance ID');
  const record = await populateAttendanceQuery(ArtisanAttendance.findById(attendanceId));
  if (!record) {
    throw new AppError('Attendance record not found.', 404);
  }

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('_id');
    if (!artisan || artisan._id.toString() !== record.artisan._id.toString()) {
      throw new AppError('Access denied. You can only view your own attendance.', 403);
    }
  } else if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(record.cluster._id || record.cluster);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    assertClusterAccess(cluster, requester);
  } else if (
    requester.role !== 'SUPER_ADMIN' &&
    requester.role !== 'FINANCE_MANAGER' &&
    requester.role !== 'QUALITY_INSPECTOR'
  ) {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  return record;
}
