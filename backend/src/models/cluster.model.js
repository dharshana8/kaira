import mongoose from 'mongoose';

export const PHONE_REGEX = /^\+?[0-9\s\-]{7,20}$/;

const clusterSchema = new mongoose.Schema(
  {
    clusterName: {
      type: String,
      required: [true, 'Cluster name is required.'],
      trim: true,
      minlength: [2, 'Cluster name must be at least 2 characters long.'],
      maxlength: [120, 'Cluster name cannot exceed 120 characters.'],
    },
    clusterCode: {
      type: String,
      required: [true, 'Cluster code is required.'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [2, 'Cluster code must be at least 2 characters long.'],
      maxlength: [30, 'Cluster code cannot exceed 30 characters.'],
    },
    village: {
      type: String,
      required: [true, 'Village is required.'],
      trim: true,
    },
    district: {
      type: String,
      required: [true, 'District is required.'],
      trim: true,
    },
    state: {
      type: String,
      required: [true, 'State is required.'],
      trim: true,
    },
    address: {
      type: String,
      required: [true, 'Address is required.'],
      trim: true,
    },
    manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Cluster manager is required.'],
    },
    contactNumber: {
      type: String,
      required: [true, 'Contact number is required.'],
      trim: true,
      match: [PHONE_REGEX, 'Please provide a valid contact number.'],
    },
    isActive: {
      type: Boolean,
      default: true,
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

clusterSchema.index({ manager: 1 });
clusterSchema.index({ state: 1, district: 1 });

export const Cluster = mongoose.model('Cluster', clusterSchema);
