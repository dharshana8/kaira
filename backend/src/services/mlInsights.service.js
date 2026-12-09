import { Artisan } from '../models/artisan.model.js';
import { ArtisanAssignment } from '../models/artisanAssignment.model.js';
import { Inventory } from '../models/inventory.model.js';
import { InventoryMovement } from '../models/inventoryMovement.model.js';
import { InventoryReservation } from '../models/inventoryReservation.model.js';
import { Order } from '../models/order.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { AppError } from '../utils/appError.js';
import { resolveCopilotScope } from './copilot.service.js';

const BUSINESS_ROLES = new Set([
  'SUPER_ADMIN',
  'CLUSTER_MANAGER',
  'FINANCE_MANAGER',
]);
const PLANNING_ROLES = new Set(['SUPER_ADMIN', 'CLUSTER_MANAGER']);
const PRODUCTION_READ_ROLES = new Set([
  'SUPER_ADMIN',
  'CLUSTER_MANAGER',
  'FINANCE_MANAGER',
  'QUALITY_INSPECTOR',
]);
const OPEN_ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'PROCESSING'];
const ACTIVE_ASSIGNMENT_STATUSES = ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'];
const MAX_SOURCE_RECORDS = 500;
const ML_TIMEOUT_MS = 10000;

function idString(value) {
  return value == null ? '' : value.toString();
}

function monthNumber(year, month) {
  return year * 12 + month - 1;
}

