import { ArtisanAttendance } from '../models/artisanAttendance.model.js';
import { AppError } from '../utils/appError.js';

const DEFAULT_LOCK_LEASE_MS = 30 * 1000;

function unlockedFilter(now = new Date()) {
  return {
    $or: [
      { resolutionLock: null },
      { 'resolutionLock.leaseExpiresAt': { $lt: now } },
    ],
  };
}

/**
 * Sole authorized application-level creator for ArtisanAttendance documents.
 */
export async function createGuardedAttendance(data, { session = null } = {}) {
  try {
    const docs = await ArtisanAttendance.create(
      [data],
      session ? { session } : undefined
    );
    return docs[0];
  } catch (error) {
    if (error.code === 11000) {
      throw new AppError(
        `Duplicate or concurrent check-in detected for ${data.attendanceDate}.`,
        409
      );
    }
    throw error;
  }
}

/**
 * Sole authorized application-level updater for ArtisanAttendance business fields.
 * Enforces __v optimistic concurrency and rejects writes while an unexpired resolutionLock is held.
 */
export async function updateGuardedAttendance({
  attendanceId,
  expectedVersion,
  extraFilter = {},
  setFields = {},
  pushFields = null,
  actorId,
  now = new Date(),
  session = null,
  conflictMessage = 'Concurrent attendance state conflict. Please retry.',
}) {
  if (
    setFields.shiftPolicySnapshot !== undefined ||
    Object.keys(setFields).some((k) => k.startsWith('shiftPolicySnapshot.'))
  ) {
    throw new AppError(
      'shiftPolicySnapshot is immutable and cannot be modified.',
      400
    );
  }

  const filter = {
    _id: attendanceId,
    __v: expectedVersion,
    ...extraFilter,
    ...unlockedFilter(now),
  };

  const update = {
    $set: {
      ...setFields,
      ...(actorId ? { updatedBy: actorId } : {}),
    },
    $inc: { __v: 1 },
  };
  if (pushFields) {
    update.$push = pushFields;
  }

  const updated = await ArtisanAttendance.findOneAndUpdate(filter, update, {
    returnDocument: 'after',
    ...(session ? { session } : {}),
  });

  if (!updated) {
    const current = await ArtisanAttendance.findById(attendanceId).select(
      '__v resolutionLock'
    );
    if (
      current?.resolutionLock &&
      current.resolutionLock.leaseExpiresAt >= now
    ) {
      throw new AppError(
        'Attendance record is temporarily locked for conflict resolution.',
        409
      );
    }
    throw new AppError(conflictMessage, 409);
  }

  return updated;
}

/**
 * Atomically acquires a lease-based resolutionLock and increments resolutionLockEpoch
 * to produce a monotonically increasing fencingToken.
 */
export async function acquireResolutionLock({
  attendanceId,
  expectedVersion = undefined,
  correctionId,
  operationId,
  leaseMs,
  ttlMs,
  now = new Date(),
}) {
  const effectiveLeaseMs = leaseMs ?? ttlMs ?? DEFAULT_LOCK_LEASE_MS;
  const leaseExpiresAt = new Date(now.getTime() + effectiveLeaseMs);

  const updated = await ArtisanAttendance.findOneAndUpdate(
    {
      _id: attendanceId,
      ...(expectedVersion !== undefined ? { __v: expectedVersion } : {}),
      ...unlockedFilter(now),
    },
    [
      {
        $set: {
          resolutionLockEpoch: {
            $add: [{ $ifNull: ['$resolutionLockEpoch', 0] }, 1],
          },
          resolutionLock: {
            correctionId,
            operationId,
            fencingToken: {
              $add: [{ $ifNull: ['$resolutionLockEpoch', 0] }, 1],
            },
            acquiredAt: now,
            renewedAt: now,
            leaseExpiresAt,
          },
        },
      },
    ],
    { returnDocument: 'after', updatePipeline: true }
  );

  if (!updated) {
    throw new AppError(
      'Failed to acquire resolution lock: attendance version changed or lock is held.',
      409
    );
  }

  return {
    attendance: updated,
    fencingToken: updated.resolutionLock.fencingToken,
  };
}

/**
 * Renews an active resolutionLock only if operationId, fencingToken, and lease are still valid.
 */
export async function renewResolutionLock({
  attendanceId,
  operationId,
  fencingToken,
  leaseMs = DEFAULT_LOCK_LEASE_MS,
  now = new Date(),
}) {
  const leaseExpiresAt = new Date(now.getTime() + leaseMs);

  const updated = await ArtisanAttendance.findOneAndUpdate(
    {
      _id: attendanceId,
      'resolutionLock.operationId': operationId,
      'resolutionLock.fencingToken': fencingToken,
      'resolutionLock.leaseExpiresAt': { $gte: now },
    },
    {
      $set: {
        'resolutionLock.renewedAt': now,
        'resolutionLock.leaseExpiresAt': leaseExpiresAt,
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new AppError(
      'Resolution lock expired or was taken over by a newer fencing token.',
      409
    );
  }

  return updated;
}

/**
 * Releases resolutionLock only if owned by the matching operationId and fencingToken.
 */
export async function releaseResolutionLock({
  attendanceId,
  operationId,
  fencingToken,
}) {
  return ArtisanAttendance.findOneAndUpdate(
    {
      _id: attendanceId,
      'resolutionLock.operationId': operationId,
      'resolutionLock.fencingToken': fencingToken,
    },
    { $set: { resolutionLock: null } },
    { returnDocument: 'after' }
  );
}
