import {
  adjustInventory,
  checkOrderMaterialAvailability,
  consumeOrderReservations,
  createInventory,
  getClusterInventorySummary,
  getInventoryByCluster,
  getInventoryById,
  getLowStockAlerts,
  getProcurementSuggestions,
  listInventory,
  listInventoryMovements,
  listOrderReservations,
  releaseOrderReservations,
  reserveOrderInventory,
} from '../services/inventory.service.js';

export async function createInventoryHandler(req, res) {
  const inventory = await createInventory(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Inventory initialized successfully.',
    data: { inventory },
  });
}

export async function listInventoryHandler(req, res) {
  const result = await listInventory(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getInventoryByIdHandler(req, res) {
  const inventory = await getInventoryById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { inventory } });
}

export async function getInventoryByClusterHandler(req, res) {
  const result = await getInventoryByCluster(req.params.clusterId, req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getClusterInventorySummaryHandler(req, res) {
  const summary = await getClusterInventorySummary(req.params.clusterId, req.user);
  res.status(200).json({ success: true, data: summary });
}

export async function getLowStockAlertsHandler(req, res) {
  const result = await getLowStockAlerts(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getProcurementSuggestionsHandler(req, res) {
  const result = await getProcurementSuggestions(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function adjustInventoryHandler(req, res) {
  const inventory = await adjustInventory(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Inventory adjusted successfully.',
    data: { inventory },
  });
}

export async function listInventoryMovementsHandler(req, res) {
  const result = await listInventoryMovements(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function checkOrderMaterialAvailabilityHandler(req, res) {
  const result = await checkOrderMaterialAvailability(req.params.orderId, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function reserveOrderInventoryHandler(req, res) {
  const result = await reserveOrderInventory(req.params.orderId, req.user);
  res.status(200).json({
    success: true,
    message: result.idempotentReplay
      ? 'Existing order reservations returned.'
      : 'Order inventory reservation processed.',
    data: result,
  });
}

export async function releaseOrderReservationsHandler(req, res) {
  const result = await releaseOrderReservations(req.params.orderId, req.user);
  res.status(200).json({
    success: true,
    message: 'Order reservations released successfully.',
    data: result,
  });
}

export async function consumeOrderReservationsHandler(req, res) {
  const result = await consumeOrderReservations(req.params.orderId, req.user);
  res.status(200).json({
    success: true,
    message: 'Order reservations consumed successfully.',
    data: result,
  });
}

export async function listOrderReservationsHandler(req, res) {
  const reservations = await listOrderReservations(req.params.orderId, req.user);
  res.status(200).json({ success: true, data: { reservations } });
}
