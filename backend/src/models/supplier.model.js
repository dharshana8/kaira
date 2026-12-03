import mongoose from 'mongoose';
import { PHONE_REGEX } from './cluster.model.js';
import { PINCODE_REGEX } from './customer.model.js';
import { EMAIL_REGEX } from './user.model.js';

const supplierSchema = new mongoose.Schema(
  {
    supplierName: {
      type: String,
      required: [true, 'Supplier name is required.'],
      trim: true,
      minlength: [2, 'Supplier name must be at least 2 characters long.'],
      maxlength: [150, 'Supplier name cannot exceed 150 characters.'],
    },
    supplierCode: {
      type: String,
      required: [true, 'Supplier code is required.'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [2, 'Supplier code must be at least 2 characters long.'],
      maxlength: [30, 'Supplier code cannot exceed 30 characters.'],
    },
    contactPerson: {
      type: String,
      trim: true,
      maxlength: [120, 'Contact person cannot exceed 120 characters.'],
    },
    email: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      match: [EMAIL_REGEX, 'Please provide a valid email address.'],
    },
    phoneNumber: {
      type: String,
      required: [true, 'Phone number is required.'],
      trim: true,
      match: [PHONE_REGEX, 'Please provide a valid phone number.'],
    },
    alternatePhoneNumber: {
      type: String,
      trim: true,
      match: [PHONE_REGEX, 'Please provide a valid alternate phone number.'],
    },
    address: {
      type: String,
      trim: true,
      maxlength: [500, 'Address cannot exceed 500 characters.'],
    },
    village: { type: String, trim: true },
    district: { type: String, trim: true },
    state: { type: String, trim: true },
    pincode: {
      type: String,
      trim: true,
      match: [PINCODE_REGEX, 'Please provide a valid pincode (4-10 digits).'],
    },
    suppliedMaterials: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'RawMaterial',
      },
    ],
    paymentTerms: {
      type: String,
      trim: true,
      maxlength: [200, 'Payment terms cannot exceed 200 characters.'],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [1000, 'Notes cannot exceed 1000 characters.'],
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

supplierSchema.index({ cluster: 1, isActive: 1 });
supplierSchema.index({ suppliedMaterials: 1 });

export const Supplier = mongoose.model('Supplier', supplierSchema);
