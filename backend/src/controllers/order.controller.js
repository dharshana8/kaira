import {
  cancelOrder,
  createOrder,
  getOrderById,
  getOrderMaterialRequirements,
  listOrders,
  updateOrder,
  updateOrderStatus,
} from '../services/order.service.js';

export async function createOrderHandler(req, res) {
  const order = await createOrder(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Order created successfully.',
    data: { order },
  });
}

export async function listOrdersHandler(req, res) {
  const result = await listOrders(req.query, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getOrderByIdHandler(req, res) {
  const order = await getOrderById(req.params.id, req.user);
  res.status(200).json({
    success: true,
    data: { order },
  });
}

export async function updateOrderHandler(req, res) {
  const order = await updateOrder(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Order updated successfully.',
    data: { order },
  });
}

export async function updateOrderStatusHandler(req, res) {
  const order = await updateOrderStatus(req.params.id, req.body?.status, req.user);
  res.status(200).json({
    success: true,
    message: `Order status updated to ${order.status}.`,
    data: { order },
  });
}

export async function cancelOrderHandler(req, res) {
  const cancellationReason = req.body?.cancellationReason ?? req.body?.reason;
  const order = await cancelOrder(req.params.id, cancellationReason, req.user);
  res.status(200).json({
    success: true,
    message: 'Order cancelled successfully.',
    data: { order },
  });
}

export async function getOrderMaterialRequirementsHandler(req, res) {
  const result = await getOrderMaterialRequirements(req.params.id, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}
