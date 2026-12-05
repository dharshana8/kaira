import mongoose from 'mongoose';
import { Artisan, EMPLOYMENT_STATUSES } from '../models/artisan.model.js';
import { Cluster } from '../models/cluster.model.js';
import { EMAIL_REGEX, User } from '../models/user.model.js';
import { AppError } from '../utils/appError.js';
import {
  parsePagination,
  validateObjectId,
  validatePasswordStrength,
} from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

const ADMIN_ONLY_ARTISAN_FIELDS = [
  'cluster',
  'artisanCode',
  'employmentStatus',
  'joiningDate',
  'user',
  'role',
  'isActive',
];

/**
 * Validates that the target cluster exists, is active, and is accessible by the requester.
 */
async function validateTargetCluster(clusterId, requester) {
  validateObjectId(clusterId, 'cluster ID');

  const clusterDoc = await Cluster.findById(clusterId);
  if (!clusterDoc) {
    throw new AppError('Assigned cluster not found.', 404);
  }
  if (!clusterDoc.isActive) {
    throw new AppError('Cannot assign artisan to an inactive cluster.', 400);
  }

  assertClusterAccess(clusterDoc, requester);
  return clusterDoc;
}

/**
 * Checks whether the current MongoDB error indicates transactions are unsupported
 * (e.g., standalone mongod without a replica set).
 */
function isTransactionUnsupportedError(error) {
  const message = error?.message || '';
  return (
    error?.code === 20 ||
    error?.codeName === 'IllegalOperation' ||
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(message) ||
    /does not support retryable writes/i.test(message)
  );
}

/**
 * Atomically creates a User (role: ARTISAN) and linked Artisan document,
 * using a MongoDB transaction when supported or compensating rollback on standalone instances.
 */
async function createUserAndArtisanAtomically(userData, artisanData) {
  const session = await mongoose.startSession();
  try {
    let createdArtisan;
    await session.withTransaction(async () => {
      const [user] = await User.create([userData], { session });
      const [artisan] = await Artisan.create(
        [{ ...artisanData, user: user._id }],
        { session }
      );
      createdArtisan = artisan;
    });
    return createdArtisan;
  } catch (error) {
    if (!isTransactionUnsupportedError(error)) {
      throw error;
    }

    // Standalone MongoDB fallback with compensating rollback to prevent orphan Users
    const user = await User.create(userData);
    try {
      const artisan = await Artisan.create({ ...artisanData, user: user._id });
      return artisan;
    } catch (artisanError) {
      await User.findByIdAndDelete(user._id).catch(() => {});
      throw artisanError;
    }
  } finally {
    await session.endSession();
  }
}

/**
 * Ensures the requester is authorized to view or modify the given artisan.
 */
