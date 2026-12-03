import { Cluster } from '../models/cluster.model.js';
import { RawMaterial } from '../models/rawMaterial.model.js';
import { Supplier } from '../models/supplier.model.js';
import { EMAIL_REGEX } from '../models/user.model.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

async function validateSuppliedMaterials(materialIds) {
  if (materialIds === undefined) {
    return undefined;
  }
  if (!Array.isArray(materialIds)) {
    throw new AppError('suppliedMaterials must be an array of raw material IDs.', 400);
  }
  const uniqueIds = [...new Set(materialIds.map((id) => String(id)))];
  for (const id of uniqueIds) {
    validateObjectId(id, 'rawMaterial ID');
    const rm = await RawMaterial.findById(id);
    if (!rm) {
      throw new AppError(`Referenced raw material "${id}" not found.`, 404);
    }
  }
  return uniqueIds;
}

async function resolveSupplierCluster(requestedClusterId, requester) {
  if (requester.role === 'SUPER_ADMIN') {
    if (!requestedClusterId) return undefined;
    validateObjectId(requestedClusterId, 'cluster ID');
    const cluster = await Cluster.findById(requestedClusterId);
    if (!cluster) throw new AppError('Cluster not found.', 404);
    return cluster._id;
  }

  if (requester.role === 'CLUSTER_MANAGER') {
    if (requestedClusterId) {
      validateObjectId(requestedClusterId, 'cluster ID');
      const cluster = await Cluster.findById(requestedClusterId);
      if (!cluster) throw new AppError('Cluster not found.', 404);
      assertClusterAccess(cluster, requester);
      return cluster._id;
    }
    const managed = await Cluster.find({ manager: requester._id, isActive: true }).select('_id');
    if (managed.length === 0) {
      throw new AppError('No active cluster is assigned to this manager.', 403);
    }
    if (managed.length > 1) {
      throw new AppError('Multiple clusters assigned. Specify cluster ID.', 400);
    }
    return managed[0]._id;
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

async function assertSupplierAccess(supplier, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') return;
  if (requester.role === 'FINANCE_MANAGER' && !write) return;
  if (requester.role === 'CLUSTER_MANAGER') {
    if (!supplier.cluster) {
      if (!write) return; // Global suppliers can be viewed by cluster managers
      throw new AppError('Only SUPER_ADMIN can modify global suppliers.', 403);
    }
    const clusterId = supplier.cluster?._id ? supplier.cluster._id : supplier.cluster;
    const cluster = await Cluster.findById(clusterId);
    if (cluster && cluster.manager.toString() === requester._id.toString()) {
      return;
    }
    throw new AppError('Access denied. You cannot access another cluster supplier.', 403);
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

function populateSupplierQuery(query) {
  return query
    .populate('suppliedMaterials', 'materialName materialCode unit')
    .populate('cluster', 'clusterName clusterCode')
    .populate('createdBy', 'name email role');
}

export async function createSupplier(payload, requester) {
  const {
    supplierName,
    supplierCode,
    contactPerson,
    email,
    phoneNumber,
    alternatePhoneNumber,
    address,
    village,
    district,
    state,
    pincode,
    suppliedMaterials,
    paymentTerms,
    notes,
    cluster,
  } = payload;

  if (!supplierName || typeof supplierName !== 'string' || !supplierName.trim()) {
    throw new AppError('Supplier name is required.', 400);
  }
  if (!supplierCode || typeof supplierCode !== 'string' || !supplierCode.trim()) {
    throw new AppError('Supplier code is required.', 400);
  }
  if (!phoneNumber || typeof phoneNumber !== 'string' || !phoneNumber.trim()) {
    throw new AppError('Phone number is required.', 400);
  }

  const normalizedCode = supplierCode.trim().toUpperCase();
  const existingCode = await Supplier.findOne({ supplierCode: normalizedCode });
  if (existingCode) {
    throw new AppError(`Supplier with code "${normalizedCode}" already exists.`, 409);
  }

  let normalizedEmail;
  if (email !== undefined && email !== null && String(email).trim() !== '') {
    normalizedEmail = String(email).trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      throw new AppError('Please provide a valid email address.', 400);
    }
    const existingEmail = await Supplier.findOne({ email: normalizedEmail });
    if (existingEmail) {
      throw new AppError('A supplier with this email already exists.', 409);
    }
  }

  const validatedMaterials = await validateSuppliedMaterials(suppliedMaterials);
  const resolvedCluster = await resolveSupplierCluster(cluster, requester);

  const supplier = await Supplier.create({
    supplierName: supplierName.trim(),
    supplierCode: normalizedCode,
    contactPerson: contactPerson ? String(contactPerson).trim() : undefined,
    email: normalizedEmail,
    phoneNumber: phoneNumber.trim(),
    alternatePhoneNumber: alternatePhoneNumber ? String(alternatePhoneNumber).trim() : undefined,
    address: address ? String(address).trim() : undefined,
    village: village ? String(village).trim() : undefined,
    district: district ? String(district).trim() : undefined,
    state: state ? String(state).trim() : undefined,
    pincode: pincode ? String(pincode).trim() : undefined,
    suppliedMaterials: validatedMaterials || [],
    paymentTerms: paymentTerms ? String(paymentTerms).trim() : undefined,
    notes: notes ? String(notes).trim() : undefined,
    cluster: resolvedCluster,
    createdBy: requester._id,
  });

  return populateSupplierQuery(Supplier.findById(supplier._id));
}

export async function listSuppliers(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managed = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managed.map((c) => c._id);
    filter.$or = [{ cluster: { $in: managedIds } }, { cluster: { $exists: false } }, { cluster: null }];
  }

  if (query.isActive !== undefined) {
    if (query.isActive === 'true' || query.isActive === true) filter.isActive = true;
    else if (query.isActive === 'false' || query.isActive === false) filter.isActive = false;
  }
  if (query.rawMaterial) {
    validateObjectId(query.rawMaterial, 'rawMaterial ID');
    filter.suppliedMaterials = query.rawMaterial;
  }
  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    const searchOr = [
      { supplierName: regex },
      { supplierCode: regex },
      { contactPerson: regex },
      { phoneNumber: regex },
    ];
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
      delete filter.$or;
    } else {
      filter.$or = searchOr;
    }
  }

  const [suppliers, total] = await Promise.all([
    populateSupplierQuery(
      Supplier.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
    ),
    Supplier.countDocuments(filter),
  ]);

  return {
    suppliers,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

export async function getSupplierById(supplierId, requester) {
  validateObjectId(supplierId, 'supplier ID');
  const supplier = await populateSupplierQuery(Supplier.findById(supplierId));
  if (!supplier) {
    throw new AppError('Supplier not found.', 404);
  }
  await assertSupplierAccess(supplier, requester);
  return supplier;
}

export async function updateSupplier(supplierId, payload, requester) {
  validateObjectId(supplierId, 'supplier ID');
  const supplier = await Supplier.findById(supplierId);
  if (!supplier) {
    throw new AppError('Supplier not found.', 404);
  }
  await assertSupplierAccess(supplier, requester, { write: true });

  const allowedFields = [
    'supplierName',
    'contactPerson',
    'phoneNumber',
    'alternatePhoneNumber',
    'address',
    'village',
    'district',
    'state',
    'pincode',
    'paymentTerms',
    'notes',
  ];
  for (const field of allowedFields) {
    if (payload[field] !== undefined) {
      supplier[field] = payload[field];
    }
  }

  if (payload.suppliedMaterials !== undefined) {
    supplier.suppliedMaterials = await validateSuppliedMaterials(payload.suppliedMaterials);
  }

  if (payload.email !== undefined) {
    if (payload.email === null || String(payload.email).trim() === '') {
      supplier.email = undefined;
    } else {
      const normalizedEmail = String(payload.email).trim().toLowerCase();
      if (!EMAIL_REGEX.test(normalizedEmail)) {
        throw new AppError('Please provide a valid email address.', 400);
      }
      const dup = await Supplier.findOne({ email: normalizedEmail, _id: { $ne: supplier._id } });
      if (dup) throw new AppError('A supplier with this email already exists.', 409);
      supplier.email = normalizedEmail;
    }
  }

  await supplier.save();
  return populateSupplierQuery(Supplier.findById(supplier._id));
}

export async function updateSupplierStatus(supplierId, isActive, requester) {
  validateObjectId(supplierId, 'supplier ID');
  if (typeof isActive !== 'boolean') {
    throw new AppError('isActive must be a boolean value.', 400);
  }
  const supplier = await Supplier.findById(supplierId);
  if (!supplier) {
    throw new AppError('Supplier not found.', 404);
  }
  await assertSupplierAccess(supplier, requester, { write: true });
  supplier.isActive = isActive;
  await supplier.save();
  return populateSupplierQuery(Supplier.findById(supplier._id));
}
