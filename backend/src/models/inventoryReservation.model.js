import mongoose from 'mongoose';
import { round4 } from '../utils/transaction.js';

export const RESERVATION_STATUSES = Object.freeze([
  'RESERVED',
  'PARTIALLY_RESERVED',
  'PARTIALLY_CONSUMED',
  'SHORTAGE',
  'RELEASED',
  'CONSUMED',
]);

const inventoryReservationSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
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
    requiredQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    reservedQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    consumedQuantity: {
      type: Number,
      default: 0,
      min: [0, 'consumedQuantity cannot be negative.'],
    },
    remainingReservedQuantity: {
      type: Number,
      min: [0, 'remainingReservedQuantity cannot be negative.'],
    },
    shortageQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      required: true,
      enum: {
        values: RESERVATION_STATUSES,
        message: `Reservation status must be one of: ${RESERVATION_STATUSES.join(', ')}.`,
      },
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

inventoryReservationSchema.index({ order: 1, rawMaterial: 1 });
inventoryReservationSchema.index({ cluster: 1, status: 1 });

inventoryReservationSchema.pre('validate', function syncRemainingReserved() {
  this.reservedQuantity = round4(this.reservedQuantity ?? 0);
  this.consumedQuantity = round4(this.consumedQuantity ?? 0);

  if (this.consumedQuantity > this.reservedQuantity) {
    this.invalidate(
      'consumedQuantity',
      'consumedQuantity cannot exceed reservedQuantity.'
    );
  }

  if (this.status === 'RELEASED') {
    this.remainingReservedQuantity = 0;
  } else {
    this.remainingReservedQuantity = Math.max(
      0,
      round4(this.reservedQuantity - this.consumedQuantity)
    );
  }
});

export const InventoryReservation = mongoose.model(
  'InventoryReservation',
  inventoryReservationSchema
);
