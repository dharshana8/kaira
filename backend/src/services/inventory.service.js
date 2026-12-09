import { Artisan } from '../models/artisan.model.js';
import { Cluster } from '../models/cluster.model.js';
import { Inventory } from '../models/inventory.model.js';
import { InventoryMovement } from '../models/inventoryMovement.model.js';
import { InventoryReservation } from '../models/inventoryReservation.model.js';
import { Order } from '../models/order.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { RawMaterial } from '../models/rawMaterial.model.js';
import { AppError } from '../utils/appError.js';
import { round4, runWithTransactionFallback } from '../utils/transaction.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

async function resolveInventoryCluster(clusterId, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') {
    validateObjectId(clusterId, 'cluster ID');
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) {
      throw new AppError('Cluster not found.', 404);
    }
    if (write && !cluster.isActive) {
      throw new AppError('Cannot modify inventory for an inactive cluster.', 400);
    }
    return cluster;
  }

  if (requester.role === 'CLUSTER_MANAGER') {
    if (clusterId) {
      validateObjectId(clusterId, 'cluster ID');
      const cluster = await Cluster.findById(clusterId);
      if (!cluster) {
        throw new AppError('Cluster not found.', 404);
      }
      assertClusterAccess(cluster, requester);
      if (write && !cluster.isActive) {
        throw new AppError('Cannot modify inventory for an inactive cluster.', 400);
      }
      return cluster;
    }

    const managedClusters = await Cluster.find({
      manager: requester._id,
      isActive: true,
    });
    if (managedClusters.length === 0) {
      throw new AppError('No active cluster is assigned to this manager.', 403);
    }
    if (managedClusters.length > 1) {
      throw new AppError('Multiple clusters assigned. Specify cluster ID.', 400);
    }
    return managedClusters[0];
  }

  if (!write && requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('cluster');
    if (!artisan) {
      throw new AppError('Artisan profile not found.', 403);
    }
    if (clusterId && clusterId.toString() !== artisan.cluster.toString()) {
      throw new AppError('Access denied. You can only view your assigned cluster inventory.', 403);
    }
    const cluster = await Cluster.findById(artisan.cluster);
    if (!cluster) {
      throw new AppError('Assigned cluster not found.', 404);
    }
    return cluster;
  }

  if (!write && (requester.role === 'FINANCE_MANAGER' || requester.role === 'QUALITY_INSPECTOR')) {
    validateObjectId(clusterId, 'cluster ID');
    const cluster = await Cluster.findById(clusterId);
    if (!cluster) {
      throw new AppError('Cluster not found.', 404);
    }
    return cluster;
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

async function assertInventoryAccess(inventory, requester, { write = false } = {}) {
  const clusterId = inventory.cluster?._id ? inventory.cluster._id : inventory.cluster;
  if (requester.role === 'SUPER_ADMIN') {
    return;
  }
  if (!write && (requester.role === 'FINANCE_MANAGER' || requester.role === 'QUALITY_INSPECTOR')) {
    return;
  }
  if (requester.role === 'CLUSTER_MANAGER') {
    const cluster = await Cluster.findById(clusterId);
    if (cluster && cluster.manager.toString() === requester._id.toString()) {
      return;
    }
    throw new AppError('Access denied. You cannot access inventory from another cluster.', 403);
  }
  if (!write && requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('cluster');
    if (artisan && artisan.cluster.toString() === clusterId.toString()) {
      return;
    }
    throw new AppError('Access denied. You can only view inventory in your assigned cluster.', 403);
  }
  throw new AppError('Access denied. Insufficient permissions.', 403);
}

function populateInventoryQuery(query) {
  return query
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('rawMaterial', 'materialName materialCode unit category isActive')
    .populate('createdBy', 'name email role')
    .populate('updatedBy', 'name email role');
}

/**
 * Initializes an inventory record for a cluster + rawMaterial, optionally recording opening stock.
 */
export async function createInventory(payload, requester) {
  if (payload.availableQuantity !== undefined || payload.reservedQuantity !== undefined) {
    throw new AppError(
      'availableQuantity and reservedQuantity are system-managed and cannot be set directly.',
      403
    );
  }

  const {
    cluster: clusterIdInput,
    rawMaterial: rawMaterialId,
    quantityOnHand = 0,
    reorderLevel = 0,
    maximumStockLevel,
    storageLocation,
    reason,
  } = payload;

  const cluster = await resolveInventoryCluster(clusterIdInput, requester, { write: true });

  validateObjectId(rawMaterialId, 'rawMaterial ID');
  const rawMaterial = await RawMaterial.findById(rawMaterialId);
  if (!rawMaterial) {
    throw new AppError('Raw material not found.', 404);
  }
  if (!rawMaterial.isActive) {
    throw new AppError('Cannot create inventory for an inactive raw material.', 400);
  }

  if (typeof quantityOnHand !== 'number' || !Number.isFinite(quantityOnHand) || quantityOnHand < 0) {
    throw new AppError('quantityOnHand must be a non-negative number.', 400);
  }
  if (typeof reorderLevel !== 'number' || !Number.isFinite(reorderLevel) || reorderLevel < 0) {
    throw new AppError('reorderLevel must be a non-negative number.', 400);
  }
  if (
    maximumStockLevel !== undefined &&
    (typeof maximumStockLevel !== 'number' || !Number.isFinite(maximumStockLevel) || maximumStockLevel < 0)
  ) {
    throw new AppError('maximumStockLevel must be a non-negative number.', 400);
  }

  const existing = await Inventory.findOne({
    cluster: cluster._id,
    rawMaterial: rawMaterial._id,
  });
  if (existing) {
    throw new AppError(
      `Inventory record already exists for "${rawMaterial.materialName}" in this cluster.`,
      409
    );
  }

  const openingQty = round4(quantityOnHand);
  const inventoryData = {
    cluster: cluster._id,
    rawMaterial: rawMaterial._id,
    quantityOnHand: openingQty,
    reservedQuantity: 0,
    availableQuantity: openingQty,
    reorderLevel: round4(reorderLevel),
    maximumStockLevel: maximumStockLevel !== undefined ? round4(maximumStockLevel) : undefined,
    storageLocation: storageLocation ? String(storageLocation).trim() : undefined,
    lastStockUpdatedAt: new Date(),
    createdBy: requester._id,
    updatedBy: requester._id,
  };

  const created = await runWithTransactionFallback(
    async (session) => {
      const [inv] = await Inventory.create([inventoryData], { session });
      if (openingQty > 0) {
        await InventoryMovement.create(
          [
            {
              cluster: cluster._id,
              rawMaterial: rawMaterial._id,
              movementType: 'OPENING',
              quantity: openingQty,
              referenceType: 'INVENTORY_INIT',
              referenceId: inv._id,
              previousQuantity: 0,
              newQuantity: openingQty,
              reason: reason ? String(reason).trim() : 'Opening stock initialization',
              performedBy: requester._id,
            },
          ],
          { session }
        );
      }
      return inv;
    },
    async () => {
      const inv = await Inventory.create(inventoryData);
      if (openingQty > 0) {
        try {
          await InventoryMovement.create({
            cluster: cluster._id,
            rawMaterial: rawMaterial._id,
            movementType: 'OPENING',
            quantity: openingQty,
            referenceType: 'INVENTORY_INIT',
            referenceId: inv._id,
            previousQuantity: 0,
            newQuantity: openingQty,
            reason: reason ? String(reason).trim() : 'Opening stock initialization',
            performedBy: requester._id,
          });
        } catch (err) {
          await Inventory.findByIdAndDelete(inv._id).catch(() => {});
          throw err;
        }
      }
      return inv;
    }
  );

  return populateInventoryQuery(Inventory.findById(created._id));
}

async function buildClusterScopeFilter(requestedClusterId, requester) {
  if (requester.role === 'CLUSTER_MANAGER') {
    const managedClusters = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managedClusters.map((c) => c._id.toString());
    if (requestedClusterId) {
      validateObjectId(requestedClusterId, 'cluster ID');
      if (!managedIds.includes(String(requestedClusterId))) {
        throw new AppError('Access denied. You cannot access another cluster inventory.', 403);
      }
      return requestedClusterId;
    }
    return { $in: managedClusters.map((c) => c._id) };
  }

  if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('cluster');
    if (!artisan) {
      throw new AppError('Artisan profile not found.', 403);
    }
    if (requestedClusterId) {
      validateObjectId(requestedClusterId, 'cluster ID');
      if (String(requestedClusterId) !== artisan.cluster.toString()) {
        throw new AppError('Access denied. You cannot access another cluster inventory.', 403);
      }
    }
    return artisan.cluster;
  }

  if (
    requester.role === 'SUPER_ADMIN' ||
    requester.role === 'FINANCE_MANAGER' ||
    requester.role === 'QUALITY_INSPECTOR'
  ) {
    if (requestedClusterId) {
      validateObjectId(requestedClusterId, 'cluster ID');
      return requestedClusterId;
    }
    return undefined;
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

/**
 * Lists inventory records with pagination, search, cluster/material/low-stock/available filters.
 */
export async function listInventory(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  const clusterScope = await buildClusterScopeFilter(query.cluster, requester);
  if (clusterScope !== undefined) {
    filter.cluster = clusterScope;
  }

  if (query.rawMaterial) {
    validateObjectId(query.rawMaterial, 'rawMaterial ID');
    filter.rawMaterial = query.rawMaterial;
  }

  if (query.lowStock === 'true' || query.lowStock === true) {
    filter.$expr = { $lte: ['$availableQuantity', '$reorderLevel'] };
  }

  if (query.availableOnly === 'true' || query.availableOnly === true) {
    filter.availableQuantity = { $gt: 0 };
  } else if (query.minAvailable !== undefined && query.minAvailable !== '') {
    const minAvail = Number(query.minAvailable);
    if (Number.isNaN(minAvail) || minAvail < 0) {
      throw new AppError('minAvailable must be a non-negative number.', 400);
    }
    filter.availableQuantity = { $gte: minAvail };
  }

  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    const matchingMaterials = await RawMaterial.find({
      $or: [{ materialName: regex }, { materialCode: regex }],
    }).select('_id');
    filter.$or = [
      { storageLocation: regex },
      { rawMaterial: { $in: matchingMaterials.map((m) => m._id) } },
    ];
  }

  const [items, total] = await Promise.all([
    populateInventoryQuery(
      Inventory.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit)
    ),
    Inventory.countDocuments(filter),
  ]);

  return {
    inventory: items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export async function getInventoryById(inventoryId, requester) {
  validateObjectId(inventoryId, 'inventory ID');
  const item = await populateInventoryQuery(Inventory.findById(inventoryId));
  if (!item) {
    throw new AppError('Inventory record not found.', 404);
  }
  await assertInventoryAccess(item, requester);
  return item;
}

export async function getInventoryByCluster(clusterId, query, requester) {
  await resolveInventoryCluster(clusterId, requester);
  return listInventory({ ...query, cluster: clusterId }, requester);
}

export async function getLowStockAlerts(query, requester) {
  return listInventory({ ...query, lowStock: true }, requester);
}

/**
 * Generates procurement suggestions for low-stock inventory items based on reorder levels.
 */
export async function getProcurementSuggestions(query, requester) {
  const result = await getLowStockAlerts(query, requester);
  const items = result.inventory || [];
  const suggestions = items.map((item) => {
    const available = item.availableQuantity ?? 0;
    const reorder = item.reorderLevel ?? 0;
    const suggestedOrderQuantity = Math.max(reorder * 2 - available, 1);
    return {
      inventoryId: item._id,
      cluster: item.cluster,
      rawMaterial: item.rawMaterial,
      availableQuantity: available,
      reorderLevel: reorder,
      suggestedOrderQuantity,
      urgency: available <= 0 ? 'CRITICAL' : 'HIGH',
    };
  });
  return { suggestions, pagination: result.pagination };
}

/**
 * Adjusts inventory stock IN or OUT and records an InventoryMovement audit entry.
 */
export async function adjustInventory(inventoryId, payload, requester) {
  validateObjectId(inventoryId, 'inventory ID');

  const { adjustmentType, quantity, reason } = payload;
  const normalizedType = adjustmentType ? String(adjustmentType).trim().toUpperCase() : '';
  if (normalizedType !== 'IN' && normalizedType !== 'OUT') {
    throw new AppError('adjustmentType must be "IN" or "OUT".', 400);
  }
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
    throw new AppError('Adjustment quantity must be a positive number greater than 0.', 400);
  }
  if (!reason || typeof reason !== 'string' || !reason.trim()) {
    throw new AppError('Reason is required for inventory adjustments.', 400);
  }

  const inventory = await Inventory.findById(inventoryId);
  if (!inventory) {
    throw new AppError('Inventory record not found.', 404);
  }

  await assertInventoryAccess(inventory, requester, { write: true });

  const previousQuantity = round4(inventory.quantityOnHand);
  const delta = round4(quantity);
  const newQuantity =
    normalizedType === 'IN'
      ? round4(previousQuantity + delta)
      : round4(previousQuantity - delta);

  if (newQuantity < 0) {
    throw new AppError('Adjustment would result in negative stock.', 400);
  }
  if (newQuantity < inventory.reservedQuantity) {
    throw new AppError(
      `Stock cannot fall below reservedQuantity (${inventory.reservedQuantity}).`,
      400
    );
  }

  const movementType = normalizedType === 'IN' ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT';

  await runWithTransactionFallback(
    async (session) => {
      inventory.quantityOnHand = newQuantity;
      inventory.availableQuantity = round4(newQuantity - inventory.reservedQuantity);
      inventory.lastStockUpdatedAt = new Date();
      inventory.updatedBy = requester._id;
      await inventory.save({ session });

      await InventoryMovement.create(
        [
          {
            cluster: inventory.cluster,
            rawMaterial: inventory.rawMaterial,
            movementType,
            quantity: delta,
            referenceType: 'MANUAL_ADJUSTMENT',
            referenceId: inventory._id,
            previousQuantity,
            newQuantity,
            reason: reason.trim(),
            performedBy: requester._id,
          },
        ],
        { session }
      );
    },
    async () => {
      inventory.quantityOnHand = newQuantity;
      inventory.availableQuantity = round4(newQuantity - inventory.reservedQuantity);
      inventory.lastStockUpdatedAt = new Date();
      inventory.updatedBy = requester._id;
      await inventory.save();

      try {
        await InventoryMovement.create({
          cluster: inventory.cluster,
          rawMaterial: inventory.rawMaterial,
          movementType,
          quantity: delta,
          referenceType: 'MANUAL_ADJUSTMENT',
          referenceId: inventory._id,
          previousQuantity,
          newQuantity,
          reason: reason.trim(),
          performedBy: requester._id,
        });
      } catch (err) {
        inventory.quantityOnHand = previousQuantity;
        inventory.availableQuantity = round4(previousQuantity - inventory.reservedQuantity);
        await inventory.save().catch(() => {});
        throw err;
      }
    }
  );

  return populateInventoryQuery(Inventory.findById(inventory._id));
}

export async function listInventoryMovements(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  const clusterScope = await buildClusterScopeFilter(query.cluster, requester);
  if (clusterScope !== undefined) {
    filter.cluster = clusterScope;
  }
  if (query.rawMaterial) {
    validateObjectId(query.rawMaterial, 'rawMaterial ID');
    filter.rawMaterial = query.rawMaterial;
  }
  if (query.movementType) {
    filter.movementType = String(query.movementType).trim().toUpperCase();
  }

  const [movements, total] = await Promise.all([
    InventoryMovement.find(filter)
      .populate('cluster', 'clusterName clusterCode')
      .populate('rawMaterial', 'materialName materialCode unit')
      .populate('performedBy', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    InventoryMovement.countDocuments(filter),
  ]);

  return {
    movements,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

/**
 * Checks material availability & shortages for an order using its saved materialPlanSnapshot.
 */
export async function checkOrderMaterialAvailability(orderId, requester) {
  validateObjectId(orderId, 'order ID');

  const order = await Order.findById(orderId).populate('cluster', 'clusterName clusterCode');
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertInventoryAccess({ cluster: order.cluster }, requester);

  const requirements = order.materialPlanSnapshot?.requirements;
  if (!requirements || requirements.length === 0) {
    throw new AppError(
      'Order has no saved materialPlanSnapshot. Confirm the order first.',
      400
    );
  }

  const clusterId = order.cluster._id || order.cluster;
  const materials = [];

  for (const reqItem of requirements) {
    const inv = await Inventory.findOne({
      cluster: clusterId,
      rawMaterial: reqItem.rawMaterialId,
    });

    const requiredQuantity = round4(reqItem.totalRequiredQuantity);

    if (!inv) {
      materials.push({
        rawMaterialId: reqItem.rawMaterialId,
        materialName: reqItem.materialName,
        materialCode: reqItem.materialCode,
        unit: reqItem.unit,
        inventoryRecordExists: false,
        quantityOnHand: 0,
        reservedQuantity: 0,
        availableQuantity: 0,
        requiredQuantity,
        shortageQuantity: requiredQuantity,
        stockStatus: 'NOT_AVAILABLE',
      });
      continue;
    }

    const availableQuantity = round4(inv.availableQuantity);
    const shortageQuantity =
      availableQuantity >= requiredQuantity
        ? 0
        : round4(requiredQuantity - availableQuantity);

    materials.push({
      rawMaterialId: reqItem.rawMaterialId,
      materialName: reqItem.materialName,
      materialCode: reqItem.materialCode,
      unit: reqItem.unit,
      inventoryRecordExists: true,
      quantityOnHand: inv.quantityOnHand,
      reservedQuantity: inv.reservedQuantity,
      availableQuantity,
      requiredQuantity,
      shortageQuantity,
      stockStatus: shortageQuantity === 0 ? 'SUFFICIENT' : 'INSUFFICIENT',
    });
  }

  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    cluster: order.cluster,
    materials,
  };
}

/**
 * Summarizes cluster inventory grouped by measurement unit (never adding incompatible units).
 */
export async function getClusterInventorySummary(clusterId, requester) {
  const cluster = await resolveInventoryCluster(clusterId, requester);

  const records = await Inventory.find({ cluster: cluster._id }).populate(
    'rawMaterial',
    'unit'
  );

  const byUnitMap = new Map();
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const rec of records) {
    const unit = rec.rawMaterial?.unit || 'unit';
    if (!byUnitMap.has(unit)) {
      byUnitMap.set(unit, {
        unit,
        totalQuantityOnHand: 0,
        totalReservedQuantity: 0,
        totalAvailableQuantity: 0,
      });
    }
    const bucket = byUnitMap.get(unit);
    bucket.totalQuantityOnHand = round4(bucket.totalQuantityOnHand + rec.quantityOnHand);
    bucket.totalReservedQuantity = round4(bucket.totalReservedQuantity + rec.reservedQuantity);
    bucket.totalAvailableQuantity = round4(bucket.totalAvailableQuantity + rec.availableQuantity);

    if (rec.availableQuantity <= rec.reorderLevel) {
      lowStockCount += 1;
    }
    if (rec.quantityOnHand === 0 || rec.availableQuantity === 0) {
      outOfStockCount += 1;
    }
  }

  return {
    cluster: {
      _id: cluster._id,
      clusterName: cluster.clusterName,
      clusterCode: cluster.clusterCode,
    },
    totalMaterialTypes: records.length,
    lowStockCount,
    outOfStockCount,
    totalsByUnit: Array.from(byUnitMap.values()),
  };
}

/**
 * Reserves available inventory for a CONFIRMED/PROCESSING order using its materialPlanSnapshot.
 * Idempotent: returns existing active reservations if already reserved.
 */
export async function reserveOrderInventory(orderId, requester) {
  validateObjectId(orderId, 'order ID');

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertInventoryAccess({ cluster: order.cluster }, requester, { write: true });

  if (order.status !== 'CONFIRMED' && order.status !== 'PROCESSING') {
    throw new AppError(
      `Inventory can only be reserved for CONFIRMED or PROCESSING orders (current: ${order.status}).`,
      400
    );
  }

  const requirements = order.materialPlanSnapshot?.requirements;
  if (!requirements || requirements.length === 0) {
    throw new AppError('Order has no saved materialPlanSnapshot.', 400);
  }

  const existingActive = await InventoryReservation.find({
    order: order._id,
    status: { $in: ['RESERVED', 'PARTIALLY_RESERVED', 'PARTIALLY_CONSUMED', 'SHORTAGE'] },
  }).populate('rawMaterial', 'materialName materialCode unit');

  if (existingActive.length > 0) {
    return {
      orderId: order._id,
      orderNumber: order.orderNumber,
      idempotentReplay: true,
      reservations: existingActive,
    };
  }

  const executeReservation = async (session = null) => {
    const createdReservations = [];

    for (const reqItem of requirements) {
      const invQuery = Inventory.findOne({
        cluster: order.cluster,
        rawMaterial: reqItem.rawMaterialId,
      });
      if (session) invQuery.session(session);
      const inv = await invQuery;

      const requiredQty = round4(reqItem.totalRequiredQuantity);
      const availableQty = inv ? round4(inv.availableQuantity) : 0;
      const reservedNow = Math.min(requiredQty, availableQty);
      const shortageQty = round4(requiredQty - reservedNow);

      let status = 'SHORTAGE';
      if (reservedNow >= requiredQty) {
        status = 'RESERVED';
      } else if (reservedNow > 0) {
        status = 'PARTIALLY_RESERVED';
      }

      if (inv && reservedNow > 0) {
        const prevReserved = round4(inv.reservedQuantity);
        inv.reservedQuantity = round4(prevReserved + reservedNow);
        inv.availableQuantity = round4(inv.quantityOnHand - inv.reservedQuantity);
        inv.lastStockUpdatedAt = new Date();
        inv.updatedBy = requester._id;
        await inv.save(session ? { session } : undefined);

        await InventoryMovement.create(
          [
            {
              cluster: order.cluster,
              rawMaterial: reqItem.rawMaterialId,
              movementType: 'RESERVATION',
              quantity: reservedNow,
              referenceType: 'ORDER_RESERVATION',
              referenceId: order._id,
              previousQuantity: inv.quantityOnHand,
              newQuantity: inv.quantityOnHand,
              reason: `Reserved for order ${order.orderNumber}`,
              performedBy: requester._id,
            },
          ],
          session ? { session } : undefined
        );
      }

      const [resDoc] = await InventoryReservation.create(
        [
          {
            order: order._id,
            cluster: order.cluster,
            rawMaterial: reqItem.rawMaterialId,
            requiredQuantity: requiredQty,
            reservedQuantity: reservedNow,
            consumedQuantity: 0,
            remainingReservedQuantity: reservedNow,
            shortageQuantity: shortageQty,
            status,
          },
        ],
        session ? { session } : undefined
      );
      createdReservations.push(resDoc);
    }

    return createdReservations;
  };

  const reservations = await runWithTransactionFallback(
    (session) => executeReservation(session),
    () => executeReservation(null)
  );

  const populated = await InventoryReservation.find({
    _id: { $in: reservations.map((r) => r._id) },
  }).populate('rawMaterial', 'materialName materialCode unit');

  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    idempotentReplay: false,
    reservations: populated,
  };
}

/**
 * Releases active reservations for an order back to availableQuantity.
 */
export async function releaseOrderReservations(
  orderId,
  requester,
  { ignoreIfNone = false } = {}
) {
  validateObjectId(orderId, 'order ID');

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertInventoryAccess({ cluster: order.cluster }, requester, { write: true });

  const activeReservations = await InventoryReservation.find({
    order: order._id,
    status: { $in: ['RESERVED', 'PARTIALLY_RESERVED', 'PARTIALLY_CONSUMED', 'SHORTAGE'] },
  });

  if (activeReservations.length === 0) {
    if (ignoreIfNone) {
      return { orderId: order._id, releasedCount: 0, reservations: [] };
    }
    throw new AppError('No active reservations found for this order to release.', 400);
  }

  const executeRelease = async (session = null) => {
    for (const resDoc of activeReservations) {
      const unconsumedRemaining = round4(
        resDoc.remainingReservedQuantity ??
          Math.max(0, resDoc.reservedQuantity - (resDoc.consumedQuantity || 0))
      );

      if (unconsumedRemaining > 0) {
        const invQuery = Inventory.findOne({
          cluster: resDoc.cluster,
          rawMaterial: resDoc.rawMaterial,
        });
        if (session) invQuery.session(session);
        const inv = await invQuery;

        if (inv) {
          const releaseQty = Math.min(unconsumedRemaining, inv.reservedQuantity);
          inv.reservedQuantity = round4(inv.reservedQuantity - releaseQty);
          inv.availableQuantity = round4(inv.quantityOnHand - inv.reservedQuantity);
          inv.lastStockUpdatedAt = new Date();
          inv.updatedBy = requester._id;
          await inv.save(session ? { session } : undefined);

          if (releaseQty > 0) {
            await InventoryMovement.create(
              [
                {
                  cluster: resDoc.cluster,
                  rawMaterial: resDoc.rawMaterial,
                  movementType: 'RELEASE',
                  quantity: releaseQty,
                  referenceType: 'ORDER_RELEASE',
                  referenceId: order._id,
                  previousQuantity: inv.quantityOnHand,
                  newQuantity: inv.quantityOnHand,
                  reason: `Released remaining reservation for order ${order.orderNumber}`,
                  performedBy: requester._id,
                },
              ],
              session ? { session } : undefined
            );
          }
        }
      }

      resDoc.remainingReservedQuantity = 0;
      resDoc.status = 'RELEASED';
      await resDoc.save(session ? { session } : undefined);
    }
  };

  await runWithTransactionFallback(
    (session) => executeRelease(session),
    () => executeRelease(null)
  );

  const updated = await InventoryReservation.find({
    _id: { $in: activeReservations.map((r) => r._id) },
  }).populate('rawMaterial', 'materialName materialCode unit');

  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    releasedCount: updated.length,
    reservations: updated,
  };
}

