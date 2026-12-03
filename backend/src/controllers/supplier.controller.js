import {
  createSupplier,
  getSupplierById,
  listSuppliers,
  updateSupplier,
  updateSupplierStatus,
} from '../services/supplier.service.js';

export async function createSupplierHandler(req, res) {
  const supplier = await createSupplier(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Supplier created successfully.',
    data: { supplier },
  });
}

export async function listSuppliersHandler(req, res) {
  const result = await listSuppliers(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getSupplierByIdHandler(req, res) {
  const supplier = await getSupplierById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { supplier } });
}

export async function updateSupplierHandler(req, res) {
  const supplier = await updateSupplier(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Supplier updated successfully.',
    data: { supplier },
  });
}

export async function updateSupplierStatusHandler(req, res) {
  const supplier = await updateSupplierStatus(
    req.params.id,
    req.body?.isActive,
    req.user
  );
  res.status(200).json({
    success: true,
    message: `Supplier ${supplier.isActive ? 'activated' : 'deactivated'} successfully.`,
    data: { supplier },
  });
}
