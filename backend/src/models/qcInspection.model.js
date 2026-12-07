import mongoose from 'mongoose';

export const QC_DECISIONS = Object.freeze(['APPROVED', 'REJECTED', 'REWORK_REQUIRED']);

const defectDetailSchema = new mongoose.Schema(
  {
    defectType: { type: String, required: true, trim: true },
    affectedQuantity: { type: Number, required: true, min: 0 },
    severity: { type: String, enum: ['MINOR', 'MAJOR', 'CRITICAL'], default: 'MINOR' },
    description: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

const qcInspectionSchema = new mongoose.Schema(
  {
    inspectionNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    productionBatch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionBatch',
      required: [true, 'ProductionBatch reference is required.'],
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required.'],
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    inspector: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Inspector reference is required.'],
    },
    inspectionDate: {
      type: Date,
      required: [true, 'inspectionDate is required.'],
      default: Date.now,
    },
    inspectedQuantity: {
      type: Number,
      required: true,
      min: [1, 'inspectedQuantity must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'inspectedQuantity must be a positive integer.',
      },
    },
    acceptedQuantity: {
      type: Number,
      required: true,
      min: [0, 'acceptedQuantity cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'acceptedQuantity must be a non-negative integer.',
      },
    },
    rejectedQuantity: {
      type: Number,
      required: true,
      min: [0, 'rejectedQuantity cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'rejectedQuantity must be a non-negative integer.',
      },
    },
    reworkedQuantity: {
      type: Number,
      default: 0,
      min: [0, 'reworkedQuantity cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'reworkedQuantity must be a non-negative integer.',
      },
    },
    decision: {
      type: String,
      enum: {
        values: QC_DECISIONS,
        message: `decision must be one of: ${QC_DECISIONS.join(', ')}.`,
      },
      required: [true, 'decision is required.'],
    },
    defectDetails: {
      type: [defectDetailSchema],
      default: [],
    },
    remarks: {
      type: String,
      trim: true,
      maxlength: [1000, 'Remarks cannot exceed 1000 characters.'],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'createdBy is required.'],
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

qcInspectionSchema.index({ productionBatch: 1, createdAt: -1 });
qcInspectionSchema.index({ product: 1, createdAt: -1 });
qcInspectionSchema.index({ cluster: 1, inspectionDate: -1 });
qcInspectionSchema.index({ inspector: 1, inspectionDate: -1 });

qcInspectionSchema.pre('validate', function validateQuantities() {
  if (this.acceptedQuantity + this.rejectedQuantity > this.inspectedQuantity) {
    this.invalidate(
      'acceptedQuantity',
      'Sum of acceptedQuantity and rejectedQuantity cannot exceed inspectedQuantity.'
    );
  }

  if (this.reworkedQuantity > this.rejectedQuantity) {
    this.invalidate(
      'reworkedQuantity',
      'reworkedQuantity cannot exceed rejectedQuantity.'
    );
  }
});

export const QCInspection = mongoose.model('QCInspection', qcInspectionSchema);