/**
 * Consumes reserved stock (separate from reservation and confirmation).
 */
export async function consumeOrderReservations(orderId, requester) {
  validateObjectId(orderId, 'order ID');

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  await assertInventoryAccess({ cluster: order.cluster }, requester, { write: true });

  const activeReservations = await InventoryReservation.find({
    order: order._id,
    status: { $in: ['RESERVED', 'PARTIALLY_RESERVED', 'PARTIALLY_CONSUMED'] },
  });

  if (activeReservations.length === 0) {
    throw new AppError('No consumable active reservations found for this order.', 400);
  }

  const executeConsume = async (session = null) => {
    for (const resDoc of activeReservations) {
      const consumeQty = round4(
        resDoc.remainingReservedQuantity ??
          Math.max(0, resDoc.reservedQuantity - (resDoc.consumedQuantity || 0))
      );

      if (consumeQty > 0) {
        const invQuery = Inventory.findOne({
          cluster: resDoc.cluster,
          rawMaterial: resDoc.rawMaterial,
        });
        if (session) invQuery.session(session);
        const inv = await invQuery;

        if (!inv || inv.quantityOnHand < consumeQty) {
          throw new AppError('Insufficient on-hand stock to consume reservation.', 400);
        }

        const prevQty = round4(inv.quantityOnHand);
        inv.quantityOnHand = round4(prevQty - consumeQty);
        inv.reservedQuantity = Math.max(0, round4(inv.reservedQuantity - consumeQty));
        inv.availableQuantity = round4(inv.quantityOnHand - inv.reservedQuantity);
        inv.lastStockUpdatedAt = new Date();
        inv.updatedBy = requester._id;
        await inv.save(session ? { session } : undefined);

        await InventoryMovement.create(
          [
            {
              cluster: resDoc.cluster,
              rawMaterial: resDoc.rawMaterial,
              movementType: 'ISSUE',
              quantity: consumeQty,
              referenceType: 'ORDER_CONSUMPTION',
              referenceId: order._id,
              previousQuantity: prevQty,
              newQuantity: inv.quantityOnHand,
              reason: `Consumed for order ${order.orderNumber}`,
              performedBy: requester._id,
            },
          ],
          session ? { session } : undefined
        );
      }

      resDoc.consumedQuantity = resDoc.reservedQuantity;
      resDoc.remainingReservedQuantity = 0;
      resDoc.status = 'CONSUMED';
      await resDoc.save(session ? { session } : undefined);
    }
  };

  await runWithTransactionFallback(
    (session) => executeConsume(session),
    () => executeConsume(null)
  );

  const updated = await InventoryReservation.find({
    _id: { $in: activeReservations.map((r) => r._id) },
  }).populate('rawMaterial', 'materialName materialCode unit');

  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    consumedCount: updated.length,
    reservations: updated,
  };
}