async function assertArtisanAccess(artisan, requester) {
  if (requester.role === 'SUPER_ADMIN') {
    return;
  }

  if (requester.role === 'ARTISAN') {
    const artisanUserId = artisan.user?._id
      ? artisan.user._id.toString()
      : artisan.user?.toString();
    if (artisanUserId === requester._id.toString()) {
      return;
    }
    throw new AppError('Access denied. You can only access your own artisan profile.', 403);
  }

  if (requester.role === 'CLUSTER_MANAGER') {
    const clusterId = artisan.cluster?._id ? artisan.cluster._id : artisan.cluster;
    const clusterDoc = await Cluster.findById(clusterId);
    if (clusterDoc && clusterDoc.manager.toString() === requester._id.toString()) {
      return;
    }
    throw new AppError(
      'Access denied. You can only manage artisans in your assigned cluster.',
      403
    );
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

/**
 * Registers a new artisan along with their User account (SUPER_ADMIN or CLUSTER_MANAGER).
 */
export async function createArtisan(payload, requester) {
  const {
    name,
    email,
    password,
    role,
    artisanCode,
    cluster,
    phoneNumber,
    address,
    skills,
    experienceYears,
    joiningDate,
    employmentStatus,
  } = payload;

  if (role !== undefined && role !== 'ARTISAN') {
    throw new AppError('Artisan accounts must have the ARTISAN role.', 403);
  }

  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new AppError('Name is required.', 400);
  }
  if (!email || typeof email !== 'string' || !email.trim()) {
    throw new AppError('Email is required.', 400);
  }
  if (!password || typeof password !== 'string') {
    throw new AppError('Password is required.', 400);
  }
  if (!artisanCode || typeof artisanCode !== 'string' || !artisanCode.trim()) {
    throw new AppError('Artisan code is required.', 400);
  }
  if (!phoneNumber || typeof phoneNumber !== 'string' || !phoneNumber.trim()) {
    throw new AppError('Phone number is required.', 400);
  }
  if (!address || typeof address !== 'string' || !address.trim()) {
    throw new AppError('Address is required.', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw new AppError('Please provide a valid email address.', 400);
  }

  validatePasswordStrength(password);
  const targetCluster = await validateTargetCluster(cluster, requester);

  const normalizedCode = artisanCode.trim().toUpperCase();

  const [existingUser, existingArtisan] = await Promise.all([
    User.findOne({ email: normalizedEmail }),
    Artisan.findOne({ artisanCode: normalizedCode }),
  ]);

  if (existingUser) {
    throw new AppError('An account with this email already exists.', 409);
  }
  if (existingArtisan) {
    throw new AppError(`Artisan with code "${normalizedCode}" already exists.`, 409);
  }

  const artisan = await createUserAndArtisanAtomically(
    {
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: 'ARTISAN',
      isActive: true,
    },
    {
      artisanCode: normalizedCode,
      cluster: targetCluster._id,
      phoneNumber: phoneNumber.trim(),
      address: address.trim(),
      skills,
      experienceYears,
      joiningDate,
      employmentStatus,
    }
  );

  return Artisan.findById(artisan._id)
    .populate('user', 'name email role isActive createdAt updatedAt')
    .populate('cluster', 'clusterName clusterCode village district state');
}

/**
 * Lists artisans with pagination, filtering, and cluster scoping.
 */
export async function listArtisans(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managedClusters = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managedClusters.map((c) => c._id.toString());

    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError(
          'Access denied. You cannot list artisans from another cluster.',
          403
        );
      }
      filter.cluster = query.cluster;
    } else {
      filter.cluster = { $in: managedClusters.map((c) => c._id) };
    }
  } else if (requester.role === 'SUPER_ADMIN') {
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      filter.cluster = query.cluster;
    }
  } else {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.employmentStatus) {
    filter.employmentStatus = String(query.employmentStatus).trim().toUpperCase();
  }
  if (query.skill && String(query.skill).trim()) {
    filter.skills = new RegExp(String(query.skill).trim(), 'i');
  }
  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(String(query.search).trim(), 'i');
    filter.$or = [{ artisanCode: regex }, { phoneNumber: regex }, { skills: regex }];
  }

  const [artisans, total] = await Promise.all([
    Artisan.find(filter)
      .populate('user', 'name email role isActive')
      .populate('cluster', 'clusterName clusterCode village district state')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Artisan.countDocuments(filter),
  ]);

  return {
    artisans,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

/**
 * Retrieves an artisan by ID with resource-level authorization.
 */
export async function getArtisanById(artisanId, requester) {
  validateObjectId(artisanId, 'artisan ID');

  const artisan = await Artisan.findById(artisanId)
    .populate('user', 'name email role isActive createdAt updatedAt')
    .populate('cluster', 'clusterName clusterCode village district state');

  if (!artisan) {
    throw new AppError('Artisan not found.', 404);
  }

  await assertArtisanAccess(artisan, requester);
  return artisan;
}

/**
 * Updates artisan details with field-level and resource-level authorization.
 */
export async function updateArtisan(artisanId, payload, requester) {
  validateObjectId(artisanId, 'artisan ID');

  const artisan = await Artisan.findById(artisanId);
  if (!artisan) {
    throw new AppError('Artisan not found.', 404);
  }

  await assertArtisanAccess(artisan, requester);

  if (requester.role === 'ARTISAN') {
    for (const restrictedField of ADMIN_ONLY_ARTISAN_FIELDS) {
      if (payload[restrictedField] !== undefined) {
        throw new AppError(
          `Artisans are not authorized to modify "${restrictedField}".`,
          403
        );
      }
    }
  }

  if (payload.cluster !== undefined && payload.cluster.toString() !== artisan.cluster.toString()) {
    const newCluster = await validateTargetCluster(payload.cluster, requester);
    artisan.cluster = newCluster._id;
  }

  if (payload.artisanCode !== undefined) {
    const normalizedCode = String(payload.artisanCode).trim().toUpperCase();
    const duplicate = await Artisan.findOne({
      artisanCode: normalizedCode,
      _id: { $ne: artisan._id },
    });
    if (duplicate) {
      throw new AppError(`Artisan with code "${normalizedCode}" already exists.`, 409);
    }
    artisan.artisanCode = normalizedCode;
  }

  const editableFields = ['phoneNumber', 'address', 'skills', 'experienceYears'];
  if (requester.role !== 'ARTISAN') {
    editableFields.push('joiningDate');
  }

  for (const field of editableFields) {
    if (payload[field] !== undefined) {
      artisan[field] = payload[field];
    }
  }

  await artisan.save();

  if (payload.name !== undefined && typeof payload.name === 'string' && payload.name.trim()) {
    await User.findByIdAndUpdate(
      artisan.user,
      { name: payload.name.trim() },
      { runValidators: true }
    );
  }

  return Artisan.findById(artisan._id)
    .populate('user', 'name email role isActive createdAt updatedAt')
    .populate('cluster', 'clusterName clusterCode village district state');
}

/**
 * Updates an artisan's employment status and syncs User.isActive accordingly.
 */
export async function updateArtisanStatus(artisanId, employmentStatus, requester) {
  validateObjectId(artisanId, 'artisan ID');

  if (!employmentStatus || !EMPLOYMENT_STATUSES.includes(employmentStatus)) {
    throw new AppError(
      `Invalid employmentStatus. Allowed values: ${EMPLOYMENT_STATUSES.join(', ')}.`,
      400
    );
  }

  const artisan = await Artisan.findById(artisanId);
  if (!artisan) {
    throw new AppError('Artisan not found.', 404);
  }

  await assertArtisanAccess(artisan, requester);

  artisan.employmentStatus = employmentStatus;
  await artisan.save();

  const shouldBeActive = employmentStatus === 'ACTIVE' || employmentStatus === 'ON_LEAVE';
  await User.findByIdAndUpdate(artisan.user, { isActive: shouldBeActive });

  return Artisan.findById(artisan._id)
    .populate('user', 'name email role isActive createdAt updatedAt')
    .populate('cluster', 'clusterName clusterCode village district state');
}

/**
 * Returns the authenticated user's linked Artisan profile (if any) and active clusters for onboarding.
 */
export async function getMyArtisanProfile(requester) {
  const [artisan, clusters] = await Promise.all([
    Artisan.findOne({ user: requester._id })
      .populate('user', 'name email role isActive createdAt updatedAt')
      .populate('cluster', 'clusterName clusterCode village district state'),
    Cluster.find({ isActive: true })
      .select('clusterName clusterCode village district state')
      .sort({ clusterName: 1 }),
  ]);

  return { artisan, clusters };
}

/**
 * Allows an authenticated ARTISAN without an Artisan profile (e.g. Google Sign-Up) to complete onboarding.
 */
export async function completeMyArtisanProfile(payload, requester) {
  if (requester.role !== 'ARTISAN') {
    throw new AppError('Only ARTISAN accounts can complete artisan onboarding.', 403);
  }

  const existing = await Artisan.findOne({ user: requester._id });
  if (existing) {
    throw new AppError('Artisan profile already exists for this account.', 409);
  }

  const { cluster, phoneNumber, address, skills, experienceYears, artisanCode } = payload || {};

  if (!cluster) {
    throw new AppError('Cluster is required.', 400);
  }
  validateObjectId(cluster, 'cluster ID');
  const clusterDoc = await Cluster.findById(cluster);
  if (!clusterDoc) {
    throw new AppError('Selected cluster not found.', 404);
  }
  if (!clusterDoc.isActive) {
    throw new AppError('Cannot join an inactive cluster.', 400);
  }

  if (!phoneNumber || typeof phoneNumber !== 'string' || !phoneNumber.trim()) {
    throw new AppError('Phone number is required.', 400);
  }
  if (!address || typeof address !== 'string' || !address.trim()) {
    throw new AppError('Address is required.', 400);
  }

  let normalizedCode = artisanCode ? String(artisanCode).trim().toUpperCase() : '';
  if (!normalizedCode) {
    normalizedCode = `ART-${requester._id.toString().slice(-6).toUpperCase()}`;
  }

  const dupCode = await Artisan.findOne({ artisanCode: normalizedCode });
  if (dupCode) {
    normalizedCode = `ART-${Date.now().toString(36).toUpperCase()}`;
  }

  const created = await Artisan.create({
    user: requester._id,
    artisanCode: normalizedCode,
    cluster: clusterDoc._id,
    phoneNumber: phoneNumber.trim(),
    address: address.trim(),
    skills: Array.isArray(skills) ? skills : [],
    experienceYears: Number(experienceYears || 0),
    employmentStatus: 'INACTIVE',
  });

  return Artisan.findById(created._id)
    .populate('user', 'name email role isActive createdAt updatedAt')
    .populate('cluster', 'clusterName clusterCode village district state');
}
