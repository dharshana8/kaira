import { Router } from 'express';
import {
  createProductCategoryHandler,
  getProductCategoryByIdHandler,
  listProductCategoriesHandler,
  updateProductCategoryHandler,
  updateProductCategoryStatusHandler,
} from '../controllers/productCategory.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorizeRoles('SUPER_ADMIN'), createProductCategoryHandler);
router.get('/', listProductCategoriesHandler);
router.get('/:id', getProductCategoryByIdHandler);
router.put('/:id', authorizeRoles('SUPER_ADMIN'), updateProductCategoryHandler);
router.patch(
  '/:id/status',
  authorizeRoles('SUPER_ADMIN'),
  updateProductCategoryStatusHandler
);

export default router;
