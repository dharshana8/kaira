import mongoose from 'mongoose';

const purchaseOrderCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0, min: 0 },
  },
  { versionKey: false }
);

export const PurchaseOrderCounter = mongoose.model(
  'PurchaseOrderCounter',
  purchaseOrderCounterSchema
);

/**
 * Generates a unique, concurrency-safe purchase order number:
 * KAIRA-PO-YYYY-000001
 *
 * @param {{ session?: import('mongoose').ClientSession }} [options]
 * @returns {Promise<string>}
 */
export async function generatePurchaseOrderNumber({ session } = {}) {
  const year = new Date().getFullYear();
  const counterKey = `KAIRA-PO-${year}`;

  const counter = await PurchaseOrderCounter.findByIdAndUpdate(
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
