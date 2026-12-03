import {
  createProductCategory,
  getProductCategoryById,
  listProductCategories,
  updateProductCategory,
  updateProductCategoryStatus,
} from '../services/productCategory.service.js';

export async function createProductCategoryHandler(req, res) {
  const category = await createProductCategory(req.body);
  res.status(201).json({
    success: true,
    message: 'Product category created successfully.',
    data: { category },
  });
}

export async function listProductCategoriesHandler(req, res) {
  const result = await listProductCategories(req.query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getProductCategoryByIdHandler(req, res) {
  const category = await getProductCategoryById(req.params.id);
  res.status(200).json({
    success: true,
    data: { category },
  });
}

export async function updateProductCategoryHandler(req, res) {
  const category = await updateProductCategory(req.params.id, req.body);
  res.status(200).json({
    success: true,
    message: 'Product category updated successfully.',
    data: { category },
  });
}

export async function updateProductCategoryStatusHandler(req, res) {
  const category = await updateProductCategoryStatus(req.params.id, req.body?.isActive);
  res.status(200).json({
    success: true,
    message: `Product category ${category.isActive ? 'activated' : 'deactivated'} successfully.`,
    data: { category },
  });
}
