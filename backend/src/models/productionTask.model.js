import mongoose from 'mongoose';

export const PRODUCTION_TASK_STATUSES = Object.freeze([
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'BLOCKED',
  'CANCELLED',
]);

const productionTaskSchema = new mongoose.Schema(
  {
    productionBatch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionBatch',
      required: [true, 'ProductionBatch reference is required.'],
    },
    productionPlan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductionPlan',
      required: [true, 'ProductionPlan reference is required.'],
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
      required: [true, 'Cluster reference is required.'],
    },
    taskName: {
      type: String,
      required: [true, 'taskName is required.'],
      trim: true,
      minlength: [2, 'taskName must be at least 2 characters long.'],
      maxlength: [120, 'taskName cannot exceed 120 characters.'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters.'],
    },
    assignedArtisan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Artisan',
      default: null,
    },
    sequenceOrder: {
      type: Number,
      default: 1,
      min: [1, 'sequenceOrder must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'sequenceOrder must be a positive integer.',
      },
    },
    deadline: {
      type: Date,
    },
    status: {
      type: String,
      enum: {
        values: PRODUCTION_TASK_STATUSES,
        message: `Status must be one of: ${PRODUCTION_TASK_STATUSES.join(', ')}.`,
      },
      default: 'PENDING',
    },
    startedAt: { type: Date },
    completedAt: { type: Date },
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

productionTaskSchema.index({ productionBatch: 1, sequenceOrder: 1 });
productionTaskSchema.index({ assignedArtisan: 1, status: 1 });
productionTaskSchema.index({ cluster: 1, status: 1 });

export const ProductionTask = mongoose.model('ProductionTask', productionTaskSchema);
