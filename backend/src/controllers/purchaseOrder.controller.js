import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  createPurchaseOrder,
  getPurchaseOrderById,
  listPurchaseOrders,
  receivePurchaseOrderGoods,
  updatePurchaseOrder,
  updatePurchaseOrderStatus,
} from '../services/purchaseOrder.service.js';

export async function createPurchaseOrderHandler(req, res) {
  const purchaseOrder = await createPurchaseOrder(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Purchase order created successfully.',
    data: { purchaseOrder },
  });
}

export async function listPurchaseOrdersHandler(req, res) {
  const result = await listPurchaseOrders(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getPurchaseOrderByIdHandler(req, res) {
  const purchaseOrder = await getPurchaseOrderById(req.params.id, req.user);
  res.status(200).json({ success: true, data: { purchaseOrder } });
}

export async function updatePurchaseOrderHandler(req, res) {
  const purchaseOrder = await updatePurchaseOrder(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Purchase order updated successfully.',
    data: { purchaseOrder },
  });
}

export async function updatePurchaseOrderStatusHandler(req, res) {
  const purchaseOrder = await updatePurchaseOrderStatus(
    req.params.id,
    req.body?.status,
    req.user
  );
  res.status(200).json({
    success: true,
    message: `Purchase order status updated to ${purchaseOrder.status}.`,
    data: { purchaseOrder },
  });
}

export async function approvePurchaseOrderHandler(req, res) {
  const purchaseOrder = await approvePurchaseOrder(req.params.id, req.user);
  res.status(200).json({
    success: true,
    message: 'Purchase order approved successfully.',
    data: { purchaseOrder },
  });
}

export async function cancelPurchaseOrderHandler(req, res) {
  const reason = req.body?.cancellationReason ?? req.body?.reason;
  const purchaseOrder = await cancelPurchaseOrder(req.params.id, reason, req.user);
  res.status(200).json({
    success: true,
    message: 'Purchase order cancelled successfully.',
    data: { purchaseOrder },
  });
}

export async function receivePurchaseOrderGoodsHandler(req, res) {
  const purchaseOrder = await receivePurchaseOrderGoods(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: `Goods received. Purchase order status is now ${purchaseOrder.status}.`,
    data: { purchaseOrder },
  });
}
