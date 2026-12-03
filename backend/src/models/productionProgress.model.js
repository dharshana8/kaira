import mongoose from 'mongoose';

export const PROGRESS_ENTRY_TYPES = Object.freeze([
  'PROGRESS',
  'REJECTION',
  'REWORK_COMPLETION',
]);

const productionProgressSchema = new mongoose.Schema(
  {
    productionPlan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionPlan',
      required: [true, 'ProductionPlan reference is required.'],
    },
    productionBatch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionBatch',
      required: [true, 'ProductionBatch reference is required.'],
    },
    artisanAssignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ArtisanAssignment',
      default: null,
    },
    productionTask: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionTask',
      default: null,
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required.'],
    },
    artisan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Artisan',
      required: [true, 'Artisan reference is required.'],
    },
    entryType: {
      type: String,
      required: true,
      enum: {
        values: PROGRESS_ENTRY_TYPES,
        message: `entryType must be one of: ${PROGRESS_ENTRY_TYPES.join(', ')}.`,
      },
      default: 'PROGRESS',
    },
    goodQuantityDelta: {
      type: Number,
      default: 0,
      min: [0, 'goodQuantityDelta cannot be negative.'],
    },
    rejectedQuantityDelta: {
      type: Number,
      default: 0,
      min: [0, 'rejectedQuantityDelta cannot be negative.'],
    },
    reworkedQuantityDelta: {
      type: Number,
      default: 0,
      min: [0, 'reworkedQuantityDelta cannot be negative.'],
    },
    cumulativeBatchGoodQuantity: {
      type: Number,
      required: true,
      min: [0, 'cumulativeBatchGoodQuantity cannot be negative.'],
    },
    cumulativeBatchRejectedQuantity: {
      type: Number,
      required: true,
      min: [0, 'cumulativeBatchRejectedQuantity cannot be negative.'],
    },
    submissionKey: {
      type: String,
      trim: true,
      maxlength: [100, 'submissionKey cannot exceed 100 characters.'],
    },
    remarks: {
      type: String,
      trim: true,
      maxlength: [500, 'Remarks cannot exceed 500 characters.'],
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'recordedBy user reference is required.'],
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

productionProgressSchema.index({ productionBatch: 1, createdAt: -1 });
productionProgressSchema.index({ artisan: 1, createdAt: -1 });
productionProgressSchema.index({ productionPlan: 1, createdAt: -1 });
productionProgressSchema.index(
  { productionBatch: 1, submissionKey: 1 },
  {
    unique: true,
    partialFilterExpression: { submissionKey: { $type: 'string' } },
  }
);

export const ProductionProgress = mongoose.model(
  'ProductionProgress',
  productionProgressSchema
);
