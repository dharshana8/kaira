import { Router } from 'express';
import {
  createProductHandler,
  createProductRecipeHandler,
  getProductByIdHandler,
  getProductRecipeHandler,
  listProductsHandler,
  updateProductHandler,
  updateProductRecipeHandler,
  updateProductStatusHandler,
} from '../controllers/product.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createProductHandler);
router.get(
  '/',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'QUALITY_INSPECTOR',
    'FINANCE_MANAGER'
  ),
  listProductsHandler
);
router.get(
  '/:id',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'QUALITY_INSPECTOR',
    'FINANCE_MANAGER'
  ),
  getProductByIdHandler
);
router.put('/:id', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), updateProductHandler);
router.patch(
  '/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateProductStatusHandler
);

router.post(
  '/:id/recipe',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  createProductRecipeHandler
);
router.get(
  '/:id/recipe',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'QUALITY_INSPECTOR',
    'FINANCE_MANAGER'
  ),
  getProductRecipeHandler
);
router.put(
  '/:id/recipe',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateProductRecipeHandler
);

export default router;
