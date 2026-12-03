import mongoose from 'mongoose';
import { Cluster } from '../models/cluster.model.js';
import { Customer } from '../models/customer.model.js';
import {
  ORDER_PRIORITIES,
  ORDER_STATUSES,
  ORDER_STATUS_TRANSITIONS,
  ORDER_TYPES,
  Order,
} from '../models/order.model.js';
import { generateOrderNumber } from '../models/orderCounter.model.js';
import { Product } from '../models/product.model.js';
import { ProductRecipe } from '../models/productRecipe.model.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';
import { releaseOrderReservations } from './inventory.service.js';

const ALLOWED_SORT_FIELDS = new Set([
  'orderDate',
  'createdAt',
  'grandTotal',
  'orderNumber',
  'status',
]);

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function round4(value) {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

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
 * Resolves and validates the customer and cluster for an order.
 */
async function resolveCustomerAndCluster(customerId, requestedClusterId, requester) {
  validateObjectId(customerId, 'customer ID');
  const customer = await Customer.findById(customerId);
  if (!customer) {
    throw new AppError('Customer not found.', 404);
  }
  if (!customer.isActive) {
    throw new AppError('Cannot create an order for an inactive customer.', 400);
  }

  let resolvedClusterId;

  if (requester.role === 'CLUSTER_MANAGER') {
    if (requestedClusterId) {
      validateObjectId(requestedClusterId, 'cluster ID');
      const cluster = await Cluster.findById(requestedClusterId);
      if (!cluster) {
        throw new AppError('Cluster not found.', 404);
      }
      assertClusterAccess(cluster, requester);
      if (!cluster.isActive) {
        throw new AppError('Cannot create an order for an inactive cluster.', 400);
      }
      resolvedClusterId = cluster._id;
    } else if (customer.cluster) {
      const cluster = await Cluster.findById(customer.cluster);
      if (!cluster) {
        throw new AppError('Customer cluster not found.', 404);
      }
      assertClusterAccess(cluster, requester);
      if (!cluster.isActive) {
        throw new AppError('Cannot create an order for an inactive cluster.', 400);
      }
      resolvedClusterId = cluster._id;
    } else {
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
      resolvedClusterId = managedClusters[0]._id;
    }
  } else if (requester.role === 'SUPER_ADMIN') {
    const targetClusterId = requestedClusterId || customer.cluster;
    if (!targetClusterId) {
      throw new AppError('Cluster is required when customer has no assigned cluster.', 400);
    }
    validateObjectId(targetClusterId.toString(), 'cluster ID');
    const cluster = await Cluster.findById(targetClusterId);
    if (!cluster) {
      throw new AppError('Cluster not found.', 404);
    }
    if (!cluster.isActive) {
      throw new AppError('Cannot create an order for an inactive cluster.', 400);
    }
    resolvedClusterId = cluster._id;
  } else {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (
    customer.cluster &&
    customer.cluster.toString() !== resolvedClusterId.toString()
  ) {
    throw new AppError('Customer does not belong to the selected cluster.', 400);
  }

  return { customer, clusterId: resolvedClusterId };
}

/**
 * Validates order items against live Product records and computes backend pricing.
 * Discount is consistently treated as a currency amount per line item.
 */
async function buildOrderItemsAndTotals(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new AppError('Order must contain at least one order item.', 400);
  }

  const seenProductIds = new Set();
  const orderItems = [];
  let subtotal = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  let grandTotal = 0;

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') {
      throw new AppError('Each order item must be an object.', 400);
    }

    validateObjectId(item.product, 'product ID');
    const productIdStr = item.product.toString();
    if (seenProductIds.has(productIdStr)) {
      throw new AppError(
        'Duplicate product lines are not allowed. Combine quantities on a single line.',
        400
      );
    }
    seenProductIds.add(productIdStr);

    if (
      typeof item.quantity !== 'number' ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1
    ) {
      throw new AppError('Item quantity must be a positive integer greater than 0.', 400);
    }

    if (
      item.unitPrice !== undefined &&
      (typeof item.unitPrice !== 'number' || !Number.isFinite(item.unitPrice) || item.unitPrice < 0)
    ) {
      throw new AppError('Unit price cannot be negative.', 400);
    }

    const discount = item.discount ?? 0;
    if (typeof discount !== 'number' || !Number.isFinite(discount) || discount < 0) {
      throw new AppError('Item discount must be a non-negative number.', 400);
    }

    const taxPercentage = item.taxPercentage ?? 0;
    if (
      typeof taxPercentage !== 'number' ||
      !Number.isFinite(taxPercentage) ||
      taxPercentage < 0 ||
      taxPercentage > 100
    ) {
      throw new AppError('Item taxPercentage must be between 0 and 100.', 400);
    }

    const product = await Product.findById(productIdStr);
    if (!product) {
      throw new AppError(`Product "${productIdStr}" not found.`, 404);
    }
    if (!product.isActive) {
      throw new AppError(`Product "${product.productName}" is inactive.`, 400);
    }

    const unitPrice = round2(product.sellingPrice);
    const lineSubtotal = round2(item.quantity * unitPrice);

    if (discount > lineSubtotal) {
      throw new AppError(
        `Discount (${discount}) cannot exceed line subtotal (${lineSubtotal}) for "${product.productName}".`,
        400
      );
    }

    const roundedDiscount = round2(discount);
    const taxableAmount = round2(lineSubtotal - roundedDiscount);
    const taxAmount = round2((taxableAmount * taxPercentage) / 100);
    const lineTotal = round2(taxableAmount + taxAmount);

    orderItems.push({
      product: product._id,
      productName: product.productName,
      productCode: product.productCode,
      quantity: item.quantity,
      unit: product.unit,
      unitPrice,
      discount: roundedDiscount,
      taxPercentage,
      subtotal: lineSubtotal,
      taxAmount,
      total: lineTotal,
      notes: item.notes ? String(item.notes).trim() : undefined,
    });

    subtotal = round2(subtotal + lineSubtotal);
    totalDiscount = round2(totalDiscount + roundedDiscount);
    totalTax = round2(totalTax + taxAmount);
    grandTotal = round2(grandTotal + lineTotal);
  }

  return {
    orderItems,
    subtotal,
    totalDiscount,
    totalTax,
    grandTotal,
  };
}

