import mongoose from 'mongoose';

const productCategorySchema = new mongoose.Schema(
  {
    categoryName: {
      type: String,
      required: [true, 'Category name is required.'],
      trim: true,
      minlength: [2, 'Category name must be at least 2 characters long.'],
      maxlength: [100, 'Category name cannot exceed 100 characters.'],
    },
    categoryCode: {
      type: String,
      required: [true, 'Category code is required.'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [2, 'Category code must be at least 2 characters long.'],
      maxlength: [30, 'Category code cannot exceed 30 characters.'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters.'],
    },
    parentCategory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductCategory',
      default: null,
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

productCategorySchema.index({ parentCategory: 1, isActive: 1 });

export const ProductCategory = mongoose.model('ProductCategory', productCategorySchema);
