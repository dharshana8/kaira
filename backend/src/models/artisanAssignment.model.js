import mongoose from 'mongoose';

export const ARTISAN_ASSIGNMENT_STATUSES = Object.freeze([
  'ASSIGNED',
  'ACCEPTED',
  'IN_PROGRESS',
  'COMPLETED',
  'REASSIGNED',
  'CANCELLED',
]);

const artisanAssignmentSchema = new mongoose.Schema(
  {
    productionBatch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionBatch',
      required: [true, 'ProductionBatch reference is required.'],
    },
    productionPlan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionPlan',
      required: [true, 'ProductionPlan reference is required.'],
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    artisan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Artisan',
      required: [true, 'Artisan reference is required.'],
    },
    assignedQuantity: {
      type: Number,
      required: true,
      min: [1, 'assignedQuantity must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'assignedQuantity must be a positive integer.',
      },
    },
    goodQuantity: {
      type: Number,
      default: 0,
      min: [0, 'goodQuantity cannot be negative.'],
    },
    rejectedQuantity: {
      type: Number,
      default: 0,
      min: [0, 'rejectedQuantity cannot be negative.'],
    },
    assignedDate: {
      type: Date,
      default: Date.now,
    },
    expectedCompletionDate: {
      type: Date,
      required: [true, 'expectedCompletionDate is required.'],
    },
    status: {
      type: String,
      enum: {
        values: ARTISAN_ASSIGNMENT_STATUSES,
        message: `Status must be one of: ${ARTISAN_ASSIGNMENT_STATUSES.join(', ')}.`,
      },
      default: 'ASSIGNED',
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'assignedBy user reference is required.'],
    },
    reassignedFrom: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ArtisanAssignment',
      default: null,
    },
    reassignmentReason: {
      type: String,
      trim: true,
      maxlength: [500, 'reassignmentReason cannot exceed 500 characters.'],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'Notes cannot exceed 500 characters.'],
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

artisanAssignmentSchema.index(
  { productionBatch: 1, artisan: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'] },
    },
  }
);
artisanAssignmentSchema.index({ artisan: 1, status: 1 });
artisanAssignmentSchema.index({ cluster: 1, status: 1 });

export const ArtisanAssignment = mongoose.model(
  'ArtisanAssignment',
  artisanAssignmentSchema
);
