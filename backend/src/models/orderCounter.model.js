import mongoose from 'mongoose';

const orderCounterSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
    },
    seq: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    versionKey: false,
  }
);

export const OrderCounter = mongoose.model('OrderCounter', orderCounterSchema);

/**
 * Generates a unique, concurrency-safe order number in the format:
 * KAIRA-ORD-YYYY-000001
 *
 * @param {{ session?: import('mongoose').ClientSession }} [options]
 * @returns {Promise<string>}
 */
export async function generateOrderNumber({ session } = {}) {
  const year = new Date().getFullYear();
  const counterKey = `KAIRA-ORD-${year}`;

  const counter = await OrderCounter.findByIdAndUpdate(
    counterKey,
    { $inc: { seq: 1 } },
    {
      returnDocument: 'after',
      upsert: true,
      ...(session ? { session } : {}),
    }
  );

  return `${counterKey}-${String(counter.seq).padStart(6, '0')}`;
}
