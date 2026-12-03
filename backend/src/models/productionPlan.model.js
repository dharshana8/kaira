import mongoose from 'mongoose';
import { ORDER_PRIORITIES } from './order.model.js';

export const PRODUCTION_PLAN_STATUSES = Object.freeze([
  'DRAFT',
  'APPROVED',
  'MATERIALS_ALLOCATED',
  'IN_PROGRESS',
  'PRODUCTION_COMPLETED',
  'QC_PENDING',
  'QC_APPROVED',
  'CANCELLED',
]);

const productionPlanItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required.'],
    },
    productNameSnapshot: {
      type: String,
      required: true,
      trim: true,
    },
    productCodeSnapshot: {
      type: String,
      required: true,
      trim: true,
    },
    unit: {
      type: String,
      required: true,
      trim: true,
    },
    orderedQuantity: {
      type: Number,
      required: true,
      min: [1, 'orderedQuantity must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'orderedQuantity must be a positive integer.',
      },
    },
    revisedQuantity: {
      type: Number,
      min: [1, 'revisedQuantity must be at least 1.'],
      validate: {
        validator: (v) => v === undefined || v === null || Number.isInteger(v),
        message: 'revisedQuantity must be a positive integer.',
      },
    },
    plannedQuantity: {
      type: Number,
      default: 0,
      min: [0, 'plannedQuantity cannot be negative.'],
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
  },
  { _id: false }
);

const quantityRevisionEntrySchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    previousQuantity: { type: Number, required: true, min: 1 },
    newQuantity: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    approvedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const recipeSnapshotRefSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productCode: { type: String, required: true },
    recipeId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductRecipe', required: true },
    recipeVersion: { type: Number, required: true },
  },
  { _id: false }
);

const productionPlanSchema = new mongoose.Schema(
  {
    planNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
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
    priority: {
      type: String,
      enum: {
        values: ORDER_PRIORITIES,
        message: `Priority must be one of: ${ORDER_PRIORITIES.join(', ')}.`,
      },
      default: 'NORMAL',
    },
    plannedStartDate: {
      type: Date,
      required: [true, 'plannedStartDate is required.'],
    },
    plannedEndDate: {
      type: Date,
      required: [true, 'plannedEndDate is required.'],
    },
    actualStartDate: { type: Date },
    actualEndDate: { type: Date },
    status: {
      type: String,
      enum: {
        values: PRODUCTION_PLAN_STATUSES,
        message: `Status must be one of: ${PRODUCTION_PLAN_STATUSES.join(', ')}.`,
      },
      default: 'DRAFT',
    },
    items: {
      type: [productionPlanItemSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'Production plan must contain at least one product item.',
      },
    },
    quantityRevisionHistory: {
      type: [quantityRevisionEntrySchema],
      default: [],
    },
    recipeSnapshotRef: {
      type: [recipeSnapshotRefSchema],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [1000, 'Notes cannot exceed 1000 characters.'],
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: [500, 'Cancellation reason cannot exceed 500 characters.'],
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

productionPlanSchema.index(
  { order: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: [
          'DRAFT',
          'APPROVED',
          'MATERIALS_ALLOCATED',
          'IN_PROGRESS',
          'PRODUCTION_COMPLETED',
          'QC_PENDING',
          'QC_APPROVED',
        ],
      },
    },
  }
);
productionPlanSchema.index({ cluster: 1, status: 1, createdAt: -1 });

productionPlanSchema.pre('validate', function syncPlanItemRemaining() {
  if (
    this.plannedStartDate &&
    this.plannedEndDate &&
    this.plannedEndDate.getTime() < this.plannedStartDate.getTime()
  ) {
    this.invalidate('plannedEndDate', 'plannedEndDate cannot be earlier than plannedStartDate.');
  }

  if (Array.isArray(this.items)) {
    for (const item of this.items) {
      const targetQty = item.revisedQuantity ?? item.orderedQuantity;
      if (item.goodQuantity > targetQty) {
        this.invalidate(
          'items',
          `goodQuantity (${item.goodQuantity}) cannot exceed target quantity (${targetQty}).`
        );
      }
      item.remainingQuantity = Math.max(0, targetQty - (item.goodQuantity || 0));
    }
  }
});

export const ProductionPlan = mongoose.model('ProductionPlan', productionPlanSchema);
