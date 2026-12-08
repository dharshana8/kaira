import express from 'express';
import cors from 'cors';
import healthRoutes from './routes/health.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import clusterRoutes from './routes/cluster.routes.js';
import artisanRoutes from './routes/artisan.routes.js';
import customerRoutes from './routes/customer.routes.js';
import productCategoryRoutes from './routes/productCategory.routes.js';
import rawMaterialRoutes from './routes/rawMaterial.routes.js';
import productRoutes from './routes/product.routes.js';
import orderRoutes from './routes/order.routes.js';
import inventoryRoutes from './routes/inventory.routes.js';
import supplierRoutes from './routes/supplier.routes.js';
import purchaseOrderRoutes from './routes/purchaseOrder.routes.js';
import productionRoutes from './routes/production.routes.js';
import attendanceRoutes from './routes/attendance.routes.js';
import qualityControlRoutes from './routes/qualityControl.routes.js';
import paymentsRoutes from './routes/payments.routes.js';
import deliveryEligibilityRoutes from './routes/deliveryEligibility.routes.js';
import voiceRoutes from './routes/voice.routes.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';

/**
 * Creates and configures the Express application.
 *
 * @param {object} [options]
 * @param {string | string[]} [options.corsOrigin='*'] - Allowed CORS origin(s).
 * @param {string} [options.jwtSecret] - Secret key for signing/verifying JWTs.
 * @param {string} [options.jwtExpiresIn='1d'] - JWT expiration duration.
 * @param {number} [options.loginRateLimitMax] - Optional override for login rate limit max requests.
 * @param {string} [options.googleClientId] - Google OAuth 2.0 Client ID.
 * @param {string} [options.googleClientSecret] - Google OAuth 2.0 Client Secret.
 * @param {string} [options.googleRedirectUri] - Google OAuth 2.0 Redirect URI.
 * @param {string[]} [options.googleAllowedDomains] - Optional allowed Google email domains.
 * @param {Function} [options.verifyGoogleFn] - Optional Google verifier override for tests.
 * @returns {import('express').Express}
 */
export function createApp({
  corsOrigin = '*',
  jwtSecret,
  jwtExpiresIn = '1d',
  loginRateLimitMax,
  googleClientId,
  googleClientSecret,
  googleRedirectUri,
  googleAllowedDomains,
  verifyGoogleFn,
} = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('jwtSecret', jwtSecret || process.env.JWT_SECRET);
  app.set('jwtExpiresIn', jwtExpiresIn || process.env.JWT_EXPIRES_IN || '1d');
  app.set('googleClientId', googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? '');
  app.set('googleClientSecret', googleClientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? '');
  app.set('googleRedirectUri', googleRedirectUri ?? process.env.GOOGLE_REDIRECT_URI ?? '');
  if (googleAllowedDomains) {
    app.set('googleAllowedDomains', googleAllowedDomains);
  }

  app.use(
    cors({
      origin: corsOrigin,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', healthRoutes);
  app.use('/api/auth', createAuthRouter({ loginRateLimitMax, verifyGoogleFn }));
  app.use('/api/clusters', clusterRoutes);
  app.use('/api/artisans', artisanRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/product-categories', productCategoryRoutes);
  app.use('/api/raw-materials', rawMaterialRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/inventory', inventoryRoutes);
  app.use('/api/suppliers', supplierRoutes);
  app.use('/api/purchase-orders', purchaseOrderRoutes);
  app.use('/api/production', productionRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/quality-control', qualityControlRoutes);
  app.use('/api/payments', paymentsRoutes);
  app.use('/api/delivery-eligibility', deliveryEligibilityRoutes);
  app.use('/api/voice', voiceRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
