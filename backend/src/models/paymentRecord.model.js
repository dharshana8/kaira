import mongoose from 'mongoose';

export const PAYMENT_STATUSES = Object.freeze(['PENDING', 'APPROVED', 'PAID', 'CANCELLED']);
export const PAYMENT_TYPES = Object.freeze(['ATTENDANCE_WAGE', 'PIECE_RATE', 'ADVANCE', 'DEDUCTION', 'BONUS']);

const paymentRecordSchema = new mongoose.Schema(
  {
    artisan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Artisan',
      required: [true, 'Artisan reference is required.'],
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    periodStart: { type: Date, required: [true, 'periodStart is required.'] },
    periodEnd: { type: Date, required: [true, 'periodEnd is required.'] },
    paymentType: {
      type: String,
      enum: { values: PAYMENT_TYPES, message: `paymentType must be one of: ${PAYMENT_TYPES.join(', ')}.` },
      required: [true, 'paymentType is required.'],
    },
    // Attendance-based calculation inputs
    presentDays: { type: Number, default: 0, min: 0 },
    halfDays: { type: Number, default: 0, min: 0 },
    totalNetMinutes: { type: Number, default: 0, min: 0 },
    productionAllocations: {
      type: [
        new mongoose.Schema(
          {
            productionProgress: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'ProductionProgress',
              required: true,
            },
            productionBatch: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'ProductionBatch',
              required: true,
            },
            qcInspection: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'QCInspection',
              required: true,
            },
            quantity: { type: Number, required: true, min: 1 },
            rateAmount: { type: Number, required: true, min: 0 },
            amount: { type: Number, required: true, min: 0 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    // Wage calculation
    wageRate: { type: mongoose.Schema.Types.ObjectId, ref: 'WageRate', default: null },
    rateAmount: { type: Number, default: 0, min: 0 },
    rateType: { type: String, default: null },
    grossAmount: { type: Number, required: true, min: 0 },
    deductions: { type: Number, default: 0, min: 0 },
    netAmount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: { values: PAYMENT_STATUSES, message: `status must be one of: ${PAYMENT_STATUSES.join(', ')}.` },
      default: 'PENDING',
    },
    notes: { type: String, trim: true, maxlength: 500 },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'createdBy is required.'],
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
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

paymentRecordSchema.index({ artisan: 1, periodStart: -1 });
paymentRecordSchema.index({ cluster: 1, status: 1, periodStart: -1 });
// The service pre-check provides a friendly error; the unique index closes
// the race between concurrent payment-generation requests.
paymentRecordSchema.index(
  { artisan: 1, cluster: 1, periodStart: 1, periodEnd: 1, paymentType: 1 },
  { unique: true, name: 'unique_artisan_payment_period_type' }
);

export const PaymentRecord = mongoose.model('PaymentRecord', paymentRecordSchema);

const paymentProductionAllocationSchema = new mongoose.Schema(
  {
    productionProgress: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionProgress',
      required: true,
    },
    paymentRecord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PaymentRecord',
      required: true,
    },
    quantity: { type: Number, required: true, min: 1 },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

paymentProductionAllocationSchema.index(
  { productionProgress: 1 },
  { unique: true, name: 'unique_paid_production_progress' }
);
paymentProductionAllocationSchema.index({ paymentRecord: 1 });

export const PaymentProductionAllocation = mongoose.model(
  'PaymentProductionAllocation',
  paymentProductionAllocationSchema
);
