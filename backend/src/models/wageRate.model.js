import mongoose from 'mongoose';

export const WAGE_RATE_TYPES = Object.freeze(['DAILY', 'HOURLY', 'PIECE_RATE']);

const wageRateSchema = new mongoose.Schema(
  {
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    artisan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Artisan',
      default: null, // null = cluster-wide default
    },
    rateType: {
      type: String,
      enum: { values: WAGE_RATE_TYPES, message: `rateType must be one of: ${WAGE_RATE_TYPES.join(', ')}.` },
      required: [true, 'rateType is required.'],
    },
    rateAmount: {
      type: Number,
      required: [true, 'rateAmount is required.'],
      min: [0, 'rateAmount cannot be negative.'],
    },
    currency: { type: String, default: 'INR', trim: true },
    effectiveFrom: { type: Date, required: [true, 'effectiveFrom is required.'] },
    effectiveTo: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    notes: { type: String, trim: true, maxlength: 300 },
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

wageRateSchema.index({ cluster: 1, artisan: 1, isActive: 1 });
wageRateSchema.index({ cluster: 1, rateType: 1, effectiveFrom: -1 });

export const WageRate = mongoose.model('WageRate', wageRateSchema);
