import { Cluster } from '../models/cluster.model.js';
import { CUSTOMER_TYPES, Customer } from '../models/customer.model.js';
import { Order } from '../models/order.model.js';
import { EMAIL_REGEX } from '../models/user.model.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

/**
 * Resolves and authorizes the cluster assignment for a customer.
 */
async function resolveCustomerCluster(requestedClusterId, requester) {
  if (requester.role === 'SUPER_ADMIN') {
    if (!requestedClusterId) {
      return undefined;
    }
    validateObjectId(requestedClusterId, 'cluster ID');
    const cluster = await Cluster.findById(requestedClusterId);
    if (!cluster) {
      throw new AppError('Assigned cluster not found.', 404);
    }
    if (!cluster.isActive) {
      throw new AppError('Cannot assign customer to an inactive cluster.', 400);
    }
    return cluster._id;
  }

  if (requester.role === 'CLUSTER_MANAGER') {
    if (requestedClusterId) {
      validateObjectId(requestedClusterId, 'cluster ID');
      const cluster = await Cluster.findById(requestedClusterId);
      if (!cluster) {
        throw new AppError('Assigned cluster not found.', 404);
      }
      assertClusterAccess(cluster, requester);
      if (!cluster.isActive) {
        throw new AppError('Cannot assign customer to an inactive cluster.', 400);
      }
      return cluster._id;
    }

    const managedClusters = await Cluster.find({
      manager: requester._id,
      isActive: true,
    }).select('_id');

    if (managedClusters.length === 0) {
      throw new AppError('No active cluster is assigned to this manager.', 403);
    }
    if (managedClusters.length > 1) {
      throw new AppError(
        'Multiple clusters assigned. Specify which managed cluster to use.',
        400
      );
    }
    return managedClusters[0]._id;
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

/**
 * Ensures the requester has access to a specific customer record.
 */
async function assertCustomerAccess(customer, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') {
    return;
  }
  if (requester.role === 'FINANCE_MANAGER' && !write) {
    return;
  }
  if (requester.role === 'CLUSTER_MANAGER') {
    if (!customer.cluster) {
      throw new AppError(
        'Access denied. This customer is not assigned to your cluster.',
        403
      );
    }
    const clusterId = customer.cluster?._id ? customer.cluster._id : customer.cluster;
    const cluster = await Cluster.findById(clusterId);
    if (cluster && cluster.manager.toString() === requester._id.toString()) {
      return;
    }
    throw new AppError(
      'Access denied. You cannot access customers from another cluster.',
      403
    );
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

/**
 * Creates a new customer.
 */
export async function createCustomer(payload, requester) {
  const {
    customerName,
    customerCode,
    email,
    phoneNumber,
    alternatePhoneNumber,
    address,
    village,
    district,
    state,
    pincode,
    customerType,
    notes,
    cluster,
  } = payload;

  if (!customerName || typeof customerName !== 'string' || !customerName.trim()) {
    throw new AppError('Customer name is required.', 400);
  }
  if (!customerCode || typeof customerCode !== 'string' || !customerCode.trim()) {
    throw new AppError('Customer code is required.', 400);
  }
  if (!phoneNumber || typeof phoneNumber !== 'string' || !phoneNumber.trim()) {
    throw new AppError('Phone number is required.', 400);
  }

  if (customerType !== undefined && !CUSTOMER_TYPES.includes(customerType)) {
    throw new AppError(
      `Invalid customerType. Allowed values: ${CUSTOMER_TYPES.join(', ')}.`,
      400
    );
  }

  const normalizedCode = customerCode.trim().toUpperCase();
  const existingCode = await Customer.findOne({ customerCode: normalizedCode });
  if (existingCode) {
    throw new AppError(`Customer with code "${normalizedCode}" already exists.`, 409);
  }

  let normalizedEmail;
  if (email !== undefined && email !== null && String(email).trim() !== '') {
    normalizedEmail = String(email).trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      throw new AppError('Please provide a valid email address.', 400);
    }
    const existingEmail = await Customer.findOne({ email: normalizedEmail });
    if (existingEmail) {
      throw new AppError('A customer with this email already exists.', 409);
    }
  }

  const resolvedClusterId = await resolveCustomerCluster(cluster, requester);

  const customer = await Customer.create({
    customerName: customerName.trim(),
    customerCode: normalizedCode,
    email: normalizedEmail,
    phoneNumber: phoneNumber.trim(),
    alternatePhoneNumber: alternatePhoneNumber ? String(alternatePhoneNumber).trim() : undefined,
    address: address ? String(address).trim() : undefined,
    village: village ? String(village).trim() : undefined,
    district: district ? String(district).trim() : undefined,
    state: state ? String(state).trim() : undefined,
    pincode: pincode ? String(pincode).trim() : undefined,
    customerType: customerType || 'INDIVIDUAL',
    notes: notes ? String(notes).trim() : undefined,
    cluster: resolvedClusterId,
    createdBy: requester._id,
  });

  return Customer.findById(customer._id)
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('createdBy', 'name email role');
}

/**
 * Lists customers with pagination, search, filters, and cluster scoping.
 */
export async function listCustomers(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managedClusters = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managedClusters.map((c) => c._id.toString());

    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError(
          'Access denied. You cannot list customers from another cluster.',
          403
        );
      }
      filter.cluster = query.cluster;
    } else {
      filter.cluster = { $in: managedClusters.map((c) => c._id) };
    }
  } else if (requester.role === 'SUPER_ADMIN' || requester.role === 'FINANCE_MANAGER') {
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      filter.cluster = query.cluster;
    }
  } else {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.customerType) {
    filter.customerType = String(query.customerType).trim().toUpperCase();
  }
  if (query.district && String(query.district).trim()) {
    filter.district = new RegExp(`^${escapeRegex(String(query.district).trim())}$`, 'i');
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
    filter.$or = [
      { customerName: regex },
      { customerCode: regex },
      { phoneNumber: regex },
      { email: regex },
    ];
  }

  const [customers, total] = await Promise.all([
    Customer.find(filter)
      .populate('cluster', 'clusterName clusterCode village district state')
      .populate('createdBy', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Customer.countDocuments(filter),
  ]);

  return {
    customers,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

/**
 * Retrieves a single customer by ID with resource-level authorization.
 */
export async function getCustomerById(customerId, requester) {
  validateObjectId(customerId, 'customer ID');

  const customer = await Customer.findById(customerId)
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('createdBy', 'name email role');

  if (!customer) {
    throw new AppError('Customer not found.', 404);
  }

  await assertCustomerAccess(customer, requester);
  return customer;
}

/**
 * Updates customer details with mass-assignment and resource-level protection.
 */
export async function updateCustomer(customerId, payload, requester) {
  validateObjectId(customerId, 'customer ID');

  const customer = await Customer.findById(customerId);
  if (!customer) {
    throw new AppError('Customer not found.', 404);
  }

  await assertCustomerAccess(customer, requester, { write: true });

  const allowedFields = [
    'customerName',
    'phoneNumber',
    'alternatePhoneNumber',
    'address',
    'village',
    'district',
    'state',
    'pincode',
    'customerType',
    'notes',
  ];

  for (const field of allowedFields) {
    if (payload[field] !== undefined) {
      customer[field] = payload[field];
    }
  }

  if (payload.email !== undefined) {
    if (payload.email === null || String(payload.email).trim() === '') {
      customer.email = undefined;
    } else {
      const normalizedEmail = String(payload.email).trim().toLowerCase();
      if (!EMAIL_REGEX.test(normalizedEmail)) {
        throw new AppError('Please provide a valid email address.', 400);
      }
      const duplicateEmail = await Customer.findOne({
        email: normalizedEmail,
        _id: { $ne: customer._id },
      });
      if (duplicateEmail) {
        throw new AppError('A customer with this email already exists.', 409);
      }
      customer.email = normalizedEmail;
    }
  }

  if (payload.cluster !== undefined && requester.role === 'SUPER_ADMIN') {
    customer.cluster = await resolveCustomerCluster(payload.cluster, requester);
  } else if (
    payload.cluster !== undefined &&
    requester.role === 'CLUSTER_MANAGER' &&
    payload.cluster.toString() !== customer.cluster?.toString()
  ) {
    customer.cluster = await resolveCustomerCluster(payload.cluster, requester);
  }

  await customer.save();

  return Customer.findById(customer._id)
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('createdBy', 'name email role');
}

/**
 * Activates or deactivates a customer.
 */
export async function updateCustomerStatus(customerId, isActive, requester) {
  validateObjectId(customerId, 'customer ID');

  if (typeof isActive !== 'boolean') {
    throw new AppError('isActive must be a boolean value.', 400);
  }

  const customer = await Customer.findById(customerId);
  if (!customer) {
    throw new AppError('Customer not found.', 404);
  }

  await assertCustomerAccess(customer, requester, { write: true });

  customer.isActive = isActive;
  await customer.save();

  return Customer.findById(customer._id)
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('createdBy', 'name email role');
}

/**
 * Retrieves real customer order history with pagination.
 */
export async function getCustomerOrders(customerId, query, requester) {
  const customer = await getCustomerById(customerId, requester);
  const { page, limit, skip } = parsePagination(query);

  const filter = { customer: customer._id };
  if (query.status) {
    filter.status = String(query.status).trim().toUpperCase();
  }

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate('cluster', 'clusterName clusterCode')
      .populate('createdBy', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Order.countDocuments(filter),
  ]);

  return {
    customerId: customer._id,
    orders,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
    orderModuleAvailable: true,
  };
}
