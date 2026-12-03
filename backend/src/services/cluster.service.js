import { Artisan } from '../models/artisan.model.js';
import { Cluster } from '../models/cluster.model.js';
import { User } from '../models/user.model.js';
import { AppError } from '../utils/appError.js';
import { parsePagination, validateObjectId } from '../utils/validation.js';

/**
 * Validates that the given managerId belongs to an active CLUSTER_MANAGER.
 *
 * @param {string} managerId
 */
async function validateClusterManager(managerId) {
  validateObjectId(managerId, 'manager ID');

  const managerUser = await User.findById(managerId);
  if (!managerUser) {
    throw new AppError('Assigned cluster manager user not found.', 404);
  }
  if (!managerUser.isActive) {
    throw new AppError('Assigned cluster manager account is inactive.', 400);
  }
  if (managerUser.role !== 'CLUSTER_MANAGER') {
    throw new AppError('Assigned manager must have the CLUSTER_MANAGER role.', 400);
  }

  return managerUser;
}

/**
 * Ensures a CLUSTER_MANAGER can only access their own assigned cluster.
 *
 * @param {import('mongoose').Document} cluster
 * @param {{ _id: { toString(): string }, role: string }} requester
 */
export function assertClusterAccess(cluster, requester) {
  if (requester.role === 'SUPER_ADMIN') {
    return;
  }

  const managerId = cluster.manager?._id
    ? cluster.manager._id.toString()
    : cluster.manager?.toString();

  if (requester.role === 'CLUSTER_MANAGER' && managerId === requester._id.toString()) {
    return;
  }

  throw new AppError('Access denied. You are not authorized to access this cluster.', 403);
}

/**
 * Creates a new cluster (SUPER_ADMIN only).
 */
export async function createCluster(payload) {
  const {
    clusterName,
    clusterCode,
    village,
    district,
    state,
    address,
    manager,
    contactNumber,
  } = payload;

  if (!clusterCode || typeof clusterCode !== 'string' || !clusterCode.trim()) {
    throw new AppError('Cluster code is required.', 400);
  }

  await validateClusterManager(manager);

  const normalizedCode = clusterCode.trim().toUpperCase();
  const existing = await Cluster.findOne({ clusterCode: normalizedCode });
  if (existing) {
    throw new AppError(`Cluster with code "${normalizedCode}" already exists.`, 409);
  }

  const cluster = await Cluster.create({
    clusterName,
    clusterCode: normalizedCode,
    village,
    district,
    state,
    address,
    manager,
    contactNumber,
  });

  return cluster.populate('manager', 'name email role isActive');
}

/**
 * Lists clusters with pagination, filtering, and resource-level scoping.
 */
export async function listClusters(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    filter.manager = requester._id;
  } else if (requester.role !== 'SUPER_ADMIN') {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.state) {
    filter.state = new RegExp(`^${String(query.state).trim()}$`, 'i');
  }
  if (query.district) {
    filter.district = new RegExp(`^${String(query.district).trim()}$`, 'i');
  }
  if (query.village) {
    filter.village = new RegExp(`^${String(query.village).trim()}$`, 'i');
  }
  if (query.isActive !== undefined) {
    if (query.isActive === 'true' || query.isActive === true) {
      filter.isActive = true;
    } else if (query.isActive === 'false' || query.isActive === false) {
      filter.isActive = false;
    }
  }
  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(String(query.search).trim(), 'i');
    filter.$or = [
      { clusterName: regex },
      { clusterCode: regex },
      { village: regex },
      { district: regex },
      { state: regex },
    ];
  }

  const [clusters, total] = await Promise.all([
    Cluster.find(filter)
      .populate('manager', 'name email role isActive')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Cluster.countDocuments(filter),
  ]);

  return {
    clusters,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

/**
 * Retrieves a single cluster by ID with resource-level authorization.
 */
export async function getClusterById(clusterId, requester) {
  validateObjectId(clusterId, 'cluster ID');

  const cluster = await Cluster.findById(clusterId).populate(
    'manager',
    'name email role isActive'
  );
  if (!cluster) {
    throw new AppError('Cluster not found.', 404);
  }

  assertClusterAccess(cluster, requester);
  return cluster;
}

/**
 * Updates cluster details. CLUSTER_MANAGER cannot transfer ownership or change status.
 */
export async function updateCluster(clusterId, payload, requester) {
  validateObjectId(clusterId, 'cluster ID');

  const cluster = await Cluster.findById(clusterId);
  if (!cluster) {
    throw new AppError('Cluster not found.', 404);
  }

  assertClusterAccess(cluster, requester);

  if (requester.role !== 'SUPER_ADMIN') {
    if (payload.manager !== undefined && payload.manager.toString() !== cluster.manager.toString()) {
      throw new AppError('Only SUPER_ADMIN can transfer cluster ownership.', 403);
    }
    if (payload.isActive !== undefined) {
      throw new AppError('Only SUPER_ADMIN can change cluster active status.', 403);
    }
  }

  const allowedFields = [
    'clusterName',
    'clusterCode',
    'village',
    'district',
    'state',
    'address',
    'contactNumber',
  ];

  for (const field of allowedFields) {
    if (payload[field] !== undefined) {
      cluster[field] =
        field === 'clusterCode'
          ? String(payload[field]).trim().toUpperCase()
          : payload[field];
    }
  }

  if (requester.role === 'SUPER_ADMIN' && payload.manager !== undefined) {
    await validateClusterManager(payload.manager);
    cluster.manager = payload.manager;
  }

  if (payload.clusterCode !== undefined) {
    const duplicate = await Cluster.findOne({
      clusterCode: cluster.clusterCode,
      _id: { $ne: cluster._id },
    });
    if (duplicate) {
      throw new AppError(`Cluster with code "${cluster.clusterCode}" already exists.`, 409);
    }
  }

  await cluster.save();
  return cluster.populate('manager', 'name email role isActive');
}

/**
 * Activates or deactivates a cluster (SUPER_ADMIN only).
 */
export async function updateClusterStatus(clusterId, isActive) {
  validateObjectId(clusterId, 'cluster ID');

  if (typeof isActive !== 'boolean') {
    throw new AppError('isActive must be a boolean value.', 400);
  }

  const cluster = await Cluster.findByIdAndUpdate(
    clusterId,
    { isActive },
    { new: true, runValidators: true }
  ).populate('manager', 'name email role isActive');

  if (!cluster) {
    throw new AppError('Cluster not found.', 404);
  }

  return cluster;
}

/**
 * Lists artisans belonging to a specific cluster with resource-level authorization.
 */
export async function getClusterArtisans(clusterId, query, requester) {
  validateObjectId(clusterId, 'cluster ID');

  const cluster = await Cluster.findById(clusterId);
  if (!cluster) {
    throw new AppError('Cluster not found.', 404);
  }

  assertClusterAccess(cluster, requester);

  const { page, limit, skip } = parsePagination(query);
  const filter = { cluster: cluster._id };

  if (query.employmentStatus) {
    filter.employmentStatus = String(query.employmentStatus).trim().toUpperCase();
  }
  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(String(query.search).trim(), 'i');
    filter.$or = [{ artisanCode: regex }, { phoneNumber: regex }, { skills: regex }];
  }

  const [artisans, total] = await Promise.all([
    Artisan.find(filter)
      .populate('user', 'name email role isActive')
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
