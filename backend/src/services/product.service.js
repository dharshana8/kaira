import { Artisan } from '../models/artisan.model.js';
import { Cluster } from '../models/cluster.model.js';
import { Product } from '../models/product.model.js';
import { ProductCategory } from '../models/productCategory.model.js';
import { ProductRecipe } from '../models/productRecipe.model.js';
import { MEASUREMENT_UNITS, RawMaterial } from '../models/rawMaterial.model.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';
import { assertClusterAccess } from './cluster.service.js';

async function validateCategoryRefs(categoryId, subCategoryId) {
  validateObjectId(categoryId, 'category ID');
  const category = await ProductCategory.findById(categoryId);
  if (!category) {
    throw new AppError('Product category not found.', 404);
  }
  if (!category.isActive) {
    throw new AppError('Assigned product category is inactive.', 400);
  }

  if (subCategoryId) {
    validateObjectId(subCategoryId, 'subCategory ID');
    const subCategory = await ProductCategory.findById(subCategoryId);
    if (!subCategory) {
      throw new AppError('Product subCategory not found.', 404);
    }
    if (!subCategory.isActive) {
      throw new AppError('Assigned product subCategory is inactive.', 400);
    }
  }
}

async function resolveProductCluster(requestedClusterId, requester) {
  if (requester.role === 'SUPER_ADMIN') {
    if (!requestedClusterId) {
      return undefined;
    }
    validateObjectId(requestedClusterId, 'cluster ID');
    const cluster = await Cluster.findById(requestedClusterId);
    if (!cluster) {
      throw new AppError('Assigned cluster not found.', 404);
    }
    if (!cluster.isActive) {
      throw new AppError('Cannot assign product to an inactive cluster.', 400);
    }
    return cluster._id;
  }

  if (requester.role === 'CLUSTER_MANAGER') {
    if (requestedClusterId) {
      validateObjectId(requestedClusterId, 'cluster ID');
      const cluster = await Cluster.findById(requestedClusterId);
      if (!cluster) {
        throw new AppError('Assigned cluster not found.', 404);
      }
      assertClusterAccess(cluster, requester);
      if (!cluster.isActive) {
        throw new AppError('Cannot assign product to an inactive cluster.', 400);
      }
      return cluster._id;
    }

    const managedClusters = await Cluster.find({
      manager: requester._id,
      isActive: true,
    }).select('_id');

    if (managedClusters.length === 0) {
      throw new AppError('No active cluster is assigned to this manager.', 403);
    }
    if (managedClusters.length > 1) {
      throw new AppError(
        'Multiple clusters assigned. Specify which managed cluster to use.',
        400
      );
    }
    return managedClusters[0]._id;
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

async function assertProductAccess(product, requester, { write = false } = {}) {
  if (requester.role === 'SUPER_ADMIN') {
    return;
  }

  if (
    !write &&
    (requester.role === 'QUALITY_INSPECTOR' || requester.role === 'FINANCE_MANAGER')
  ) {
    return;
  }

  if (requester.role === 'CLUSTER_MANAGER') {
    if (!product.cluster) {
      throw new AppError(
        'Access denied. This product is not assigned to your cluster.',
        403
      );
    }
    const clusterId = product.cluster?._id ? product.cluster._id : product.cluster;
    const cluster = await Cluster.findById(clusterId);
    if (cluster && cluster.manager.toString() === requester._id.toString()) {
      return;
    }
    throw new AppError(
      'Access denied. You cannot access or modify products from another cluster.',
      403
    );
  }

  if (!write && requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('cluster');
    if (
      artisan &&
      product.cluster &&
      (product.cluster._id || product.cluster).toString() === artisan.cluster.toString()
    ) {
      return;
    }
    throw new AppError(
      'Access denied. You can only view products assigned to your cluster.',
      403
    );
  }

  throw new AppError('Access denied. Insufficient permissions.', 403);
}

function populateProductQuery(query) {
  return query
    .populate('category', 'categoryName categoryCode')
    .populate('subCategory', 'categoryName categoryCode')
    .populate('cluster', 'clusterName clusterCode village district state')
    .populate('createdBy', 'name email role');
}

export async function createProduct(payload, requester) {
  const {
    productName,
    productCode,
    description,
    category,
    subCategory,
    specifications,
    dimensions,
    weight,
    unit,
    basePrice,
    sellingPrice,
    productImages,
    productionTime,
    cluster,
  } = payload;

  if (!productName || typeof productName !== 'string' || !productName.trim()) {
    throw new AppError('Product name is required.', 400);
  }
  if (!productCode || typeof productCode !== 'string' || !productCode.trim()) {
    throw new AppError('Product code is required.', 400);
  }
  if (!category) {
    throw new AppError('Product category is required.', 400);
  }
  if (typeof basePrice !== 'number' || basePrice < 0) {
    throw new AppError('Valid non-negative basePrice is required.', 400);
  }
  if (typeof sellingPrice !== 'number' || sellingPrice < 0) {
    throw new AppError('Valid non-negative sellingPrice is required.', 400);
  }

  const normalizedCode = productCode.trim().toUpperCase();
  const existing = await Product.findOne({ productCode: normalizedCode });
  if (existing) {
    throw new AppError(`Product with code "${normalizedCode}" already exists.`, 409);
  }

  await validateCategoryRefs(category, subCategory);
  const resolvedClusterId = await resolveProductCluster(cluster, requester);

  const product = await Product.create({
    productName: productName.trim(),
    productCode: normalizedCode,
    description: description ? String(description).trim() : undefined,
    category,
    subCategory: subCategory || undefined,
    specifications,
    dimensions,
    weight,
    unit: unit || 'piece',
    basePrice,
    sellingPrice,
    productImages,
    productionTime,
    cluster: resolvedClusterId,
    createdBy: requester._id,
  });

  return populateProductQuery(Product.findById(product._id));
}

export async function listProducts(query, requester) {
  const { page, limit, skip } = parsePagination(query);
  const filter = {};

  if (requester.role === 'CLUSTER_MANAGER') {
    const managedClusters = await Cluster.find({ manager: requester._id }).select('_id');
    const managedIds = managedClusters.map((c) => c._id.toString());

    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      if (!managedIds.includes(String(query.cluster))) {
        throw new AppError(
          'Access denied. You cannot list products from another cluster.',
          403
        );
      }
      filter.cluster = query.cluster;
    } else {
      filter.cluster = { $in: managedClusters.map((c) => c._id) };
    }
  } else if (requester.role === 'ARTISAN') {
    const artisan = await Artisan.findOne({ user: requester._id }).select('cluster');
    if (!artisan) {
      return {
        products: [],
        pagination: { page, limit, total: 0, totalPages: 1 },
      };
    }
    filter.cluster = artisan.cluster;
  } else if (
    requester.role === 'SUPER_ADMIN' ||
    requester.role === 'QUALITY_INSPECTOR' ||
    requester.role === 'FINANCE_MANAGER'
  ) {
    if (query.cluster) {
      validateObjectId(query.cluster, 'cluster ID');
      filter.cluster = query.cluster;
    }
  } else {
    throw new AppError('Access denied. Insufficient permissions.', 403);
  }

  if (query.category) {
    validateObjectId(query.category, 'category ID');
    filter.category = query.category;
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.sellingPrice = {};
    if (query.minPrice !== undefined && query.minPrice !== '') {
      const minPrice = Number(query.minPrice);
      if (Number.isNaN(minPrice) || minPrice < 0) {
        throw new AppError('minPrice must be a non-negative number.', 400);
      }
      filter.sellingPrice.$gte = minPrice;
    }
    if (query.maxPrice !== undefined && query.maxPrice !== '') {
      const maxPrice = Number(query.maxPrice);
      if (Number.isNaN(maxPrice) || maxPrice < 0) {
        throw new AppError('maxPrice must be a non-negative number.', 400);
      }
      filter.sellingPrice.$lte = maxPrice;
    }
  }

  if (query.isActive !== undefined) {
    if (query.isActive === 'true' || query.isActive === true) {
      filter.isActive = true;
    } else if (query.isActive === 'false' || query.isActive === false) {
      filter.isActive = false;
    }
  }

  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [{ productName: regex }, { productCode: regex }];
  }

  const [products, total] = await Promise.all([
    populateProductQuery(
      Product.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
    ),
    Product.countDocuments(filter),
  ]);

  return {
    products,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export async function getProductById(productId, requester) {
  validateObjectId(productId, 'product ID');

  const product = await populateProductQuery(Product.findById(productId));
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  await assertProductAccess(product, requester);
  return product;
}

export async function updateProduct(productId, payload, requester) {
  validateObjectId(productId, 'product ID');

  const product = await Product.findById(productId);
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  await assertProductAccess(product, requester, { write: true });

  if (payload.category !== undefined || payload.subCategory !== undefined) {
    const normalizedSubCategory =
      payload.subCategory === '' || payload.subCategory === null
        ? undefined
        : payload.subCategory;
    await validateCategoryRefs(
      payload.category ?? product.category.toString(),
      normalizedSubCategory
    );
  }

  if (payload.productCode !== undefined) {
    const normalizedCode = String(payload.productCode).trim().toUpperCase();
    const duplicate = await Product.findOne({
      productCode: normalizedCode,
      _id: { $ne: product._id },
    });
    if (duplicate) {
      throw new AppError(`Product with code "${normalizedCode}" already exists.`, 409);
    }
    product.productCode = normalizedCode;
  }

  if (payload.cluster !== undefined && payload.cluster.toString() !== product.cluster?.toString()) {
    product.cluster = await resolveProductCluster(payload.cluster, requester);
  }

  const allowedFields = [
    'productName',
    'description',
    'category',
    'subCategory',
    'specifications',
    'dimensions',
    'weight',
    'unit',
    'basePrice',
    'sellingPrice',
    'productImages',
    'productionTime',
  ];

  for (const field of allowedFields) {
    if (payload[field] !== undefined) {
      if (field === 'subCategory' && (payload[field] === '' || payload[field] === null)) {
        product.subCategory = undefined;
      } else {
        product[field] = payload[field];
      }
    }
  }

  await product.save();
  return populateProductQuery(Product.findById(product._id));
}

export async function updateProductStatus(productId, isActive, requester) {
  validateObjectId(productId, 'product ID');

  if (typeof isActive !== 'boolean') {
    throw new AppError('isActive must be a boolean value.', 400);
  }

  const product = await Product.findById(productId);
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  await assertProductAccess(product, requester, { write: true });

  product.isActive = isActive;
  await product.save();

  return populateProductQuery(Product.findById(product._id));
}

/**
 * Validates recipe material items and ensures referenced raw materials exist and are active.
 */
async function validateRecipeMaterials(materials) {
  if (!Array.isArray(materials) || materials.length === 0) {
    throw new AppError('Recipe materials must be a non-empty array.', 400);
  }

  const seenMaterialIds = new Set();
  const normalizedItems = [];

  for (const item of materials) {
    if (!item || typeof item !== 'object') {
      throw new AppError('Each recipe material entry must be an object.', 400);
    }

    validateObjectId(item.rawMaterial, 'rawMaterial ID');
    const rawId = item.rawMaterial.toString();
    if (seenMaterialIds.has(rawId)) {
      throw new AppError('Duplicate rawMaterial entries are not allowed in a recipe.', 400);
    }
    seenMaterialIds.add(rawId);

    if (
      typeof item.quantityRequired !== 'number' ||
      !Number.isFinite(item.quantityRequired) ||
      item.quantityRequired <= 0
    ) {
      throw new AppError(
        'quantityRequired must be a positive number greater than 0.',
        400
      );
    }

    const normalizedUnit = item.unit ? String(item.unit).trim().toLowerCase() : '';
    if (!MEASUREMENT_UNITS.includes(normalizedUnit)) {
      throw new AppError(
        `Invalid unit "${item.unit}". Allowed units: ${MEASUREMENT_UNITS.join(', ')}.`,
        400
      );
    }

    const wastage = item.wastagePercentage ?? 0;
    if (typeof wastage !== 'number' || !Number.isFinite(wastage) || wastage < 0 || wastage > 100) {
      throw new AppError('wastagePercentage must be between 0 and 100.', 400);
    }

    const rawMaterialDoc = await RawMaterial.findById(rawId);
    if (!rawMaterialDoc) {
      throw new AppError(`Referenced raw material "${rawId}" not found.`, 404);
    }
    if (!rawMaterialDoc.isActive) {
      throw new AppError(
        `Referenced raw material "${rawMaterialDoc.materialName}" is inactive.`,
        400
      );
    }

    normalizedItems.push({
      rawMaterial: rawMaterialDoc._id,
      quantityRequired: item.quantityRequired,
      unit: normalizedUnit,
      wastagePercentage: wastage,
    });
  }

  return normalizedItems;
}

/**
 * Creates a new versioned ProductRecipe (deactivating prior active versions while preserving history).
 */
export async function upsertProductRecipe(productId, payload, requester) {
  validateObjectId(productId, 'product ID');

  const product = await Product.findById(productId);
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  await assertProductAccess(product, requester, { write: true });

  const normalizedMaterials = await validateRecipeMaterials(payload?.materials);

  const latestRecipe = await ProductRecipe.findOne({ product: product._id })
    .sort({ version: -1 })
    .select('version');

  const nextVersion = latestRecipe ? latestRecipe.version + 1 : 1;

  await ProductRecipe.updateMany(
    { product: product._id, isActive: true },
    { $set: { isActive: false } }
  );

  const recipe = await ProductRecipe.create({
    product: product._id,
    version: nextVersion,
    materials: normalizedMaterials,
    isActive: true,
    createdBy: requester._id,
  });

  product.materials = [recipe._id];
  await product.save();

  return ProductRecipe.findById(recipe._id)
    .populate('product', 'productName productCode')
    .populate('materials.rawMaterial', 'materialName materialCode unit')
    .populate('createdBy', 'name email role');
}

/**
 * Retrieves the active recipe for a product (and optionally full version history).
 */
export async function getProductRecipe(productId, query, requester) {
  validateObjectId(productId, 'product ID');

  const product = await Product.findById(productId);
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  await assertProductAccess(product, requester);

  const activeRecipe = await ProductRecipe.findOne({
    product: product._id,
    isActive: true,
  })
    .populate('product', 'productName productCode')
    .populate('materials.rawMaterial', 'materialName materialCode unit')
    .populate('createdBy', 'name email role');

  if (!activeRecipe) {
    throw new AppError('No active recipe found for this product.', 404);
  }

  if (query.includeHistory === 'true') {
    const history = await ProductRecipe.find({ product: product._id })
      .sort({ version: -1 })
      .populate('materials.rawMaterial', 'materialName materialCode unit')
      .populate('createdBy', 'name email role');
    return { activeRecipe, history };
  }

  return { activeRecipe };
}
