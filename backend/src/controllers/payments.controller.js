import {
  approvePayment,
  bulkGeneratePayments,
  cancelPayment,
  calculateAndCreatePayment,
  createWageRate,
  exportPaymentsCsv,
  getPaymentSummary,
  listPayments,
  listWageRates,
  markPaymentPaid,
} from '../services/payments.service.js';

export async function createWageRateHandler(req, res) {
  const rate = await createWageRate(req.body, req.user);
  res.status(201).json({ success: true, message: 'Wage rate created.', data: { rate } });
}

export async function listWageRatesHandler(req, res) {
  const result = await listWageRates(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function calculatePaymentHandler(req, res) {
  const payment = await calculateAndCreatePayment(req.body, req.user);
  res.status(201).json({ success: true, message: 'Payment record created.', data: { payment } });
}

export async function bulkGeneratePaymentsHandler(req, res) {
  const result = await bulkGeneratePayments(req.body, req.user);
  res.status(result.failed ? 207 : 201).json({
    success: true,
    message: `${result.created} payment(s) created; ${result.failed} failed.`,
    data: result,
  });
}

export async function exportPaymentsCsvHandler(req, res) {
  const csv = await exportPaymentsCsv(req.query, req.user);
  res
    .status(200)
    .type('text/csv')
    .set('Content-Disposition', 'attachment; filename="kaira-payroll.csv"')
    .send(csv);
}

export async function listPaymentsHandler(req, res) {
  const result = await listPayments(req.query, req.user);
  res.status(200).json({ success: true, data: result });
}

export async function approvePaymentHandler(req, res) {
  const payment = await approvePayment(req.params.id, req.user);
  res.status(200).json({ success: true, message: 'Payment approved.', data: { payment } });
}

export async function markPaidHandler(req, res) {
  const payment = await markPaymentPaid(req.params.id, req.user);
  res.status(200).json({ success: true, message: 'Payment marked as paid.', data: { payment } });
}

export async function cancelPaymentHandler(req, res) {
  const payment = await cancelPayment(req.params.id, req.user);
  res.status(200).json({ success: true, message: 'Payment cancelled.', data: { payment } });
}

export async function getPaymentSummaryHandler(req, res) {
  const summary = await getPaymentSummary(req.query, req.user);
  res.status(200).json({ success: true, data: summary });
}
