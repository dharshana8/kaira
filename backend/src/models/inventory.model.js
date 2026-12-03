import mongoose from 'mongoose';

function round4(value) {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

const inventorySchema = new mongoose.Schema(
  {
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    rawMaterial: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RawMaterial',
      required: [true, 'Raw material reference is required.'],
    },
    quantityOnHand: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'quantityOnHand cannot be negative.'],
    },
    reservedQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'reservedQuantity cannot be negative.'],
    },
    availableQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'availableQuantity cannot be negative.'],
    },
    reorderLevel: {
      type: Number,
      default: 0,
      min: [0, 'reorderLevel cannot be negative.'],
    },
    maximumStockLevel: {
      type: Number,
      min: [0, 'maximumStockLevel cannot be negative.'],
    },
    storageLocation: {
      type: String,
      trim: true,
      maxlength: [150, 'storageLocation cannot exceed 150 characters.'],
    },
    lastStockUpdatedAt: {
      type: Date,
      default: Date.now,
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

inventorySchema.index({ cluster: 1, rawMaterial: 1 }, { unique: true });
inventorySchema.index({ cluster: 1, availableQuantity: 1 });

inventorySchema.pre('validate', function syncAvailableQuantity() {
  this.quantityOnHand = round4(this.quantityOnHand ?? 0);
  this.reservedQuantity = round4(this.reservedQuantity ?? 0);

  if (this.reservedQuantity > this.quantityOnHand) {
    this.invalidate(
      'reservedQuantity',
      'reservedQuantity cannot exceed quantityOnHand.'
    );
  }

  this.availableQuantity = Math.max(0, round4(this.quantityOnHand - this.reservedQuantity));
});

export const Inventory = mongoose.model('Inventory', inventorySchema);
