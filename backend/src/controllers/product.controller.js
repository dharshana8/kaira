import {
  createProduct,
  getProductById,
  getProductRecipe,
  listProducts,
  updateProduct,
  updateProductStatus,
  upsertProductRecipe,
} from '../services/product.service.js';

export async function createProductHandler(req, res) {
  const product = await createProduct(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Product created successfully.',
    data: { product },
  });
}

export async function listProductsHandler(req, res) {
  const result = await listProducts(req.query, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getProductByIdHandler(req, res) {
  const product = await getProductById(req.params.id, req.user);
  res.status(200).json({
    success: true,
    data: { product },
  });
}

export async function updateProductHandler(req, res) {
  const product = await updateProduct(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Product updated successfully.',
    data: { product },
  });
}

export async function updateProductStatusHandler(req, res) {
  const product = await updateProductStatus(
    req.params.id,
    req.body?.isActive,
    req.user
  );
  res.status(200).json({
    success: true,
    message: `Product ${product.isActive ? 'activated' : 'deactivated'} successfully.`,
    data: { product },
  });
}

export async function createProductRecipeHandler(req, res) {
  const recipe = await upsertProductRecipe(req.params.id, req.body, req.user);
  res.status(201).json({
    success: true,
    message: `Product recipe v${recipe.version} created successfully.`,
    data: { recipe },
  });
}

export async function updateProductRecipeHandler(req, res) {
  const recipe = await upsertProductRecipe(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: `Product recipe updated to v${recipe.version} (previous versions preserved).`,
    data: { recipe },
  });
}

export async function getProductRecipeHandler(req, res) {
  const result = await getProductRecipe(req.params.id, req.query, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}
