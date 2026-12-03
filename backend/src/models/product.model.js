import mongoose from 'mongoose';
import { MEASUREMENT_UNITS } from './rawMaterial.model.js';

const dimensionsSchema = new mongoose.Schema(
  {
    length: { type: Number, min: 0 },
    width: { type: Number, min: 0 },
    height: { type: Number, min: 0 },
    unit: { type: String, trim: true, lowercase: true, default: 'cm' },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    productName: {
      type: String,
      required: [true, 'Product name is required.'],
      trim: true,
      minlength: [2, 'Product name must be at least 2 characters long.'],
      maxlength: [150, 'Product name cannot exceed 150 characters.'],
    },
    productCode: {
      type: String,
      required: [true, 'Product code is required.'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [2, 'Product code must be at least 2 characters long.'],
      maxlength: [30, 'Product code cannot exceed 30 characters.'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [2000, 'Description cannot exceed 2000 characters.'],
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductCategory',
      required: [true, 'Product category is required.'],
    },
    subCategory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductCategory',
    },
    materials: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ProductRecipe',
      },
    ],
    specifications: {
      type: mongoose.Schema.Types.Mixed,
    },
    dimensions: dimensionsSchema,
    weight: {
      type: Number,
      min: [0, 'Weight cannot be negative.'],
    },
    unit: {
      type: String,
      lowercase: true,
      trim: true,
      enum: {
        values: MEASUREMENT_UNITS,
        message: `Unit must be one of: ${MEASUREMENT_UNITS.join(', ')}.`,
      },
      default: 'piece',
    },
    basePrice: {
      type: Number,
      required: [true, 'Base price is required.'],
      min: [0, 'Base price cannot be negative.'],
    },
    sellingPrice: {
      type: Number,
      required: [true, 'Selling price is required.'],
      min: [0, 'Selling price cannot be negative.'],
    },
    productImages: {
      type: [String],
      default: [],
      validate: {
        validator: (images) =>
          Array.isArray(images) &&
          images.length <= 10 &&
          images.every(
            (img) =>
              typeof img === 'string' &&
              img.trim().length > 0 &&
              !/^data:/i.test(img.trim())
          ),
        message:
          'productImages must be at most 10 valid URL or storage references (inline base64 data URIs are not allowed).',
      },
    },
    productionTime: {
      type: Number,
      min: [0, 'Production time cannot be negative.'],
    },
    cluster: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cluster',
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

productSchema.index({ category: 1, isActive: 1 });
productSchema.index({ cluster: 1, isActive: 1 });
productSchema.index({ sellingPrice: 1 });

export const Product = mongoose.model('Product', productSchema);