export async function listOrderReservations(orderId, requester) {
  validateObjectId(orderId, 'order ID');
  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }
  await assertInventoryAccess({ cluster: order.cluster }, requester);

  return InventoryReservation.find({ order: order._id }).populate(
    'rawMaterial',
    'materialName materialCode unit'
  );
}

/**
 * Consumes only the specified ProductionBatch's allocated materials from the order's
 * InventoryReservation, updating Inventory, InventoryReservation, InventoryMovement,
 * and ProductionBatch atomically (with compensating rollback on standalone MongoDB).
 */
export async function consumeBatchMaterials(batchId, requester) {
  validateObjectId(batchId, 'productionBatch ID');

  const initialBatch = await ProductionBatch.findById(batchId);
  if (!initialBatch) {
    throw new AppError('ProductionBatch not found.', 404);
  }

  await assertInventoryAccess({ cluster: initialBatch.cluster }, requester, { write: true });

  if (initialBatch.status === 'CANCELLED') {
    throw new AppError('Cannot consume materials for a CANCELLED batch.', 400);
  }
  if (initialBatch.materialConsumed) {
    throw new AppError(
      `Materials for batch "${initialBatch.batchNumber}" have already been consumed.`,
      409
    );
  }
  if (!initialBatch.materialAllocations || initialBatch.materialAllocations.length === 0) {
    throw new AppError('Batch has no materialAllocations to consume.', 400);
  }

  const executeBatchConsumption = async (session = null) => {
    const claimedBatch = await ProductionBatch.findOneAndUpdate(
      { _id: initialBatch._id, materialConsumed: false },
      {
        $set: {
          materialConsumed: true,
          materialConsumedAt: new Date(),
          materialConsumedBy: requester._id,
          updatedBy: requester._id,
        },
      },
      { returnDocument: 'after', ...(session ? { session } : {}) }
    );

    if (!claimedBatch) {
      throw new AppError(
        `Materials for batch "${initialBatch.batchNumber}" have already been consumed.`,
        409
      );
    }

    const invRollbacks = [];
    const resRollbacks = [];
    const createdMovementIds = [];
    const movements = [];

    try {
      for (const alloc of claimedBatch.materialAllocations) {
        const allocQty = round4(alloc.allocatedQuantity);
        if (allocQty <= 0) continue;

        // Atomic conditional claim on InventoryReservation to prevent concurrent over-consumption
        const resDoc = await InventoryReservation.findOneAndUpdate(
          {
            order: claimedBatch.order,
            rawMaterial: alloc.rawMaterial,
            status: { $in: ['RESERVED', 'PARTIALLY_RESERVED', 'PARTIALLY_CONSUMED'] },
            $expr: {
              $gte: [
                {
                  $ifNull: [
                    '$remainingReservedQuantity',
                    { $subtract: ['$reservedQuantity', { $ifNull: ['$consumedQuantity', 0] }] },
                  ],
                },
                allocQty,
              ],
            },
          },
          [
            {
              $set: {
                consumedQuantity: {
                  $round: [{ $add: [{ $ifNull: ['$consumedQuantity', 0] }, allocQty] }, 4],
                },
                remainingReservedQuantity: {
                  $max: [
                    0,
                    {
                      $round: [
                        {
                          $subtract: [
                            '$reservedQuantity',
                            { $add: [{ $ifNull: ['$consumedQuantity', 0] }, allocQty] },
                          ],
                        },
                        4,
                      ],
                    },
                  ],
                },
              },
            },
            {
              $set: {
                status: {
                  $cond: [
                    { $eq: ['$remainingReservedQuantity', 0] },
                    'CONSUMED',
                    'PARTIALLY_CONSUMED',
                  ],
                },
              },
            },
          ],
          {
            returnDocument: 'after',
            updatePipeline: true,
            ...(session ? { session } : {}),
          }
        );

        if (!resDoc) {
          throw new AppError(
            `Insufficient reserved quantity for rawMaterial "${alloc.rawMaterial}": required ${allocQty}.`,
            400
          );
        }

        resRollbacks.push({
          _id: resDoc._id,
          allocQty,
        });

        // Atomic conditional decrement on Inventory to prevent lost updates across concurrent batches
        const invBefore = await Inventory.findOneAndUpdate(
          {
            cluster: claimedBatch.cluster,
            rawMaterial: alloc.rawMaterial,
            quantityOnHand: { $gte: allocQty },
            reservedQuantity: { $gte: allocQty },
          },
          [
            {
              $set: {
                quantityOnHand: { $round: [{ $subtract: ['$quantityOnHand', allocQty] }, 4] },
                reservedQuantity: {
                  $max: [0, { $round: [{ $subtract: ['$reservedQuantity', allocQty] }, 4] }],
                },
                lastStockUpdatedAt: new Date(),
                updatedBy: requester._id,
              },
            },
            {
              $set: {
                availableQuantity: {
                  $max: [0, { $round: [{ $subtract: ['$quantityOnHand', '$reservedQuantity'] }, 4] }],
                },
              },
            },
          ],
          {
            returnDocument: 'before',
            updatePipeline: true,
            ...(session ? { session } : {}),
          }
        );

        if (!invBefore) {
          throw new AppError(
            `Insufficient inventory balance to consume ${allocQty} for rawMaterial "${alloc.rawMaterial}".`,
            400
          );
        }

        const prevQty = round4(invBefore.quantityOnHand);
        const newQty = round4(prevQty - allocQty);

        invRollbacks.push({
          _id: invBefore._id,
          allocQty,
        });

        alloc.consumedQuantity = allocQty;

        const [mov] = await InventoryMovement.create(
          [
            {
              cluster: claimedBatch.cluster,
              rawMaterial: alloc.rawMaterial,
              movementType: 'ISSUE',
              quantity: allocQty,
              referenceType: 'BATCH_CONSUMPTION',
              referenceId: claimedBatch._id,
              previousQuantity: prevQty,
              newQuantity: newQty,
              reason: `Batch consumption for ${claimedBatch.batchNumber}`,
              performedBy: requester._id,
            },
          ],
          session ? { session } : undefined
        );
        createdMovementIds.push(mov._id);
        movements.push(mov);
      }

      await claimedBatch.save(session ? { session } : undefined);
      return { batch: claimedBatch, movements };
    } catch (error) {
      if (!session) {
        await InventoryMovement.deleteMany({ _id: { $in: createdMovementIds } }).catch(
          () => {}
        );
        for (const r of resRollbacks) {
          await InventoryReservation.findByIdAndUpdate(
            r._id,
            [
              {
                $set: {
                  consumedQuantity: {
                    $max: [0, { $round: [{ $subtract: ['$consumedQuantity', r.allocQty] }, 4] }],
                  },
                },
              },
              {
                $set: {
                  remainingReservedQuantity: {
                    $max: [0, { $round: [{ $subtract: ['$reservedQuantity', '$consumedQuantity'] }, 4] }],
                  },
                },
              },
              {
                $set: {
                  status: {
                    $cond: [
                      { $gt: ['$consumedQuantity', 0] },
                      'PARTIALLY_CONSUMED',
                      'RESERVED',
                    ],
                  },
                },
              },
            ],
            { updatePipeline: true }
          ).catch(() => {});
        }
        for (const i of invRollbacks) {
          await Inventory.findByIdAndUpdate(
            i._id,
            [
              {
                $set: {
                  quantityOnHand: { $round: [{ $add: ['$quantityOnHand', i.allocQty] }, 4] },
                  reservedQuantity: { $round: [{ $add: ['$reservedQuantity', i.allocQty] }, 4] },
                },
              },
              {
                $set: {
                  availableQuantity: {
                    $max: [0, { $round: [{ $subtract: ['$quantityOnHand', '$reservedQuantity'] }, 4] }],
                  },
                },
              },
            ],
            { updatePipeline: true }
          ).catch(() => {});
        }
        await ProductionBatch.findByIdAndUpdate(claimedBatch._id, {
          materialConsumed: false,
          $unset: { materialConsumedAt: 1, materialConsumedBy: 1 },
        }).catch(() => {});
      }
      throw error;
    }
  };

  return runWithTransactionFallback(
    (session) => executeBatchConsumption(session),
    () => executeBatchConsumption(null)
  );
}
