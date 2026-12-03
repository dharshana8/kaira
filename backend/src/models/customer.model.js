import mongoose from 'mongoose';
import { EMAIL_REGEX } from './user.model.js';
import { PHONE_REGEX } from './cluster.model.js';

export const CUSTOMER_TYPES = Object.freeze([
  'INDIVIDUAL',
  'BUSINESS',
  'WHOLESALE',
  'RETAILER',
]);

export const PINCODE_REGEX = /^[0-9]{4,10}$/;

const customerSchema = new mongoose.Schema(
  {
    customerName: {
      type: String,
      required: [true, 'Customer name is required.'],
      trim: true,
      minlength: [2, 'Customer name must be at least 2 characters long.'],
      maxlength: [150, 'Customer name cannot exceed 150 characters.'],
    },
    customerCode: {
      type: String,
      required: [true, 'Customer code is required.'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [2, 'Customer code must be at least 2 characters long.'],
      maxlength: [30, 'Customer code cannot exceed 30 characters.'],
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
    village: {
      type: String,
      trim: true,
    },
    district: {
      type: String,
      trim: true,
    },
    state: {
      type: String,
      trim: true,
    },
    pincode: {
      type: String,
      trim: true,
      match: [PINCODE_REGEX, 'Please provide a valid pincode (4-10 digits).'],
    },
    customerType: {
      type: String,
      enum: {
        values: CUSTOMER_TYPES,
        message: `Customer type must be one of: ${CUSTOMER_TYPES.join(', ')}.`,
      },
      default: 'INDIVIDUAL',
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

customerSchema.index({ cluster: 1, isActive: 1 });
customerSchema.index({ customerType: 1, district: 1 });
customerSchema.index({ phoneNumber: 1 });

export const Customer = mongoose.model('Customer', customerSchema);
