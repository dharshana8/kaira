import mongoose from 'mongoose';
import { AppError } from '../utils/appError.js';

export const ATTENDANCE_STATUSES = Object.freeze([
  'CHECKED_IN',
  'ON_BREAK',
  'CHECKED_OUT',
  'ABSENT',
  'ON_LEAVE',
  'HALF_DAY',
  'PRESENT',
]);

export const ATTENDANCE_APPROVAL_STATUSES = Object.freeze([
  'PENDING',
  'APPROVED',
  'CORRECTION_REQUESTED',
  'REJECTED',
]);

export const BREAK_TYPES = Object.freeze(['LUNCH', 'TEA', 'PERSONAL', 'OTHER']);

export const ATTENDANCE_SOURCES = Object.freeze(['WEB', 'MOBILE', 'MANAGER_ENTRY']);

export const ATTENDANCE_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const breakEntrySchema = new mongoose.Schema(
  {
    startTime: {
      type: Date,
      required: [true, 'Break startTime is required.'],
    },
    endTime: {
      type: Date,
      default: null,
    },
    durationMinutes: {
      type: Number,
      default: 0,
      min: [0, 'durationMinutes cannot be negative.'],
    },
    breakType: {
      type: String,
      enum: {
        values: BREAK_TYPES,
        message: `breakType must be one of: ${BREAK_TYPES.join(', ')}.`,
      },
      default: 'OTHER',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [200, 'Break notes cannot exceed 200 characters.'],
    },
  },
  { _id: true }
);

const shiftPolicySnapshotSchema = new mongoose.Schema(
  {
    shiftStartTime: { type: String, required: true },
    shiftEndTime: { type: String, required: true },
    crossesMidnight: { type: Boolean, required: true },
    earlyCheckInBufferMinutes: { type: Number, required: true },
    graceMinutes: { type: Number, required: true },
    standardWorkMinutes: { type: Number, required: true },
    fullDayThresholdMinutes: { type: Number, required: true },
    halfDayThresholdMinutes: { type: Number, required: true },
    maxBreakMinutes: { type: Number, required: true },
    timezone: { type: String, required: true },
  },
  { _id: false }
);

const artisanAttendanceSchema = new mongoose.Schema(
  {
    artisan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Artisan',
      required: [true, 'Artisan reference is required.'],
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required.'],
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    attendanceDate: {
      type: String,
      required: [true, 'attendanceDate is required.'],
      match: [ATTENDANCE_DATE_REGEX, 'attendanceDate must be in YYYY-MM-DD format.'],
    },
    shiftPolicySnapshot: {
      type: shiftPolicySnapshotSchema,
      required: [true, 'shiftPolicySnapshot is required.'],
      immutable: true,
    },
    checkInTime: {
      type: Date,
      default: null,
    },
    checkOutTime: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: {
        values: ATTENDANCE_STATUSES,
        message: `status must be one of: ${ATTENDANCE_STATUSES.join(', ')}.`,
      },
      default: 'CHECKED_IN',
    },
    approvalStatus: {
      type: String,
      enum: {
        values: ATTENDANCE_APPROVAL_STATUSES,
        message: `approvalStatus must be one of: ${ATTENDANCE_APPROVAL_STATUSES.join(', ')}.`,
      },
      default: 'PENDING',
    },
    breaks: {
      type: [breakEntrySchema],
      default: [],
    },
    totalBreakMinutes: {
      type: Number,
      default: 0,
      min: [0, 'totalBreakMinutes cannot be negative.'],
    },
    excessBreakMinutes: {
      type: Number,
      default: 0,
      min: [0, 'excessBreakMinutes cannot be negative.'],
    },
    isBreakExceeded: {
      type: Boolean,
      default: false,
    },
    grossMinutes: {
      type: Number,
      default: 0,
      min: [0, 'grossMinutes cannot be negative.'],
    },
    netWorkedMinutes: {
      type: Number,
      default: 0,
      min: [0, 'netWorkedMinutes cannot be negative.'],
    },
    overtimeMinutes: {
      type: Number,
      default: 0,
      min: [0, 'overtimeMinutes cannot be negative.'],
    },
    isLate: {
      type: Boolean,
      default: false,
    },
    lateByMinutes: {
      type: Number,
      default: 0,
      min: [0, 'lateByMinutes cannot be negative.'],
    },
    isEarlyDeparture: {
      type: Boolean,
      default: false,
    },
    earlyDepartureMinutes: {
      type: Number,
      default: 0,
      min: [0, 'earlyDepartureMinutes cannot be negative.'],
    },
    source: {
      type: String,
      enum: {
        values: ATTENDANCE_SOURCES,
        message: `source must be one of: ${ATTENDANCE_SOURCES.join(', ')}.`,
      },
      default: 'WEB',
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    remarks: {
      type: String,
      trim: true,
      maxlength: [500, 'Remarks cannot exceed 500 characters.'],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'createdBy user reference is required.'],
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    lastCorrectionOperationId: {
      type: String,
      default: null,
    },
    resolutionLockEpoch: {
      type: Number,
      default: 0,
      min: [0, 'resolutionLockEpoch cannot be negative.'],
    },
    resolutionLock: {
      type: new mongoose.Schema(
        {
          correctionId: { type: mongoose.Schema.Types.ObjectId, required: true },
          operationId: { type: String, required: true },
          fencingToken: { type: Number, required: true },
          acquiredAt: { type: Date, required: true },
          renewedAt: { type: Date, required: true },
          leaseExpiresAt: { type: Date, required: true },
        },
        { _id: false }
      ),
      default: null,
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

// One attendance record per artisan per business date
artisanAttendanceSchema.index({ artisan: 1, attendanceDate: 1 }, { unique: true });

// At most one open attendance session per artisan across all dates
artisanAttendanceSchema.index(
  { artisan: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['CHECKED_IN', 'ON_BREAK'] },
    },
  }
);

artisanAttendanceSchema.index({ cluster: 1, attendanceDate: 1, status: 1 });
artisanAttendanceSchema.index({ cluster: 1, approvalStatus: 1, attendanceDate: -1 });

// Enforce application-level immutability of shiftPolicySnapshot across save() and query updates
artisanAttendanceSchema.pre('save', function guardImmutableSnapshot() {
  if (!this.isNew && this.isModified('shiftPolicySnapshot')) {
    throw new AppError(
      'shiftPolicySnapshot is immutable and cannot be modified after creation.',
      400
    );
  }
});

function hasSnapshotMutation(update) {
  if (!update || typeof update !== 'object') return false;
  const checkKeys = (obj) =>
    obj &&
    typeof obj === 'object' &&
    Object.keys(obj).some(
      (k) => k === 'shiftPolicySnapshot' || k.startsWith('shiftPolicySnapshot.')
    );

  if (checkKeys(update)) return true;
  for (const op of ['$set', '$unset', '$setOnInsert']) {
    if (checkKeys(update[op])) return true;
  }
  return false;
}

artisanAttendanceSchema.pre(
  ['findOneAndUpdate', 'updateOne', 'updateMany'],
  function guardImmutableSnapshotUpdate() {
    if (hasSnapshotMutation(this.getUpdate())) {
      throw new AppError(
        'shiftPolicySnapshot is immutable and cannot be modified after creation.',
        400
      );
    }
  }
);

export const ArtisanAttendance = mongoose.model(
  'ArtisanAttendance',
  artisanAttendanceSchema
);
