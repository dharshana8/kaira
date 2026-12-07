import crypto from 'node:crypto';
import { Artisan } from '../models/artisan.model.js';
import { ArtisanAttendance } from '../models/artisanAttendance.model.js';
import { Cluster } from '../models/cluster.model.js';
import { DailyAttendanceCode } from '../models/dailyAttendanceCode.model.js';
import { DEFAULT_SHIFT_POLICY, ShiftPolicy } from '../models/shiftPolicy.model.js';
import { AppError } from '../utils/appError.js';
import {
  buildShiftPolicySnapshot,
  computeLateness,
  getLocalDateString,
  resolveAttendanceDateAndShiftWindow,
} from '../utils/attendanceCalculations.js';
import { validateObjectId } from '../utils/validation.js';
import { createGuardedAttendance } from './attendanceMutation.service.js';
import { assertClusterAccess } from './cluster.service.js';

const CODE_PATTERN = /^[A-Z0-9_-]{4,20}$/;

function getEncryptionKey() {
  const secret =
    process.env.ATTENDANCE_CODE_SECRET ||
    process.env.JWT_SECRET ||
    'kottravai-daily-attendance-code-key';
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function hashAttendanceCode(normalizedCode) {
  return crypto.createHash('sha256').update(normalizedCode).digest('hex');
}

function safeCompareHashes(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(hexA, 'hex'), Buffer.from(hexB, 'hex'));
}

