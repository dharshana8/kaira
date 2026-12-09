import {
  ACTIVE_PENDING_CORRECTION_FILTER,
  AttendanceCorrectionRequest,
} from '../models/attendanceCorrection.model.js';

const INDEX_NAME = 'attendance_1';
const ATTENDANCE_KEY = { attendance: 1 };
const LEGACY_FILTER = { status: 'PENDING' };

function hasExactEntries(value, expected) {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const actualKeys = Object.keys(value).sort();
  const expectedKeys = Object.keys(expected).sort();
  return (
    actualKeys.length === expectedKeys.length &&
    actualKeys.every(
      (key, index) => key === expectedKeys[index] && value[key] === expected[key]
    )
  );
}

function isAttendanceIndex(index) {
  return hasExactEntries(index.key, ATTENDANCE_KEY);
}

function isCurrentIndex(index) {
  return (
    index.name === INDEX_NAME &&
    index.unique === true &&
    isAttendanceIndex(index) &&
    hasExactEntries(index.partialFilterExpression, ACTIVE_PENDING_CORRECTION_FILTER)
  );
}

function isKnownLegacyIndex(index) {
  return (
    index.name === INDEX_NAME &&
    index.unique === true &&
    isAttendanceIndex(index) &&
    hasExactEntries(index.partialFilterExpression, LEGACY_FILTER)
  );
}

async function listIndexes(collection) {
  try {
    return await collection.indexes();
  } catch (error) {
    if (error.code === 26 || error.codeName === 'NamespaceNotFound') {
      return [];
    }
    throw error;
  }
}

async function findDuplicateActiveRequests(collection) {
  try {
    return await collection.aggregate([
      { $match: ACTIVE_PENDING_CORRECTION_FILTER },
      { $group: { _id: '$attendance', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $limit: 10 },
    ]).toArray();
  } catch (error) {
    if (error.code === 26 || error.codeName === 'NamespaceNotFound') {
      return [];
    }
    throw error;
  }
}

/**
 * Replaces only the known legacy unique index after validating data for the target constraint.
 */
export async function migrateAttendanceCorrectionIndex(
  modelCollection = AttendanceCorrectionRequest.collection
) {
  const collection = modelCollection.collection || modelCollection;
  const indexes = await listIndexes(collection);
  const existingIndex = indexes.find((index) => index.name === INDEX_NAME);

  if (existingIndex && isCurrentIndex(existingIndex)) {
    return { changed: false, indexName: INDEX_NAME };
  }
  if (existingIndex && !isKnownLegacyIndex(existingIndex)) {
    throw new Error(
      `Refusing to replace unexpected "${INDEX_NAME}" index definition.`
    );
  }

  const duplicateRecords = await findDuplicateActiveRequests(collection);
  if (duplicateRecords.length > 0) {
    const attendanceIds = duplicateRecords.map((record) => String(record._id));
    throw new Error(
      `Cannot create "${INDEX_NAME}": duplicate active correction requests exist for attendance IDs: ${attendanceIds.join(', ')}.`
    );
  }

  if (existingIndex) {
    await collection.dropIndex(INDEX_NAME);
  }
  await collection.createIndex(ATTENDANCE_KEY, {
    name: INDEX_NAME,
    unique: true,
    partialFilterExpression: ACTIVE_PENDING_CORRECTION_FILTER,
  });

  return { changed: true, indexName: INDEX_NAME };
}
