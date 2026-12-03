import mongoose from 'mongoose';

export const ORDER_TYPES = Object.freeze(['RETAIL', 'WHOLESALE', 'CUSTOM', 'BULK']);

export const ORDER_STATUSES = Object.freeze([
  'DRAFT',
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'COMPLETED',
  'CANCELLED',
]);

export const ORDER_PRIORITIES = Object.freeze(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

/**
 * Centralized state machine for valid order status transitions.
 */
export const ORDER_STATUS_TRANSITIONS = Object.freeze({
  DRAFT: ['PENDING', 'CANCELLED'],
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
});

const orderItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required.'],
    },
    productName: {
      type: String,
      required: true,
      trim: true,
    },
    productCode: {
      type: String,
      required: true,
      trim: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: [1, 'Quantity must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'Quantity must be a positive integer.',
      },
    },
    unit: {
      type: String,
      required: true,
      trim: true,
    },
    unitPrice: {
      type: Number,
      required: true,
      min: [0, 'Unit price cannot be negative.'],
    },
    discount: {
      type: Number,
      default: 0,
      min: [0, 'Discount cannot be negative.'],
    },
    taxPercentage: {
      type: Number,
      default: 0,
      min: [0, 'Tax percentage cannot be negative.'],
      max: [100, 'Tax percentage cannot exceed 100.'],
    },
    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
    taxAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    total: {
      type: Number,
      required: true,
      min: 0,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [300, 'Item notes cannot exceed 300 characters.'],
    },
  },
  { _id: false }
);

const recipeSnapshotItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productCode: { type: String, required: true },
    recipeId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductRecipe', required: true },
    recipeVersion: { type: Number, required: true },
  },
  { _id: false }
);

const materialRequirementSnapshotSchema = new mongoose.Schema(
  {
    rawMaterialId: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    materialName: { type: String, required: true },
    materialCode: { type: String, required: true },
    unit: { type: String, required: true },
    baseQuantity: { type: Number, required: true },
    wastagePercentage: { type: Number, required: true },
    wastageQuantity: { type: Number, required: true },
    totalRequiredQuantity: { type: Number, required: true },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: [true, 'Customer reference is required.'],
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    orderDate: {
      type: Date,
      default: Date.now,
    },
    expectedDeliveryDate: {
      type: Date,
    },
    orderType: {
      type: String,
      enum: {
        values: ORDER_TYPES,
        message: `Order type must be one of: ${ORDER_TYPES.join(', ')}.`,
      },
      default: 'RETAIL',
    },
    status: {
      type: String,
      enum: {
        values: ORDER_STATUSES,
        message: `Order status must be one of: ${ORDER_STATUSES.join(', ')}.`,
      },
      default: 'DRAFT',
    },
    priority: {
      type: String,
      enum: {
        values: ORDER_PRIORITIES,
        message: `Priority must be one of: ${ORDER_PRIORITIES.join(', ')}.`,
      },
      default: 'NORMAL',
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
    orderItems: {
      type: [orderItemSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'Order must contain at least one order item.',
      },
    },
    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
    totalDiscount: {
      type: Number,
      required: true,
      min: 0,
    },
    totalTax: {
      type: Number,
      required: true,
      min: 0,
    },
    grandTotal: {
      type: Number,
      required: true,
      min: 0,
    },
    materialPlanSnapshot: {
      generatedAt: { type: Date },
      recipeSnapshots: { type: [recipeSnapshotItemSchema], default: undefined },
      requirements: { type: [materialRequirementSnapshotSchema], default: undefined },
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

orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ cluster: 1, status: 1, createdAt: -1 });
orderSchema.index({ orderDate: -1 });

export const Order = mongoose.model('Order', orderSchema);
