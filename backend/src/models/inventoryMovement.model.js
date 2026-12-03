import mongoose from 'mongoose';

export const MOVEMENT_TYPES = Object.freeze([
  'OPENING',
  'PURCHASE_RECEIPT',
  'ISSUE',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'RESERVATION',
  'RELEASE',
]);

const inventoryMovementSchema = new mongoose.Schema(
  {
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: true,
    },
    rawMaterial: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RawMaterial',
      required: true,
    },
    movementType: {
      type: String,
      required: true,
      enum: {
        values: MOVEMENT_TYPES,
        message: `movementType must be one of: ${MOVEMENT_TYPES.join(', ')}.`,
      },
    },
    quantity: {
      type: Number,
      required: true,
      min: [0.0001, 'Movement quantity must be greater than 0.'],
    },
    referenceType: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
    },
    previousQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    newQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: [500, 'Reason cannot exceed 500 characters.'],
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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

inventoryMovementSchema.index({ cluster: 1, rawMaterial: 1, createdAt: -1 });
inventoryMovementSchema.index({ referenceType: 1, referenceId: 1 });

export const InventoryMovement = mongoose.model(
  'InventoryMovement',
  inventoryMovementSchema
);
