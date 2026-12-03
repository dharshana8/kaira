import mongoose from 'mongoose';
import { PHONE_REGEX } from './cluster.model.js';

export const EMPLOYMENT_STATUSES = Object.freeze([
  'ACTIVE',
  'ON_LEAVE',
  'INACTIVE',
  'SUSPENDED',
]);

const artisanSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Associated user is required.'],
      unique: true,
    },
    artisanCode: {
      type: String,
      required: [true, 'Artisan code is required.'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [2, 'Artisan code must be at least 2 characters long.'],
      maxlength: [30, 'Artisan code cannot exceed 30 characters.'],
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster assignment is required.'],
    },
    phoneNumber: {
      type: String,
      required: [true, 'Phone number is required.'],
      trim: true,
      match: [PHONE_REGEX, 'Please provide a valid phone number.'],
    },
    address: {
      type: String,
      required: [true, 'Address is required.'],
      trim: true,
    },
    skills: {
      type: [String],
      default: [],
      set: (values) =>
        Array.isArray(values)
          ? [...new Set(values.map((v) => String(v).trim()).filter(Boolean))]
          : [],
    },
    experienceYears: {
      type: Number,
      default: 0,
      min: [0, 'Experience years cannot be negative.'],
      max: [80, 'Experience years cannot exceed 80.'],
    },
    joiningDate: {
      type: Date,
      default: Date.now,
    },
    employmentStatus: {
      type: String,
      enum: {
        values: EMPLOYMENT_STATUSES,
        message: `Employment status must be one of: ${EMPLOYMENT_STATUSES.join(', ')}.`,
      },
      default: 'ACTIVE',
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

artisanSchema.index({ cluster: 1, employmentStatus: 1 });

export const Artisan = mongoose.model('Artisan', artisanSchema);
