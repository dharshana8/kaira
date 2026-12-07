import mongoose from 'mongoose';

const productionPlanCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0, min: 0 },
  },
  { versionKey: false }
);

export const ProductionPlanCounter = mongoose.model(
  'ProductionPlanCounter',
  productionPlanCounterSchema
);

/**
 * Generates a unique, concurrency-safe production plan number:
 * KAIRA-PLAN-YYYY-000001
 *
 * @param {{ session?: import('mongoose').ClientSession }} [options]
 * @returns {Promise<string>}
 */
export async function generateProductionPlanNumber({ session } = {}) {
  const year = new Date().getFullYear();
  const counterKey = `KAIRA-PLAN-${year}`;

  const counter = await ProductionPlanCounter.findByIdAndUpdate(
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

/**
 * Generates a unique, concurrency-safe production batch number:
 * KAIRA-BATCH-YYYY-000001
 *
 * @param {{ session?: import('mongoose').ClientSession }} [options]
 * @returns {Promise<string>}
 */
export async function generateProductionBatchNumber({ session } = {}) {
  const year = new Date().getFullYear();
  const counterKey = `KAIRA-BATCH-${year}`;

  const counter = await ProductionPlanCounter.findByIdAndUpdate(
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

/**
 * Generates a unique, concurrency-safe QC inspection number:
 * KAIRA-QCI-YYYY-000001
 *
 * @param {{ session?: import('mongoose').ClientSession }} [options]
 * @returns {Promise<string>}
 */
export async function generateQCInspectionNumber({ session } = {}) {
  const year = new Date().getFullYear();
  const counterKey = `KAIRA-QCI-${year}`;

  const counter = await ProductionPlanCounter.findByIdAndUpdate(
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
