import mongoose from 'mongoose';

const deliveryCounterSchema = new mongoose.Schema(
  { _id: { type: String, required: true }, seq: { type: Number, default: 0, min: 0 } },
  { versionKey: false }
);

export const DeliveryCounter = mongoose.model('DeliveryCounter', deliveryCounterSchema);

export async function generateDeliveryNumber() {
  const year = new Date().getFullYear();
  const key = `KAIRA-DLV-${year}`;
  const counter = await DeliveryCounter.findByIdAndUpdate(
    key,
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );
  return `${key}-${String(counter.seq).padStart(6, '0')}`;
}
