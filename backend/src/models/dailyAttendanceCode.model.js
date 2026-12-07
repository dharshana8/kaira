import mongoose from 'mongoose';
import { ATTENDANCE_DATE_REGEX } from './artisanAttendance.model.js';

const dailyCodeHistoryEntrySchema = new mongoose.Schema(
  {
    codeHash: {
      type: String,
      required: true,
    },
    maskedCode: {
      type: String,
      required: true,
    },
    action: {
      type: String,
      enum: ['CREATED', 'UPDATED'],
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { _id: true }
);

const dailyAttendanceCodeSchema = new mongoose.Schema(
  {
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    workingDate: {
      type: String,
      required: [true, 'workingDate is required.'],
      match: [ATTENDANCE_DATE_REGEX, 'workingDate must be in YYYY-MM-DD format.'],
    },
    activeCodeHash: {
      type: String,
      required: [true, 'activeCodeHash is required.'],
    },
    encryptedCode: {
      type: String,
      required: [true, 'encryptedCode is required.'],
    },
    previousCodeHashes: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    lastUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'lastUpdatedBy is required.'],
    },
    lastUpdatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    history: {
      type: [dailyCodeHistoryEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.activeCodeHash;
        delete ret.encryptedCode;
        delete ret.previousCodeHashes;
        delete ret.__v;
        return ret;
      },
    },
  }
);

dailyAttendanceCodeSchema.index({ cluster: 1, workingDate: 1 }, { unique: true });
dailyAttendanceCodeSchema.index({ workingDate: 1, activeCodeHash: 1, isActive: 1 });

export const DailyAttendanceCode = mongoose.model(
  'DailyAttendanceCode',
  dailyAttendanceCodeSchema
);