function validateOrderDates(orderDateInput, expectedDeliveryDateInput) {
  const orderDate = orderDateInput ? new Date(orderDateInput) : new Date();
  if (Number.isNaN(orderDate.getTime())) {
    throw new AppError('Invalid orderDate format.', 400);
  }

  let expectedDeliveryDate;
  if (expectedDeliveryDateInput !== undefined && expectedDeliveryDateInput !== null) {
    expectedDeliveryDate = new Date(expectedDeliveryDateInput);
    if (Number.isNaN(expectedDeliveryDate.getTime())) {
      throw new AppError('Invalid expectedDeliveryDate format.', 400);
    }
    if (expectedDeliveryDate.getTime() < orderDate.getTime()) {
      throw new AppError('expectedDeliveryDate cannot be earlier than orderDate.', 400);
    }
  }

  return { orderDate, expectedDeliveryDate };
}

async function assertOrderAccess(order, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') {
    return;
  }
  if (requester.role === 'FINANCE_MANAGER' && !write) {
    return;
  }
  if (requester.role === 'CLUSTER_MANAGER') {
    const clusterId = order.cluster?._id ? order.cluster._id : order.cluster;
    const cluster = await Cluster.findById(clusterId);
    if (cluster && cluster.manager.toString() === requester._id.toString()) {
      return;
    }
    throw new AppError(
      'Access denied. You cannot access or modify orders from another cluster.',
      403
    );
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

function populateOrderQuery(query) {
  return query
    .populate('customer', 'customerName customerCode phoneNumber email customerType')
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role');
}

/**
 * Creates a new sales order with atomic order number generation.
 */
export async function createOrder(payload, requester) {
  const {
    customer: customerId,
    cluster: clusterIdInput,
    orderDate: orderDateInput,
    expectedDeliveryDate: expectedDeliveryDateInput,
    orderType,
    priority,
    notes,
    orderItems: rawItems,
  } = payload;

  if (!customerId) {
    throw new AppError('Customer is required.', 400);
  }
  if (orderType !== undefined && !ORDER_TYPES.includes(orderType)) {
    throw new AppError(
      `Invalid orderType. Allowed values: ${ORDER_TYPES.join(', ')}.`,
      400
    );
  }
  if (priority !== undefined && !ORDER_PRIORITIES.includes(priority)) {
    throw new AppError(
      `Invalid priority. Allowed values: ${ORDER_PRIORITIES.join(', ')}.`,
      400
    );
  }

  const { customer, clusterId } = await resolveCustomerAndCluster(
    customerId,
    clusterIdInput,
    requester
  );
  const { orderDate, expectedDeliveryDate } = validateOrderDates(
    orderDateInput,
    expectedDeliveryDateInput
  );
  const pricing = await buildOrderItemsAndTotals(rawItems);

  const orderDocBase = {
    customer: customer._id,
    cluster: clusterId,
    orderDate,
    expectedDeliveryDate,
    orderType: orderType || 'RETAIL',
    status: 'DRAFT',
    priority: priority || 'NORMAL',
    notes: notes ? String(notes).trim() : undefined,
    ...pricing,
    createdBy: requester._id,
    updatedBy: requester._id,
  };

  let createdOrder;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const orderNumber = await generateOrderNumber({ session });
      const [order] = await Order.create([{ ...orderDocBase, orderNumber }], { session });
      createdOrder = order;
    });
  } catch (error) {
    if (!isTransactionUnsupportedError(error)) {
      throw error;
    }
    const orderNumber = await generateOrderNumber();
    createdOrder = await Order.create({ ...orderDocBase, orderNumber });
  } finally {
    await session.endSession();
  }

  return populateOrderQuery(Order.findById(createdOrder._id));
}

