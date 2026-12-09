import mongoose from 'mongoose';
import {
  ATTENDANCE_APPROVAL_STATUSES,
  ATTENDANCE_DATE_REGEX,
  ATTENDANCE_STATUSES,
  BREAK_TYPES,
} from './artisanAttendance.model.js';

export const CORRECTION_REQUEST_TYPES = Object.freeze([
  'MISSED_CHECK_OUT',
  'BREAK_ADJUSTMENT',
]);

export const CORRECTION_STATUSES = Object.freeze([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);

export const CORRECTION_SYNC_STATES = Object.freeze([
  'SYNC_PENDING_SUBMIT',
  'SYNC_PENDING_APPROVE',
  'SYNC_PENDING_REJECT',
  'SYNC_PENDING_CANCEL',
  'SYNC_PENDING_RESOLVE',
  'SYNCED',
  'SYNC_ABORTED',
  'SYNC_CONFLICT',
  'MANUAL_INTERVENTION_REQUIRED',
]);

export const ACTIVE_PENDING_CORRECTION_FILTER = Object.freeze({
  status: 'PENDING',
  syncState: 'SYNCED',
});

const snapshotBreakSchema = new mongoose.Schema(
  {
    startTime: { type: Date, required: true },
    endTime: { type: Date, default: null },
    durationMinutes: { type: Number, default: 0 },
    breakType: { type: String, enum: BREAK_TYPES, default: 'OTHER' },
    notes: { type: String },
  },
  { _id: true }
);

const previousSnapshotSchema = new mongoose.Schema(
  {
    checkInTime: { type: Date, default: null },
    checkOutTime: { type: Date, default: null },
    status: { type: String, enum: ATTENDANCE_STATUSES, required: true },
    approvalStatus: {
      type: String,
      enum: ATTENDANCE_APPROVAL_STATUSES,
      required: true,
    },
    breaks: { type: [snapshotBreakSchema], default: [] },
    totalBreakMinutes: { type: Number, default: 0 },
    excessBreakMinutes: { type: Number, default: 0 },
    isBreakExceeded: { type: Boolean, default: false },
    grossMinutes: { type: Number, default: 0 },
    netWorkedMinutes: { type: Number, default: 0 },
    overtimeMinutes: { type: Number, default: 0 },
    isLate: { type: Boolean, default: false },
    lateByMinutes: { type: Number, default: 0 },
    isEarlyDeparture: { type: Boolean, default: false },
    earlyDepartureMinutes: { type: Number, default: 0 },
    attendanceVersionAtSubmission: { type: Number, required: true },
  },
  { _id: false }
);

const requestedBreakSchema = new mongoose.Schema(
  {
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    breakType: { type: String, enum: BREAK_TYPES, default: 'OTHER' },
    notes: { type: String, trim: true, maxlength: 200 },
  },
  { _id: false }
);

const requestedChangesSchema = new mongoose.Schema(
  {
    checkOutTime: { type: Date, default: null },
    breaks: { type: [requestedBreakSchema], default: undefined },
  },
  { _id: false }
);

const activeOperationSchema = new mongoose.Schema(
  {
    operationId: { type: String, required: true },
    action: {
      type: String,
      enum: ['SUBMIT', 'APPROVE', 'REJECT', 'CANCEL'],
      required: true,
    },
    expectedBeforeVersion: { type: Number, required: true },
    expectedAfterVersion: { type: Number, required: true },
    startedAt: { type: Date, required: true },
  },
  { _id: false }
);

const attendanceCorrectionSchema = new mongoose.Schema(
  {
    artisan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Artisan',
      required: [true, 'Artisan reference is required.'],
      immutable: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required.'],
      immutable: true,
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
      immutable: true,
    },
    attendance: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ArtisanAttendance',
      required: [true, 'ArtisanAttendance reference is required.'],
      immutable: true,
    },
    attendanceDate: {
      type: String,
      required: [true, 'attendanceDate is required.'],
      match: [ATTENDANCE_DATE_REGEX, 'attendanceDate must be in YYYY-MM-DD format.'],
      immutable: true,
    },
    requestType: {
      type: String,
      required: [true, 'requestType is required.'],
      enum: {
        values: CORRECTION_REQUEST_TYPES,
        message: `requestType must be one of: ${CORRECTION_REQUEST_TYPES.join(', ')}.`,
      },
      immutable: true,
    },
    reason: {
      type: String,
      required: [true, 'reason is required.'],
      trim: true,
      minlength: [5, 'reason must be at least 5 characters long.'],
      maxlength: [500, 'reason cannot exceed 500 characters.'],
      immutable: true,
    },
    previousSnapshot: {
      type: previousSnapshotSchema,
      required: [true, 'previousSnapshot is required.'],
      immutable: true,
    },
    requestedChanges: {
      type: requestedChangesSchema,
      required: [true, 'requestedChanges is required.'],
      immutable: true,
    },
    attendanceVersionAfterCorrectionRequest: {
      type: Number,
      default: null,
    },
    status: {
      type: String,
      enum: {
        values: CORRECTION_STATUSES,
        message: `status must be one of: ${CORRECTION_STATUSES.join(', ')}.`,
      },
      default: 'PENDING',
    },
    syncState: {
      type: String,
      enum: {
        values: CORRECTION_SYNC_STATES,
        message: `syncState must be one of: ${CORRECTION_SYNC_STATES.join(', ')}.`,
      },
      default: 'SYNC_PENDING_SUBMIT',
    },
    activeOperation: {
      type: activeOperationSchema,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'submittedBy user reference is required.'],
      immutable: true,
    },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewerComments: { type: String, trim: true, maxlength: 500 },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    appliedAt: { type: Date, default: null },
    conflictDetectedAt: { type: Date, default: null },
    conflictReason: { type: String, trim: true, maxlength: 300, default: null },
    pendingResolution: {
      type: new mongoose.Schema(
        {
          resolutionOperationId: { type: String, required: true },
          fencingToken: { type: Number, default: null },
          resolutionAction: {
            type: String,
            enum: ['CANCEL_CORRECTION', 'CONFIRM_EXTERNAL_SYNC'],
            required: true,
          },
          resolutionNotes: { type: String, required: true, trim: true, maxlength: 500 },
          expectedAttendanceVersion: { type: Number, required: true },
          confirmInterveningUpdates: { type: Boolean, default: false },
          resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          startedAt: { type: Date, required: true },
        },
        { _id: false }
      ),
      default: null,
    },
    conflictResolution: {
      type: new mongoose.Schema(
        {
          originalOperation: { type: activeOperationSchema, required: true },
          conflictDetectedAt: { type: Date, default: null },
          conflictReason: { type: String, default: null },
          resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          resolvedAt: { type: Date, required: true },
          resolutionAction: {
            type: String,
            enum: ['CANCEL_CORRECTION', 'CONFIRM_EXTERNAL_SYNC'],
            required: true,
          },
          resolutionNotes: { type: String, required: true, trim: true, maxlength: 500 },
          observedAttendanceVersion: { type: Number, required: true },
          resultingSyncState: {
            type: String,
            enum: ['SYNCED', 'MANUAL_INTERVENTION_REQUIRED'],
            required: true,
          },
        },
        { _id: false }
      ),
      default: null,
      immutable: (doc) => Boolean(doc && doc.conflictResolution != null),
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// At most one active (SYNCED) PENDING correction request per attendance record
attendanceCorrectionSchema.index(
  { attendance: 1 },
  {
    unique: true,
    partialFilterExpression: ACTIVE_PENDING_CORRECTION_FILTER,
  }
);

// Fast lookup for incomplete two-document operations
attendanceCorrectionSchema.index({ syncState: 1, updatedAt: 1 });
attendanceCorrectionSchema.index({ status: 1, appliedAt: 1 });
attendanceCorrectionSchema.index({ artisan: 1, createdAt: -1 });
attendanceCorrectionSchema.index({ cluster: 1, status: 1, createdAt: -1 });
attendanceCorrectionSchema.index({ attendance: 1, createdAt: -1 });

// Enforce write-once immutability for conflictResolution via .save()
// Mongoose's immutable option does not fire for in-place subdoc field mutations
// (e.g. doc.conflictResolution.resolutionNotes = 'x'), so we use a pre-save hook.
// Calling unmarkModified on the path and all sub-paths causes Mongoose to omit
// conflictResolution from the $set delta, silently dropping the mutation.
attendanceCorrectionSchema.pre('save', function () {
  if (this.isNew || !this.isModified('conflictResolution')) return;
  // Allow the first write (null -> value): if the path is modified but the
  // current value was null before the assignment, this is the initial set.
  // Detect a pre-existing persisted subdoc: after findById, Mongoose wraps
  // the subdoc in an EmbeddedDocument which has a $__ property.
  // For a first write from null, the value is a plain cast object without $__.
  // However, mutating a sub-field (cr.notes = 'x') keeps the same EmbeddedDocument
  // reference, so $__ is present. Use that to distinguish.
  const cr = this.get('conflictResolution');
  // If cr has $__ it is a Mongoose EmbeddedDocument loaded from DB — block the write.
  // If cr is a plain object (first write from null) — allow it.
  if (cr != null && cr.$__ !== undefined) {
    // Unmark the entire path and every known sub-path to drop from delta.
    this.unmarkModified('conflictResolution');
    for (const key of Object.keys(cr.toObject ? cr.toObject() : cr)) {
      this.unmarkModified(`conflictResolution.${key}`);
    }
  }
});

function targetsConflictResolution(update) {
  if (!update || typeof update !== 'object') return false;
  for (const [key, val] of Object.entries(update)) {
    if (key === 'conflictResolution' || key.startsWith('conflictResolution.')) {
      return true;
    }
    if (key.startsWith('$') && val && typeof val === 'object') {
      for (const subKey of Object.keys(val)) {
        if (subKey === 'conflictResolution' || subKey.startsWith('conflictResolution.')) {
          return true;
        }
      }
      // Also check $rename target values
      if (key === '$rename') {
        for (const targetVal of Object.values(val)) {
          if (
            typeof targetVal === 'string' &&
            (targetVal === 'conflictResolution' || targetVal.startsWith('conflictResolution.'))
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

attendanceCorrectionSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], async function () {
  const update = this.getUpdate();
  if (!targetsConflictResolution(update)) return;

  const filter = this.getFilter() || {};
  const existing = await this.model
    .findOne({ ...filter, conflictResolution: { $ne: null } })
    .select('_id')
    .lean();
  if (existing) {
    throw new Error('conflictResolution is immutable once set.');
  }
});

export const AttendanceCorrectionRequest = mongoose.model(
  'AttendanceCorrectionRequest',
  attendanceCorrectionSchema
);
