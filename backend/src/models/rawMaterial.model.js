import mongoose from 'mongoose';

export const MEASUREMENT_UNITS = Object.freeze([
  'piece',
  'unit',
  'kg',
  'g',
  'mg',
  'l',
  'ml',
  'm',
  'cm',
  'mm',
  'sqft',
  'sqm',
  'roll',
  'pack',
  'set',
]);

const rawMaterialSchema = new mongoose.Schema(
  {
    materialName: {
      type: String,
      required: [true, 'Material name is required.'],
      trim: true,
      minlength: [2, 'Material name must be at least 2 characters long.'],
      maxlength: [120, 'Material name cannot exceed 120 characters.'],
    },
    materialCode: {
      type: String,
      required: [true, 'Material code is required.'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [2, 'Material code must be at least 2 characters long.'],
      maxlength: [30, 'Material code cannot exceed 30 characters.'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters.'],
    },
    category: {
      type: String,
      trim: true,
      maxlength: [80, 'Category cannot exceed 80 characters.'],
    },
    unit: {
      type: String,
      required: [true, 'Measurement unit is required.'],
      lowercase: true,
      trim: true,
      enum: {
        values: MEASUREMENT_UNITS,
        message: `Unit must be one of: ${MEASUREMENT_UNITS.join(', ')}.`,
      },
    },
    isActive: {
      type: Boolean,
      default: true,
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

rawMaterialSchema.index({ category: 1, isActive: 1 });

export const RawMaterial = mongoose.model('RawMaterial', rawMaterialSchema);