/**
 * Lists orders with pagination, filtering, safe search, and cluster scoping.
 */
export async function listOrders(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managedClusters = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managedClusters.map((c) => c._id.toString());

    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError(
          'Access denied. You cannot list orders from another cluster.',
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

  if (query.status) {
    const status = String(query.status).trim().toUpperCase();
    if (!ORDER_STATUSES.includes(status)) {
      throw new AppError(`Invalid status filter: ${status}`, 400);
    }
    filter.status = status;
  }
  if (query.orderType) {
    const orderType = String(query.orderType).trim().toUpperCase();
    if (!ORDER_TYPES.includes(orderType)) {
      throw new AppError(`Invalid orderType filter: ${orderType}`, 400);
    }
    filter.orderType = orderType;
  }
  if (query.priority) {
    const priority = String(query.priority).trim().toUpperCase();
    if (!ORDER_PRIORITIES.includes(priority)) {
      throw new AppError(`Invalid priority filter: ${priority}`, 400);
    }
    filter.priority = priority;
  }
  if (query.customer) {
    validateObjectId(query.customer, 'customer ID');
    filter.customer = query.customer;
  }

  if (query.startDate || query.endDate) {
    const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
    filter.orderDate = {};
    if (query.startDate) {
      const rawStart = String(query.startDate).trim();
      const start = new Date(rawStart);
      if (Number.isNaN(start.getTime())) {
        throw new AppError('Invalid startDate format.', 400);
      }
      if (DATE_ONLY_REGEX.test(rawStart)) {
        start.setUTCHours(0, 0, 0, 0);
      }
      filter.orderDate.$gte = start;
    }
    if (query.endDate) {
      const rawEnd = String(query.endDate).trim();
      const end = new Date(rawEnd);
      if (Number.isNaN(end.getTime())) {
        throw new AppError('Invalid endDate format.', 400);
      }
      if (DATE_ONLY_REGEX.test(rawEnd)) {
        end.setUTCHours(23, 59, 59, 999);
      }
      filter.orderDate.$lte = end;
    }
  }

  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [
      { orderNumber: regex },
      { 'orderItems.productName': regex },
      { 'orderItems.productCode': regex },
    ];
  }

  const sortBy = ALLOWED_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
  const sortOrder = query.sortOrder === 'asc' ? 1 : -1;

  const [orders, total] = await Promise.all([
    populateOrderQuery(
      Order.find(filter)
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(limit)
    ),
    Order.countDocuments(filter),
  ]);

  return {
    orders,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

/**
 * Retrieves an order by ID with resource-level authorization.
 */
export async function getOrderById(orderId, requester) {
  validateObjectId(orderId, 'order ID');

  const order = await populateOrderQuery(Order.findById(orderId));
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertOrderAccess(order, requester);
  return order;
}

/**
 * Updates eligible DRAFT or PENDING orders without allowing mass assignment of protected fields.
 */
export async function updateOrder(orderId, payload, requester) {
  validateObjectId(orderId, 'order ID');

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertOrderAccess(order, requester, { write: true });

  if (order.status !== 'DRAFT' && order.status !== 'PENDING') {
    throw new AppError(
      `Orders in "${order.status}" status cannot be modified.`,
      400
    );
  }

  const protectedFields = [
    'orderNumber',
    'status',
    'createdBy',
    'subtotal',
    'totalDiscount',
    'totalTax',
    'grandTotal',
    'materialPlanSnapshot',
  ];
  for (const field of protectedFields) {
    if (payload[field] !== undefined) {
      throw new AppError(`Protected field "${field}" cannot be modified directly.`, 403);
    }
  }

  if (payload.orderType !== undefined) {
    if (!ORDER_TYPES.includes(payload.orderType)) {
      throw new AppError(
        `Invalid orderType. Allowed values: ${ORDER_TYPES.join(', ')}.`,
        400
      );
    }
    order.orderType = payload.orderType;
  }

  if (payload.priority !== undefined) {
    if (!ORDER_PRIORITIES.includes(payload.priority)) {
      throw new AppError(
        `Invalid priority. Allowed values: ${ORDER_PRIORITIES.join(', ')}.`,
        400
      );
    }
    order.priority = payload.priority;
  }

  if (payload.notes !== undefined) {
    order.notes = payload.notes ? String(payload.notes).trim() : undefined;
  }

  if (payload.expectedDeliveryDate !== undefined) {
    const { expectedDeliveryDate } = validateOrderDates(
      order.orderDate,
      payload.expectedDeliveryDate
    );
    order.expectedDeliveryDate = expectedDeliveryDate;
  }

  if (payload.orderItems !== undefined) {
    const pricing = await buildOrderItemsAndTotals(payload.orderItems);
    order.orderItems = pricing.orderItems;
    order.subtotal = pricing.subtotal;
    order.totalDiscount = pricing.totalDiscount;
    order.totalTax = pricing.totalTax;
    order.grandTotal = pricing.grandTotal;
  }

  order.updatedBy = requester._id;
  await order.save();

  return populateOrderQuery(Order.findById(order._id));
}

/**
 * Transitions an order status according to centralized ORDER_STATUS_TRANSITIONS.
 */
export async function updateOrderStatus(orderId, nextStatus, requester) {
  validateObjectId(orderId, 'order ID');

  const normalizedStatus = nextStatus ? String(nextStatus).trim().toUpperCase() : '';
  if (!ORDER_STATUSES.includes(normalizedStatus)) {
    throw new AppError(
      `Invalid order status. Allowed values: ${ORDER_STATUSES.join(', ')}.`,
      400
    );
  }

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertOrderAccess(order, requester, { write: true });

  const allowedNext = ORDER_STATUS_TRANSITIONS[order.status] || [];
  if (!allowedNext.includes(normalizedStatus)) {
    throw new AppError(
      `Invalid status transition from "${order.status}" to "${normalizedStatus}".`,
      400
    );
  }

  if (order.status === 'PENDING' && normalizedStatus === 'CONFIRMED') {
    if (!order.materialPlanSnapshot?.requirements?.length) {
      order.materialPlanSnapshot = await calculateMaterialPlan(order.orderItems);
    }
  }

  order.status = normalizedStatus;
  order.updatedBy = requester._id;
  await order.save();

  if (normalizedStatus === 'CANCELLED') {
    await releaseOrderReservations(order._id.toString(), requester, { ignoreIfNone: true });
  }

  return populateOrderQuery(Order.findById(order._id));
}

/**
 * Cancels an eligible order (DRAFT, PENDING, or CONFIRMED).
 */
export async function cancelOrder(orderId, reason, requester) {
  validateObjectId(orderId, 'order ID');

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertOrderAccess(order, requester, { write: true });

  const allowedNext = ORDER_STATUS_TRANSITIONS[order.status] || [];
  if (!allowedNext.includes('CANCELLED')) {
    throw new AppError(
      `Orders in "${order.status}" status cannot be cancelled.`,
      400
    );
  }

  order.status = 'CANCELLED';
  if (reason !== undefined) {
    order.cancellationReason = String(reason).trim();
  }
  order.updatedBy = requester._id;
  await order.save();

  await releaseOrderReservations(order._id.toString(), requester, { ignoreIfNone: true });

  return populateOrderQuery(Order.findById(order._id));
}

/**
 * Computes recipe snapshots and aggregated raw material requirements for order items.
 * Throws 400 if any ordered product lacks an active recipe.
 */
async function calculateMaterialPlan(orderItems) {
  const materialMap = new Map();
  const recipeSnapshots = [];

  for (const item of orderItems) {
    const activeRecipe = await ProductRecipe.findOne({
      product: item.product,
      isActive: true,
    }).populate('materials.rawMaterial', 'materialName materialCode unit');

    if (!activeRecipe) {
      throw new AppError(
        `Product "${item.productName}" (${item.productCode}) has no active recipe for material planning.`,
        400
      );
    }

    recipeSnapshots.push({
      product: item.product,
      productCode: item.productCode,
      recipeId: activeRecipe._id,
      recipeVersion: activeRecipe.version,
    });

    for (const mat of activeRecipe.materials) {
      const rm = mat.rawMaterial;
      const key = `${rm._id.toString()}:${mat.unit}`;

      const baseQty = round4(mat.quantityRequired * item.quantity);
      const wastageQty = round4(baseQty * (mat.wastagePercentage / 100));
      const totalQty = round4(baseQty + wastageQty);

      if (!materialMap.has(key)) {
        materialMap.set(key, {
          rawMaterialId: rm._id,
          materialName: rm.materialName,
          materialCode: rm.materialCode,
          unit: mat.unit,
          baseQuantity: baseQty,
          wastagePercentage: mat.wastagePercentage,
          wastageQuantity: wastageQty,
          totalRequiredQuantity: totalQty,
        });
      } else {
        const existing = materialMap.get(key);
        existing.baseQuantity = round4(existing.baseQuantity + baseQty);
        existing.wastageQuantity = round4(existing.wastageQuantity + wastageQty);
        existing.totalRequiredQuantity = round4(
          existing.totalRequiredQuantity + totalQty
        );
        if (existing.wastagePercentage !== mat.wastagePercentage && existing.baseQuantity > 0) {
          existing.wastagePercentage = round2(
            (existing.wastageQuantity / existing.baseQuantity) * 100
          );
        }
      }
    }
  }

  return {
    generatedAt: new Date(),
    recipeSnapshots,
    requirements: Array.from(materialMap.values()),
  };
}

/**
 * Calculates aggregated raw material requirements for an order using active ProductRecipes.
 * Returns the preserved snapshot for CONFIRMED / PROCESSING / COMPLETED orders.
 * Never modifies inventory or stock levels.
 */
export async function getOrderMaterialRequirements(orderId, requester) {
  validateObjectId(orderId, 'order ID');

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertOrderAccess(order, requester);

  const isConfirmedOrLater = ['CONFIRMED', 'PROCESSING', 'COMPLETED'].includes(order.status);
  if (isConfirmedOrLater && order.materialPlanSnapshot?.requirements?.length > 0) {
    return {
      orderId: order._id,
      orderNumber: order.orderNumber,
      status: order.status,
      snapshotPreserved: true,
      generatedAt: order.materialPlanSnapshot.generatedAt,
      recipeSnapshots: order.materialPlanSnapshot.recipeSnapshots,
      requirements: order.materialPlanSnapshot.requirements,
    };
  }

  const plan = await calculateMaterialPlan(order.orderItems);

  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    status: order.status,
    snapshotPreserved: false,
    generatedAt: plan.generatedAt,
    recipeSnapshots: plan.recipeSnapshots,
    requirements: plan.requirements,
  };
}