function encryptAttendanceCode(normalizedCode) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(normalizedCode, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptAttendanceCode(payload) {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  try {
    const [ivHex, tagHex, encHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function maskAttendanceCode(normalizedCode) {
  if (normalizedCode.length <= 2) return '*'.repeat(normalizedCode.length);
  return `${normalizedCode.slice(0, 2)}${'*'.repeat(normalizedCode.length - 2)}`;
}

function normalizeCodeInput(rawCode) {
  if (typeof rawCode !== 'string' || !rawCode.trim()) {
    throw new AppError('Attendance code is required.', 400);
  }
  const normalized = rawCode.trim().toUpperCase();
  if (!CODE_PATTERN.test(normalized)) {
    throw new AppError(
      'Attendance code must be 4 to 20 characters (letters, numbers, - or _).',
      400
    );
  }
  return normalized;
}

async function getEffectivePolicy(clusterId) {
  const policy = await ShiftPolicy.findOne({ cluster: clusterId });
  return policy || DEFAULT_SHIFT_POLICY;
}

async function resolveManagerCluster(clusterIdParam, requester) {
  if (requester.role !== 'SUPER_ADMIN' && requester.role !== 'CLUSTER_MANAGER') {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  let cluster = null;
  if (clusterIdParam) {
    validateObjectId(clusterIdParam, 'cluster ID');
    cluster = await Cluster.findById(clusterIdParam);
  } else if (requester.role === 'CLUSTER_MANAGER') {
    cluster = await Cluster.findOne({ manager: requester._id, isActive: true }).sort({
      createdAt: 1,
    });
  } else {
    cluster = await Cluster.findOne({ isActive: true }).sort({ createdAt: 1 });
  }

  if (!cluster) {
    throw new AppError('Assigned cluster not found.', 404);
  }

  assertClusterAccess(cluster, requester);
  return cluster;
}

/**
 * Manager views today's daily attendance code status and marked artisan count.
 */
export async function getDailyCodeStatus(query = {}, requester) {
  const cluster = await resolveManagerCluster(query.clusterId, requester);
  const policy = await getEffectivePolicy(cluster._id);
  const workingDate = getLocalDateString(new Date(), policy.timezone);

  const [codeDoc, markedCount] = await Promise.all([
    DailyAttendanceCode.findOne({ cluster: cluster._id, workingDate }).populate(
      'lastUpdatedBy',
      'name email role'
    ),
    ArtisanAttendance.countDocuments({
      cluster: cluster._id,
      attendanceDate: workingDate,
      status: { $in: ['PRESENT', 'CHECKED_IN', 'ON_BREAK', 'CHECKED_OUT', 'HALF_DAY'] },
    }),
  ]);

  return {
    cluster: {
      _id: cluster._id,
      clusterName: cluster.clusterName,
      clusterCode: cluster.clusterCode,
    },
    workingDate,
    isActive: Boolean(codeDoc?.isActive),
    currentCode: codeDoc?.isActive ? decryptAttendanceCode(codeDoc.encryptedCode) : null,
    lastUpdatedAt: codeDoc?.lastUpdatedAt || null,
    lastUpdatedBy: codeDoc?.lastUpdatedBy || null,
    markedCount,
  };
}

/**
 * Manager creates or updates today's dynamic attendance code for their cluster.
 * Immediately invalidates all previous codes for today without affecting existing attendance.
 */
export async function upsertDailyCode(payload = {}, requester) {
  const cluster = await resolveManagerCluster(payload.clusterId, requester);
  const normalizedCode = normalizeCodeInput(payload.code);
  const policy = await getEffectivePolicy(cluster._id);
  const now = new Date();
  const workingDate = getLocalDateString(now, policy.timezone);

  const newHash = hashAttendanceCode(normalizedCode);
  const encryptedCode = encryptAttendanceCode(normalizedCode);
  const maskedCode = maskAttendanceCode(normalizedCode);

  const existing = await DailyAttendanceCode.findOne({
    cluster: cluster._id,
    workingDate,
  });

  if (existing && safeCompareHashes(existing.activeCodeHash, newHash)) {
    throw new AppError('New attendance code must be different from the current active code.', 400);
  }

  let doc;
  if (!existing) {
    doc = await DailyAttendanceCode.create({
      cluster: cluster._id,
      workingDate,
      activeCodeHash: newHash,
      encryptedCode,
      previousCodeHashes: [],
      isActive: true,
      lastUpdatedBy: requester._id,
      lastUpdatedAt: now,
      history: [
        {
          codeHash: newHash,
          maskedCode,
          action: 'CREATED',
          updatedBy: requester._id,
          updatedAt: now,
        },
      ],
    });
  } else {
    const previousHashes = Array.from(
      new Set([...(existing.previousCodeHashes || []), existing.activeCodeHash])
    );

    doc = await DailyAttendanceCode.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          activeCodeHash: newHash,
          encryptedCode,
          previousCodeHashes: previousHashes,
          isActive: true,
          lastUpdatedBy: requester._id,
          lastUpdatedAt: now,
        },
        $push: {
          history: {
            codeHash: newHash,
            maskedCode,
            action: 'UPDATED',
            updatedBy: requester._id,
            updatedAt: now,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );
  }

  const [populated, markedCount] = await Promise.all([
    DailyAttendanceCode.findById(doc._id).populate('lastUpdatedBy', 'name email role'),
    ArtisanAttendance.countDocuments({
      cluster: cluster._id,
      attendanceDate: workingDate,
      status: { $in: ['PRESENT', 'CHECKED_IN', 'ON_BREAK', 'CHECKED_OUT', 'HALF_DAY'] },
    }),
  ]);

  return {
    cluster: {
      _id: cluster._id,
      clusterName: cluster.clusterName,
      clusterCode: cluster.clusterCode,
    },
    workingDate,
    isActive: populated.isActive,
    currentCode: normalizedCode,
    lastUpdatedAt: populated.lastUpdatedAt,
    lastUpdatedBy: populated.lastUpdatedBy,
    markedCount,
  };
}

/**
 * Manager views code update audit history for today (or specified workingDate).
 */
export async function getDailyCodeHistory(query = {}, requester) {
  const cluster = await resolveManagerCluster(query.clusterId, requester);
  const policy = await getEffectivePolicy(cluster._id);
  const workingDate = query.workingDate || getLocalDateString(new Date(), policy.timezone);

  const doc = await DailyAttendanceCode.findOne({
    cluster: cluster._id,
    workingDate,
  }).populate('history.updatedBy', 'name email role');

  const history = (doc?.history || [])
    .slice()
    .reverse()
    .map((entry) => ({
      _id: entry._id,
      maskedCode: entry.maskedCode,
      action: entry.action,
      updatedBy: entry.updatedBy,
      updatedAt: entry.updatedAt,
    }));

  return {
    cluster: {
      _id: cluster._id,
      clusterName: cluster.clusterName,
      clusterCode: cluster.clusterCode,
    },
    workingDate,
    history,
  };
}

/**
 * Artisan views today's attendance status without exposing the active code.
 */
export async function getArtisanTodayStatus(requester) {
  const artisan = await Artisan.findOne({ user: requester._id }).populate(
    'cluster',
    'clusterName clusterCode'
  );
  if (!artisan) {
    throw new AppError('Artisan profile not found for authenticated user.', 404);
  }

  const policy = await getEffectivePolicy(artisan.cluster._id || artisan.cluster);
  const workingDate = getLocalDateString(new Date(), policy.timezone);

  const [attendance, codeDoc] = await Promise.all([
    ArtisanAttendance.findOne({
      artisan: artisan._id,
      attendanceDate: workingDate,
    }).select('attendanceDate status approvalStatus checkInTime checkOutTime isLate lateByMinutes remarks createdAt'),
    DailyAttendanceCode.findOne({
      cluster: artisan.cluster._id || artisan.cluster,
      workingDate,
      isActive: true,
    }).select('_id isActive lastUpdatedAt'),
  ]);

  return {
    workingDate,
    cluster: artisan.cluster,
    artisanCode: artisan.artisanCode,
    employmentStatus: artisan.employmentStatus,
    hasActiveCode: Boolean(codeDoc?.isActive),
    attendance: attendance || null,
  };
}

/**
 * Artisan submits today's dynamic attendance code to mark themselves PRESENT.
 */
export async function submitDailyCodeAttendance(payload = {}, requester) {
  if (requester.role !== 'ARTISAN') {
    throw new AppError('Only artisans can submit daily attendance codes.', 403);
  }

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

  const rawCode = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : '';
  if (!rawCode) {
    throw new AppError('Invalid attendance code. Please enter today\'s code.', 400);
  }

  const policy = await getEffectivePolicy(artisan.cluster);
  const now = new Date();
  const workingDate = getLocalDateString(now, policy.timezone);

  // Prevent duplicate submission before checking code
  const existingAttendance = await ArtisanAttendance.findOne({
    artisan: artisan._id,
    attendanceDate: workingDate,
  }).select('_id status');
  if (existingAttendance) {
    throw new AppError('Your attendance has already been marked for today.', 409);
  }

  // Always fetch latest active code from DB
  const codeDoc = await DailyAttendanceCode.findOne({
    cluster: artisan.cluster,
    workingDate,
  });

  const submittedHash = hashAttendanceCode(rawCode);

  if (!codeDoc || !codeDoc.isActive) {
    // Check if they entered another cluster's active code
    const otherClusterCode = await DailyAttendanceCode.findOne({
      workingDate,
      activeCodeHash: submittedHash,
      isActive: true,
      cluster: { $ne: artisan.cluster },
    }).select('_id');
    if (otherClusterCode) {
      throw new AppError('This attendance code is not valid for your cluster.', 403);
    }
    throw new AppError(
      'Today\'s attendance code has not been generated yet. Please contact your manager.',
      400
    );
  }

  if (!safeCompareHashes(codeDoc.activeCodeHash, submittedHash)) {
    if (
      Array.isArray(codeDoc.previousCodeHashes) &&
      codeDoc.previousCodeHashes.some((oldHash) => safeCompareHashes(oldHash, submittedHash))
    ) {
      throw new AppError(
        'This attendance code has expired. Please request the latest code from your manager.',
        400
      );
    }

    const otherClusterCode = await DailyAttendanceCode.findOne({
      workingDate,
      activeCodeHash: submittedHash,
      isActive: true,
      cluster: { $ne: artisan.cluster },
    }).select('_id');
    if (otherClusterCode) {
      throw new AppError('This attendance code is not valid for your cluster.', 403);
    }

    throw new AppError('Invalid attendance code. Please enter today\'s code.', 400);
  }

  // Code matches latest active code — compute shift snapshot & lateness
  const { shiftStart } = resolveAttendanceDateAndShiftWindow(now, policy);
  const { isLate, lateByMinutes } = computeLateness(now, shiftStart, policy.graceMinutes);
  const snapshot = buildShiftPolicySnapshot(policy);

  try {
    const created = await createGuardedAttendance({
      artisan: artisan._id,
      user: requester._id,
      cluster: artisan.cluster,
      attendanceDate: workingDate,
      shiftPolicySnapshot: snapshot,
      checkInTime: now,
      status: 'PRESENT',
      approvalStatus: 'APPROVED',
      isLate,
      lateByMinutes,
      source: 'WEB',
      remarks: 'Checked in via daily dynamic attendance code',
      createdBy: requester._id,
      updatedBy: requester._id,
    });

    const populated = await ArtisanAttendance.findById(created._id)
      .populate({
        path: 'artisan',
        select: 'artisanCode employmentStatus cluster user',
        populate: { path: 'user', select: 'name email role' },
      })
      .populate('cluster', 'clusterName clusterCode');

    return populated;
  } catch (err) {
    if (err?.statusCode === 409 || err?.code === 11000) {
      throw new AppError('Your attendance has already been marked for today.', 409);
    }
    throw err;
  }
}
