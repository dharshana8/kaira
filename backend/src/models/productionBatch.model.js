import mongoose from 'mongoose';
import { MEASUREMENT_UNITS } from './rawMaterial.model.js';

export const BATCH_TYPES = Object.freeze(['ORIGINAL', 'REWORK', 'REPLACEMENT']);

export const PRODUCTION_BATCH_STATUSES = Object.freeze([
  'PLANNED',
  'READY',
  'IN_PROGRESS',
  'ON_HOLD',
  'PRODUCTION_COMPLETED',
  'QC_PENDING',
  'QC_APPROVED',
  'REWORK_REQUIRED',
  'CANCELLED',
]);

const batchMaterialAllocationSchema = new mongoose.Schema(
  {
    rawMaterial: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RawMaterial',
      required: [true, 'Raw material reference is required.'],
    },
    unit: {
      type: String,
      required: [true, 'Measurement unit is required.'],
      lowercase: true,
      trim: true,
      enum: {
        values: MEASUREMENT_UNITS,
        message: `Unit must be one of: ${MEASUREMENT_UNITS.join(', ')}.`,
      },
    },
    allocatedQuantity: {
      type: Number,
      required: true,
      min: [0, 'allocatedQuantity cannot be negative.'],
    },
    consumedQuantity: {
      type: Number,
      default: 0,
      min: [0, 'consumedQuantity cannot be negative.'],
    },
  },
  { _id: false }
);

const productionBatchSchema = new mongoose.Schema(
  {
    batchNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    batchType: {
      type: String,
      enum: {
        values: BATCH_TYPES,
        message: `batchType must be one of: ${BATCH_TYPES.join(', ')}.`,
      },
      default: 'ORIGINAL',
    },
    parentBatch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionBatch',
      default: null,
    },
    productionPlan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionPlan',
      required: [true, 'ProductionPlan reference is required.'],
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: [true, 'Order reference is required.'],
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
    unit: {
      type: String,
      required: true,
      trim: true,
    },
    plannedQuantity: {
      type: Number,
      required: true,
      min: [1, 'plannedQuantity must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'plannedQuantity must be a positive integer.',
      },
    },
    inProgressQuantity: {
      type: Number,
      default: 0,
      min: [0, 'inProgressQuantity cannot be negative.'],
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
    reworkedQuantity: {
      type: Number,
      default: 0,
      min: [0, 'reworkedQuantity cannot be negative.'],
    },
    remainingQuantity: {
      type: Number,
      required: true,
      min: [0, 'remainingQuantity cannot be negative.'],
    },
    materialAllocations: {
      type: [batchMaterialAllocationSchema],
      default: [],
    },
    materialConsumed: {
      type: Boolean,
      default: false,
    },
    materialConsumedAt: { type: Date },
    materialConsumedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    scheduledStartDate: {
      type: Date,
      required: [true, 'scheduledStartDate is required.'],
    },
    scheduledEndDate: {
      type: Date,
      required: [true, 'scheduledEndDate is required.'],
    },
    actualStartDate: { type: Date },
    actualEndDate: { type: Date },
    status: {
      type: String,
      enum: {
        values: PRODUCTION_BATCH_STATUSES,
        message: `Status must be one of: ${PRODUCTION_BATCH_STATUSES.join(', ')}.`,
      },
      default: 'PLANNED',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'Notes cannot exceed 500 characters.'],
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

productionBatchSchema.index({ productionPlan: 1, status: 1 });
productionBatchSchema.index({ cluster: 1, status: 1 });
productionBatchSchema.index({ parentBatch: 1 });

productionBatchSchema.pre('validate', function validateBatchInvariants() {
  if (
    this.scheduledStartDate &&
    this.scheduledEndDate &&
    this.scheduledEndDate.getTime() < this.scheduledStartDate.getTime()
  ) {
    this.invalidate(
      'scheduledEndDate',
      'scheduledEndDate cannot be earlier than scheduledStartDate.'
    );
  }

  if (this.batchType === 'ORIGINAL' && this.parentBatch) {
    this.invalidate('parentBatch', 'ORIGINAL batches cannot have a parentBatch.');
  }

  if ((this.batchType === 'REWORK' || this.batchType === 'REPLACEMENT') && !this.parentBatch) {
    this.invalidate(
      'parentBatch',
      `${this.batchType} batches must reference a parentBatch.`
    );
  }

  if (this.goodQuantity > this.plannedQuantity) {
    this.invalidate(
      'goodQuantity',
      `goodQuantity (${this.goodQuantity}) cannot exceed plannedQuantity (${this.plannedQuantity}).`
    );
  }

  this.remainingQuantity = Math.max(0, this.plannedQuantity - (this.goodQuantity || 0));
});

export const ProductionBatch = mongoose.model('ProductionBatch', productionBatchSchema);
