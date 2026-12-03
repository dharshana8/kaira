import {
  createRawMaterial,
  getRawMaterialById,
  listRawMaterials,
  updateRawMaterial,
} from '../services/rawMaterial.service.js';

export async function createRawMaterialHandler(req, res) {
  const rawMaterial = await createRawMaterial(req.body);
  res.status(201).json({
    success: true,
    message: 'Raw material created successfully.',
    data: { rawMaterial },
  });
}

export async function listRawMaterialsHandler(req, res) {
  const result = await listRawMaterials(req.query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getRawMaterialByIdHandler(req, res) {
  const rawMaterial = await getRawMaterialById(req.params.id);
  res.status(200).json({
    success: true,
    data: { rawMaterial },
  });
}

export async function updateRawMaterialHandler(req, res) {
  const rawMaterial = await updateRawMaterial(req.params.id, req.body);
  res.status(200).json({
    success: true,
    message: 'Raw material updated successfully.',
    data: { rawMaterial },
  });
}