function monthFromNumber(value) {
  const year = Math.floor(value / 12);
  const month = (value % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

function fillMonthlyValues(rows, valueField, endMonth) {
  if (rows.length === 0) return [];
  const valuesByMonth = new Map(rows.map((row) => [row._id.month, row[valueField]]));
  const firstMonth = Math.min(
    ...rows.map((row) => {
      const [year, month] = row._id.month.split('-').map(Number);
      return monthNumber(year, month);
    })
  );
  const [endYear, endMonthNumber] = endMonth.split('-').map(Number);
  const finalMonth = monthNumber(endYear, endMonthNumber);
  return Array.from(
    { length: Math.max(0, finalMonth - firstMonth + 1) },
    (_value, offset) => {
      const month = monthFromNumber(firstMonth + offset);
      return { month, value: valuesByMonth.get(month) || 0 };
    }
  );
}

function buildDemandHistory(rows, lastMonth) {
  const products = new Map();
  for (const row of rows) {
    const productId = idString(row._id.productId);
    if (!productId) continue;
    if (!products.has(productId)) {
      products.set(productId, {
        productId,
        productName: row._id.productName || 'Unknown product',
        unit: row._id.unit || 'unit',
        points: [],
      });
    }
    products.get(productId).points.push({
      _id: { month: row._id.month },
      quantity: row.quantity,
    });
  }

  return Array.from(products.values(), (product) => ({
    productId: product.productId,
    productName: product.productName,
    unit: product.unit,
    history: fillMonthlyValues(product.points, 'quantity', lastMonth),
  }));
}

function buildProductionWorkItems(orders, batches, assignments) {
  const batchById = new Map(batches.map((batch) => [idString(batch._id), batch]));
  const batchesByOrderProduct = new Map();
  const assignmentsByBatch = new Map();

  for (const batch of batches) {
    const key = `${idString(batch.order)}:${idString(batch.product)}`;
    if (!batchesByOrderProduct.has(key)) batchesByOrderProduct.set(key, []);
    batchesByOrderProduct.get(key).push(batch);
  }

  for (const assignment of assignments) {
    const batchId = idString(assignment.productionBatch);
    if (!batchById.has(batchId)) continue;
    if (!assignmentsByBatch.has(batchId)) assignmentsByBatch.set(batchId, []);
    assignmentsByBatch.get(batchId).push(assignment);
  }

  const workItems = [];
  for (const order of orders) {
    for (const item of order.orderItems || []) {
      const productId = idString(item.product);
      if (!productId) continue;
      const batchesForItem =
        batchesByOrderProduct.get(`${idString(order._id)}:${productId}`) || [];
      const completedQuantity = batchesForItem.reduce(
        (sum, batch) => sum + (batch.goodQuantity || 0),
        0
      );
      const remainingQuantity = Math.max(
        0,
        Math.round(item.quantity - completedQuantity)
      );
      if (remainingQuantity === 0) continue;

      let assignedRemaining = 0;
      let activeAssignmentCount = 0;
      for (const batch of batchesForItem) {
        for (const assignment of assignmentsByBatch.get(idString(batch._id)) || []) {
          assignedRemaining += Math.max(
            0,
            (assignment.assignedQuantity || 0) -
              (assignment.goodQuantity || 0) -
              (assignment.rejectedQuantity || 0)
          );
          activeAssignmentCount += 1;
        }
      }

      workItems.push({
        itemId: `${idString(order._id)}:${productId}`,
        orderNumber: order.orderNumber,
        productName: item.productName || 'Unknown product',
        priority: order.priority || 'NORMAL',
        status: order.status,
        dueDate: order.expectedDeliveryDate
          ? new Date(order.expectedDeliveryDate).toISOString().slice(0, 10)
          : null,
        plannedQuantity: item.quantity,
        completedQuantity: Math.min(item.quantity, Math.round(completedQuantity)),
        remainingQuantity,
        unassignedQuantity: Math.max(
          0,
          Math.round(remainingQuantity - assignedRemaining)
        ),
        activeAssignmentCount,
      });
    }
  }
  return workItems.slice(0, 500);
}

async function getMarketHistory(clusterIds, historyStart, currentMonth) {
  const clusterMatch = { cluster: { $in: clusterIds } };
  const [demandRows, salesRows] = await Promise.all([
    Order.aggregate([
      {
        $match: {
          ...clusterMatch,
          status: { $nin: ['DRAFT', 'CANCELLED'] },
          orderDate: { $gte: historyStart, $lt: currentMonth },
        },
      },
      { $unwind: '$orderItems' },
      {
        $group: {
          _id: {
            productId: '$orderItems.product',
            productName: '$orderItems.productName',
            unit: '$orderItems.unit',
            month: {
              $dateToString: { format: '%Y-%m', date: '$orderDate', timezone: 'UTC' },
            },
          },
          quantity: { $sum: '$orderItems.quantity' },
        },
      },
      { $sort: { '_id.productId': 1, '_id.month': 1 } },
      { $limit: MAX_SOURCE_RECORDS * 12 },
    ]),
    Order.aggregate([
      {
        $match: {
          ...clusterMatch,
          status: 'COMPLETED',
          orderDate: { $gte: historyStart, $lt: currentMonth },
        },
      },
      {
        $group: {
          _id: {
            month: {
              $dateToString: { format: '%Y-%m', date: '$orderDate', timezone: 'UTC' },
            },
          },
          amount: { $sum: '$grandTotal' },
        },
      },
      { $sort: { '_id.month': 1 } },
    ]),
  ]);

  return {
    demandHistory: buildDemandHistory(demandRows, monthFromNumber(
      monthNumber(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() + 1) - 1
    )),
    salesHistory: fillMonthlyValues(
      salesRows.map((row) => ({ _id: row._id, amount: row.amount })),
      'amount',
      monthFromNumber(
        monthNumber(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() + 1) - 1
      )
    ),
  };
}

async function getInventoryInputs(clusterIds, asOfDate, horizonEnd, includeOrders) {
  const [inventory, usageRows] = await Promise.all([
    Inventory.find({ cluster: { $in: clusterIds } })
      .select(
        'cluster rawMaterial availableQuantity reorderLevel maximumStockLevel'
      )
      .populate('rawMaterial', 'materialName unit')
      .limit(MAX_SOURCE_RECORDS)
      .lean(),
    InventoryMovement.aggregate([
      {
        $match: {
          cluster: { $in: clusterIds },
          movementType: 'ISSUE',
          createdAt: {
            $gte: new Date(asOfDate.getTime() - 90 * 24 * 60 * 60 * 1000),
            $lte: asOfDate,
          },
        },
      },
      {
        $group: {
          _id: {
            rawMaterial: '$rawMaterial',
            day: {
              $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' },
            },
          },
          quantity: { $sum: '$quantity' },
        },
      },
      { $sort: { '_id.day': 1 } },
      { $limit: MAX_SOURCE_RECORDS * 90 },
    ]),
  ]);

  const usageByMaterial = new Map();
  for (const row of usageRows) {
    const rawMaterialId = idString(row._id.rawMaterial);
    if (!usageByMaterial.has(rawMaterialId)) usageByMaterial.set(rawMaterialId, []);
    usageByMaterial.get(rawMaterialId).push({
      day: row._id.day,
      quantity: row.quantity,
    });
  }

  const plannedRequirements = new Map();
  if (includeOrders) {
    const openOrders = await Order.find({
      cluster: { $in: clusterIds },
      status: { $in: OPEN_ORDER_STATUSES },
      expectedDeliveryDate: { $lte: horizonEnd },
    })
      .select('materialPlanSnapshot expectedDeliveryDate')
      .limit(MAX_SOURCE_RECORDS)
      .lean();
    const orderIds = openOrders.map((order) => order._id);
    const reservations = orderIds.length
      ? await InventoryReservation.find({
          cluster: { $in: clusterIds },
          order: { $in: orderIds },
        })
          .select(
            'order rawMaterial requiredQuantity reservedQuantity consumedQuantity remainingReservedQuantity'
          )
          .limit(MAX_SOURCE_RECORDS * 5)
          .lean()
      : [];
    const reservationByOrderMaterial = new Map();
    for (const reservation of reservations) {
      const key = `${idString(reservation.order)}:${idString(reservation.rawMaterial)}`;
      const remainingReserved =
        reservation.remainingReservedQuantity ??
        Math.max(
          0,
          (reservation.reservedQuantity || 0) -
            (reservation.consumedQuantity || 0)
        );
      const existing = reservationByOrderMaterial.get(key) || {
        remainingReserved: 0,
        consumed: 0,
      };
      existing.remainingReserved += remainingReserved;
      existing.consumed += reservation.consumedQuantity || 0;
      reservationByOrderMaterial.set(key, existing);
    }

    for (const order of openOrders) {
      for (const requirement of order.materialPlanSnapshot?.requirements || []) {
        const materialId = idString(requirement.rawMaterialId);
        const total = Number(requirement.totalRequiredQuantity) || 0;
        const reserved = reservationByOrderMaterial.get(
          `${idString(order._id)}:${materialId}`
        ) || { remainingReserved: 0, consumed: 0 };
        const unreserved = Math.max(
          0,
          total - reserved.consumed - reserved.remainingReserved
        );
        plannedRequirements.set(
          materialId,
          (plannedRequirements.get(materialId) || 0) + unreserved
        );
      }
    }
  }

  return inventory.flatMap((record) => {
    if (!record.rawMaterial?._id) return [];
    const materialId = idString(record.rawMaterial._id);
    return [{
      materialId,
      materialName: record.rawMaterial.materialName || 'Unknown material',
      unit: record.rawMaterial.unit || 'unit',
      availableQuantity: record.availableQuantity || 0,
      reorderLevel: record.reorderLevel || 0,
      maximumStockLevel: record.maximumStockLevel ?? null,
      plannedOrderRequirement: plannedRequirements.get(materialId) || 0,
      asOfDate: asOfDate.toISOString().slice(0, 10),
      dailyConsumption: usageByMaterial.get(materialId) || [],
    }];
  });
}

async function getProductionInputs(scope) {
  if (scope.artisanId) {
    const assignments = await ArtisanAssignment.find({
      cluster: { $in: scope.clusterIds },
      artisan: scope.artisanId,
      status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    })
      .select(
        'productionBatch assignedQuantity goodQuantity rejectedQuantity status'
      )
      .limit(MAX_SOURCE_RECORDS)
      .lean();
    const batches = assignments.length
      ? await ProductionBatch.find({
          _id: { $in: assignments.map((assignment) => assignment.productionBatch) },
          cluster: { $in: scope.clusterIds },
        })
          .select(
            'order product status plannedQuantity goodQuantity remainingQuantity scheduledEndDate'
          )
          .populate('order', 'orderNumber priority status expectedDeliveryDate')
          .populate('product', 'productName')
          .limit(MAX_SOURCE_RECORDS)
          .lean()
      : [];
    const batchesById = new Map(batches.map((batch) => [idString(batch._id), batch]));
    return {
      workItems: assignments.flatMap((assignment) => {
        const batch = batchesById.get(idString(assignment.productionBatch));
        if (!batch) return [];
        const remaining = Math.max(
          0,
          (assignment.assignedQuantity || 0) -
            (assignment.goodQuantity || 0) -
            (assignment.rejectedQuantity || 0)
        );
        if (!remaining) return [];
        return [{
          itemId: idString(assignment._id),
          orderNumber: batch.order?.orderNumber || 'Assigned order',
          productName: batch.product?.productName || 'Assigned product',
          priority: batch.order?.priority || 'NORMAL',
          status: batch.status,
          dueDate: batch.order?.expectedDeliveryDate
            ? new Date(batch.order.expectedDeliveryDate).toISOString().slice(0, 10)
            : null,
          plannedQuantity: assignment.assignedQuantity || 0,
          completedQuantity: assignment.goodQuantity || 0,
          remainingQuantity: Math.round(remaining),
          unassignedQuantity: 0,
          activeAssignmentCount: 1,
        }];
      }),
      artisans: [],
    };
  }

  if (!PRODUCTION_READ_ROLES.has(scope.role)) {
    return { workItems: [], artisans: [] };
  }

  const orders = await Order.find({
    cluster: { $in: scope.clusterIds },
    status: { $in: OPEN_ORDER_STATUSES },
  })
    .select(
      'orderNumber priority expectedDeliveryDate status orderItems'
    )
    .sort({ expectedDeliveryDate: 1, createdAt: 1 })
    .limit(MAX_SOURCE_RECORDS)
    .lean();
  const orderIds = orders.map((order) => order._id);
  const batches = orderIds.length
    ? await ProductionBatch.find({
        cluster: { $in: scope.clusterIds },
        order: { $in: orderIds },
        status: { $ne: 'CANCELLED' },
      })
        .select(
          'order product status plannedQuantity goodQuantity remainingQuantity'
        )
        .limit(MAX_SOURCE_RECORDS * 5)
        .lean()
    : [];
  const [assignments, assignmentCounts] = await Promise.all([
    batches.length
      ? ArtisanAssignment.find({
          cluster: { $in: scope.clusterIds },
          productionBatch: { $in: batches.map((batch) => batch._id) },
          status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
        })
          .select(
            'productionBatch artisan assignedQuantity goodQuantity rejectedQuantity status'
          )
          .limit(MAX_SOURCE_RECORDS * 5)
          .lean()
      : [],
    PLANNING_ROLES.has(scope.role)
      ? ArtisanAssignment.aggregate([
          {
            $match: {
              cluster: { $in: scope.clusterIds },
              status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
            },
          },
          { $group: { _id: '$artisan', count: { $sum: 1 } } },
        ])
      : [],
  ]);
  const workItems = buildProductionWorkItems(orders, batches, assignments);

  if (!PLANNING_ROLES.has(scope.role)) {
    return { workItems, artisans: [] };
  }

  const artisans = await Artisan.find({
    cluster: { $in: scope.clusterIds },
    employmentStatus: 'ACTIVE',
  })
    .select('_id user')
    .populate('user', 'name')
    .limit(MAX_SOURCE_RECORDS)
    .lean();
  const assignmentCountByArtisan = new Map(
    assignmentCounts.map((row) => [idString(row._id), row.count])
  );
  return {
    workItems,
    artisans: artisans.map((artisan) => ({
      artisanId: idString(artisan._id),
      name: artisan.user?.name || 'Artisan',
      activeAssignmentCount:
        assignmentCountByArtisan.get(idString(artisan._id)) || 0,
    })),
  };
}

async function callMlService(payload, serviceUrl, fetchFn) {
  const baseUrl = String(serviceUrl || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  let response;
  try {
    response = await fetchFn(`${baseUrl}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(ML_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new AppError('ML insights service timed out. Please try again.', 504);
    }
    throw new AppError('ML insights service is unavailable.', 503);
  }
  if (!response.ok) {
    throw new AppError(
      response.status === 422
        ? 'ML insights service rejected the prepared data.'
        : 'ML insights service could not complete this analysis.',
      response.status === 422 ? 502 : 503
    );
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new AppError('ML insights service returned an invalid response.', 502);
  }
  if (
    !result ||
    typeof result !== 'object' ||
    !result.demandForecast ||
    !result.salesForecast ||
    !result.inventoryPrediction ||
    !result.productionPlan
  ) {
    throw new AppError('ML insights service returned an invalid response.', 502);
  }
  return result;
}

export function parseForecastHorizon(rawValue) {
  if (rawValue === undefined) return 30;
  const horizon = Number(rawValue);
  if (![30, 60, 90].includes(horizon)) {
    throw new AppError('horizonDays must be 30, 60, or 90.', 400);
  }
  return horizon;
}

export async function getMlInsights(
  requester,
  { cluster: requestedCluster, horizonDays: rawHorizonDays } = {},
  { serviceUrl, fetchFn = fetch, now = new Date() } = {}
) {
  const scope = await resolveCopilotScope(requester, requestedCluster);
  const horizonDays = parseForecastHorizon(rawHorizonDays);
  const currentMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const historyStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1)
  );
  const horizonEnd = new Date(now.getTime() + horizonDays * 24 * 60 * 60 * 1000);
  const businessAccess = BUSINESS_ROLES.has(scope.role);
  const includeOrderRequirements = businessAccess;

  const [marketHistory, inventoryItems, production] = await Promise.all([
    businessAccess
      ? getMarketHistory(scope.clusterIds, historyStart, currentMonth)
      : Promise.resolve({ demandHistory: [], salesHistory: [] }),
    getInventoryInputs(
      scope.clusterIds,
      now,
      horizonEnd,
      includeOrderRequirements
    ),
    getProductionInputs(scope),
  ]);

  const request = {
    horizonDays,
    asOfDate: now.toISOString().slice(0, 10),
    demandHistory: marketHistory.demandHistory,
    salesHistory: marketHistory.salesHistory,
    inventoryItems,
    production,
  };
  const result = await callMlService(request, serviceUrl, fetchFn);

  if (!businessAccess) {
    result.demandForecast = null;
    result.salesForecast = null;
  }
  if (!PLANNING_ROLES.has(scope.role)) {
    result.productionPlan.workload = [];
    result.productionPlan.workloadSuggestions = [];
    result.productionPlan.workloadNote = null;
  }

  return {
    ...result,
    scope: { clusterCount: scope.clusterIds.length },
    generatedAt: now.toISOString(),
  };
}
