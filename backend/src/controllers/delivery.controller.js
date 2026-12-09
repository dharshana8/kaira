import {
  assignDeliveryDetails,
  confirmDelivered,
  createDelivery,
  dispatchDelivery,
  failDelivery,
  getDelivery,
  getDeliveryHistory,
  listDeliveries,
  rescheduleDelivery,
  updateDeliveryStatus,
} from '../services/delivery.service.js';

export async function createDeliveryHandler(req, res) {
  const delivery = await createDelivery(req.body, req.user);
  res.status(201).json({ success: true, message: 'Delivery record created.', data: { delivery } });
}

export async function listDeliveriesHandler(req, res) {
  const result = await listDeliveries(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function getDeliveryHandler(req, res) {
  const delivery = await getDelivery(req.params.id, req.user);
  res.status(200).json({ success: true, data: { delivery } });
}

export async function assignDetailsHandler(req, res) {
  const delivery = await assignDeliveryDetails(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Delivery details updated.', data: { delivery } });
}

export async function dispatchHandler(req, res) {
  const delivery = await dispatchDelivery(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Delivery dispatched.', data: { delivery } });
}

export async function statusHandler(req, res) {
  const delivery = await updateDeliveryStatus(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Delivery status updated.', data: { delivery } });
}

export async function deliveredHandler(req, res) {
  const delivery = await confirmDelivered(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Delivery confirmed.', data: { delivery } });
}

export async function failedHandler(req, res) {
  const delivery = await failDelivery(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Delivery marked failed.', data: { delivery } });
}

export async function rescheduleHandler(req, res) {
  const delivery = await rescheduleDelivery(req.params.id, req.body, req.user);
  res.status(200).json({ success: true, message: 'Delivery rescheduled.', data: { delivery } });
}

export async function historyHandler(req, res) {
  const result = await getDeliveryHistory(req.params.id, req.user);
  res.status(200).json({ success: true, data: result });
}
