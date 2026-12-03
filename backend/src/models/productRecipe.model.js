import mongoose from 'mongoose';
import { MEASUREMENT_UNITS } from './rawMaterial.model.js';

const recipeMaterialItemSchema = new mongoose.Schema(
  {
    rawMaterial: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RawMaterial',
      required: [true, 'Raw material reference is required.'],
    },
    quantityRequired: {
      type: Number,
      required: [true, 'Quantity required is mandatory.'],
      validate: {
        validator: (value) => typeof value === 'number' && Number.isFinite(value) && value > 0,
        message: 'quantityRequired must be a positive number greater than 0.',
      },
    },
    unit: {
      type: String,
      required: [true, 'Unit is required.'],
      lowercase: true,
      trim: true,
      enum: {
        values: MEASUREMENT_UNITS,
        message: `Unit must be one of: ${MEASUREMENT_UNITS.join(', ')}.`,
      },
    },
    wastagePercentage: {
      type: Number,
      default: 0,
      min: [0, 'wastagePercentage cannot be negative.'],
      max: [100, 'wastagePercentage cannot exceed 100.'],
    },
  },
  { _id: false }
);

const productRecipeSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required.'],
    },
    version: {
      type: Number,
      required: true,
      min: [1, 'Recipe version must be at least 1.'],
    },
    materials: {
      type: [recipeMaterialItemSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'Recipe must contain at least one raw material.',
      },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'createdBy user reference is required.'],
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

productRecipeSchema.index({ product: 1, version: 1 }, { unique: true });
productRecipeSchema.index({ product: 1, isActive: 1 });

export const ProductRecipe = mongoose.model('ProductRecipe', productRecipeSchema);
