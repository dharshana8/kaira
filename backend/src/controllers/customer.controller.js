import {
  createCustomer,
  getCustomerById,
  getCustomerOrders,
  listCustomers,
  updateCustomer,
  updateCustomerStatus,
} from '../services/customer.service.js';

export async function createCustomerHandler(req, res) {
  const customer = await createCustomer(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Customer created successfully.',
    data: { customer },
  });
}

export async function listCustomersHandler(req, res) {
  const result = await listCustomers(req.query, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getCustomerByIdHandler(req, res) {
  const customer = await getCustomerById(req.params.id, req.user);
  res.status(200).json({
    success: true,
    data: { customer },
  });
}

export async function updateCustomerHandler(req, res) {
  const customer = await updateCustomer(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Customer updated successfully.',
    data: { customer },
  });
}

export async function updateCustomerStatusHandler(req, res) {
  const customer = await updateCustomerStatus(
    req.params.id,
    req.body?.isActive,
    req.user
  );
  res.status(200).json({
    success: true,
    message: `Customer ${customer.isActive ? 'activated' : 'deactivated'} successfully.`,
    data: { customer },
  });
}

export async function getCustomerOrdersHandler(req, res) {
  const result = await getCustomerOrders(req.params.id, req.query, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}
