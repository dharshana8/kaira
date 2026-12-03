import { MEASUREMENT_UNITS, RawMaterial } from '../models/rawMaterial.model.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';

export async function createRawMaterial(payload) {
  const { materialName, materialCode, description, category, unit } = payload;

  if (!materialName || typeof materialName !== 'string' || !materialName.trim()) {
    throw new AppError('Material name is required.', 400);
  }
  if (!materialCode || typeof materialCode !== 'string' || !materialCode.trim()) {
    throw new AppError('Material code is required.', 400);
  }
  if (!unit || !MEASUREMENT_UNITS.includes(String(unit).trim().toLowerCase())) {
    throw new AppError(
      `Invalid unit. Allowed units: ${MEASUREMENT_UNITS.join(', ')}.`,
      400
    );
  }

  const normalizedCode = materialCode.trim().toUpperCase();
  const existing = await RawMaterial.findOne({ materialCode: normalizedCode });
  if (existing) {
    throw new AppError(`Raw material with code "${normalizedCode}" already exists.`, 409);
  }

  return RawMaterial.create({
    materialName: materialName.trim(),
    materialCode: normalizedCode,
    description: description ? String(description).trim() : undefined,
    category: category ? String(category).trim() : undefined,
    unit: String(unit).trim().toLowerCase(),
  });
}

export async function listRawMaterials(query) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (query.category && String(query.category).trim()) {
    filter.category = new RegExp(`^${escapeRegex(String(query.category).trim())}$`, 'i');
  }
  if (query.isActive !== undefined) {
    if (query.isActive === 'true' || query.isActive === true) {
      filter.isActive = true;
    } else if (query.isActive === 'false' || query.isActive === false) {
      filter.isActive = false;
    }
  }
  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [{ materialName: regex }, { materialCode: regex }, { category: regex }];
  }

  const [rawMaterials, total] = await Promise.all([
    RawMaterial.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    RawMaterial.countDocuments(filter),
  ]);

  return {
    rawMaterials,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export async function getRawMaterialById(materialId) {
  validateObjectId(materialId, 'raw material ID');

  const material = await RawMaterial.findById(materialId);
  if (!material) {
    throw new AppError('Raw material not found.', 404);
  }
  return material;
}

export async function updateRawMaterial(materialId, payload) {
  validateObjectId(materialId, 'raw material ID');

  const material = await RawMaterial.findById(materialId);
  if (!material) {
    throw new AppError('Raw material not found.', 404);
  }

  if (payload.materialName !== undefined) {
    material.materialName = String(payload.materialName).trim();
  }
  if (payload.description !== undefined) {
    material.description = String(payload.description).trim();
  }
  if (payload.category !== undefined) {
    material.category = String(payload.category).trim();
  }
  if (payload.unit !== undefined) {
    const normalizedUnit = String(payload.unit).trim().toLowerCase();
    if (!MEASUREMENT_UNITS.includes(normalizedUnit)) {
      throw new AppError(
        `Invalid unit. Allowed units: ${MEASUREMENT_UNITS.join(', ')}.`,
        400
      );
    }
    material.unit = normalizedUnit;
  }
  if (payload.isActive !== undefined) {
    if (typeof payload.isActive !== 'boolean') {
      throw new AppError('isActive must be a boolean value.', 400);
    }
    material.isActive = payload.isActive;
  }
  if (payload.materialCode !== undefined) {
    const normalizedCode = String(payload.materialCode).trim().toUpperCase();
    const duplicate = await RawMaterial.findOne({
      materialCode: normalizedCode,
      _id: { $ne: material._id },
    });
    if (duplicate) {
      throw new AppError(`Raw material with code "${normalizedCode}" already exists.`, 409);
    }
    material.materialCode = normalizedCode;
  }

  await material.save();
  return material;
}
