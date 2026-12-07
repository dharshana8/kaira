import {
  getOrderDeliveryEligibility,
  listOrdersWithDeliveryEligibility,
} from '../services/deliveryEligibility.service.js';

export async function getOrderDeliveryEligibilityHandler(req, res) {
  const result = await getOrderDeliveryEligibility(req.params.orderId, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function listOrdersWithDeliveryEligibilityHandler(req, res) {
  const result = await listOrdersWithDeliveryEligibility(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}
