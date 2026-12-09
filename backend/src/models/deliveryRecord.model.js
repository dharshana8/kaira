import mongoose from 'mongoose';

export const DELIVERY_STATUSES = Object.freeze([
  'PENDING',
  'SCHEDULED',
  'DISPATCHED',
  'IN_TRANSIT',
  'DELIVERED',
  'FAILED',
  'CANCELLED',
]);

const deliveryHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: DELIVERY_STATUSES, required: true },
    action: { type: String, required: true, trim: true, maxlength: 80 },
    notes: { type: String, trim: true, maxlength: 1000 },
    reason: { type: String, trim: true, maxlength: 1000 },
    changedAt: { type: Date, default: Date.now },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { _id: true }
);

const deliveryRecordSchema = new mongoose.Schema(
  {
    deliveryNumber: { type: String, required: true, unique: true, uppercase: true, trim: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    cluster: { type: mongoose.Schema.Types.ObjectId, ref: 'Cluster', required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    status: { type: String, enum: DELIVERY_STATUSES, default: 'PENDING', required: true },
    carrier: { type: String, trim: true, maxlength: 200 },
    carrierName: { type: String, trim: true, maxlength: 200 },
    trackingNumber: { type: String, trim: true, maxlength: 200 },
    scheduledDeliveryDate: { type: Date, default: null },
    dispatchedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    receivedBy: { type: String, trim: true, maxlength: 200, default: null },
    deliveryProof: { type: String, trim: true, maxlength: 500, default: null },
    failedAt: { type: Date, default: null },
    failureReason: { type: String, trim: true, maxlength: 1000, default: null },
    shippingAddress: { type: String, trim: true, maxlength: 1000 },
    notes: { type: String, trim: true, maxlength: 1000 },
    history: { type: [deliveryHistorySchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
    toJSON: { transform(_doc, ret) { delete ret.__v; return ret; } },
  }
);

deliveryRecordSchema.index({ order: 1 }, { unique: true });
deliveryRecordSchema.index({ cluster: 1, status: 1, createdAt: -1 });
deliveryRecordSchema.index({ trackingNumber: 1 });

export const DeliveryRecord = mongoose.model('DeliveryRecord', deliveryRecordSchema);
export const Delivery = DeliveryRecord;
