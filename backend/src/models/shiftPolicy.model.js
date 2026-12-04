import mongoose from 'mongoose';

export const TIME_HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_SHIFT_POLICY = Object.freeze({
  shiftStartTime: '09:00',
  shiftEndTime: '17:30',
  crossesMidnight: false,
  earlyCheckInBufferMinutes: 120,
  graceMinutes: 15,
  standardWorkMinutes: 480,
  fullDayThresholdMinutes: 450,
  halfDayThresholdMinutes: 240,
  maxBreakMinutes: 60,
  timezone: 'Asia/Kolkata',
});

const shiftPolicySchema = new mongoose.Schema(
  {
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
      unique: true,
    },
    shiftStartTime: {
      type: String,
      required: [true, 'shiftStartTime is required.'],
      trim: true,
      match: [TIME_HH_MM_REGEX, 'shiftStartTime must be in HH:mm (24-hour) format.'],
      default: DEFAULT_SHIFT_POLICY.shiftStartTime,
    },
    shiftEndTime: {
      type: String,
      required: [true, 'shiftEndTime is required.'],
      trim: true,
      match: [TIME_HH_MM_REGEX, 'shiftEndTime must be in HH:mm (24-hour) format.'],
      default: DEFAULT_SHIFT_POLICY.shiftEndTime,
    },
    crossesMidnight: {
      type: Boolean,
      default: DEFAULT_SHIFT_POLICY.crossesMidnight,
    },
    earlyCheckInBufferMinutes: {
      type: Number,
      default: DEFAULT_SHIFT_POLICY.earlyCheckInBufferMinutes,
      min: [0, 'earlyCheckInBufferMinutes cannot be negative.'],
      max: [240, 'earlyCheckInBufferMinutes cannot exceed 240.'],
      validate: {
        validator: Number.isInteger,
        message: 'earlyCheckInBufferMinutes must be an integer.',
      },
    },
    graceMinutes: {
      type: Number,
      default: DEFAULT_SHIFT_POLICY.graceMinutes,
      min: [0, 'graceMinutes cannot be negative.'],
      max: [120, 'graceMinutes cannot exceed 120.'],
      validate: {
        validator: Number.isInteger,
        message: 'graceMinutes must be an integer.',
      },
    },
    standardWorkMinutes: {
      type: Number,
      default: DEFAULT_SHIFT_POLICY.standardWorkMinutes,
      min: [60, 'standardWorkMinutes must be at least 60.'],
      max: [960, 'standardWorkMinutes cannot exceed 960.'],
      validate: {
        validator: Number.isInteger,
        message: 'standardWorkMinutes must be an integer.',
      },
    },
    fullDayThresholdMinutes: {
      type: Number,
      default: DEFAULT_SHIFT_POLICY.fullDayThresholdMinutes,
      min: [30, 'fullDayThresholdMinutes must be at least 30.'],
      validate: {
        validator: Number.isInteger,
        message: 'fullDayThresholdMinutes must be an integer.',
      },
    },
    halfDayThresholdMinutes: {
      type: Number,
      default: DEFAULT_SHIFT_POLICY.halfDayThresholdMinutes,
      min: [15, 'halfDayThresholdMinutes must be at least 15.'],
      validate: {
        validator: Number.isInteger,
        message: 'halfDayThresholdMinutes must be an integer.',
      },
    },
    maxBreakMinutes: {
      type: Number,
      default: DEFAULT_SHIFT_POLICY.maxBreakMinutes,
      min: [0, 'maxBreakMinutes cannot be negative.'],
      max: [180, 'maxBreakMinutes cannot exceed 180.'],
      validate: {
        validator: Number.isInteger,
        message: 'maxBreakMinutes must be an integer.',
      },
    },
    timezone: {
      type: String,
      required: [true, 'timezone is required.'],
      trim: true,
      default: DEFAULT_SHIFT_POLICY.timezone,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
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

export const ShiftPolicy = mongoose.model('ShiftPolicy', shiftPolicySchema);
