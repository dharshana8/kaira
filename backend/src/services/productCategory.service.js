import { ProductCategory } from '../models/productCategory.model.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex, parsePagination, validateObjectId } from '../utils/validation.js';

/**
 * Validates parentCategory reference and prevents circular ancestry chains.
 */
async function validateParentCategory(parentId, currentCategoryId = null) {
  if (!parentId) {
    return null;
  }

  validateObjectId(parentId, 'parentCategory ID');

  if (currentCategoryId && parentId.toString() === currentCategoryId.toString()) {
    throw new AppError('A category cannot be its own parent.', 400);
  }

  const parent = await ProductCategory.findById(parentId);
  if (!parent) {
    throw new AppError('Parent category not found.', 404);
  }

  if (currentCategoryId) {
    const visited = new Set([currentCategoryId.toString()]);
    let cursor = parent;
    while (cursor) {
      const cursorId = cursor._id.toString();
      if (visited.has(cursorId)) {
        throw new AppError('Circular parent category relationship is not allowed.', 400);
      }
      visited.add(cursorId);
      cursor = cursor.parentCategory
        ? await ProductCategory.findById(cursor.parentCategory)
        : null;
    }
  }

  return parent._id;
}

export async function createProductCategory(payload) {
  const { categoryName, categoryCode, description, parentCategory } = payload;

  if (!categoryName || typeof categoryName !== 'string' || !categoryName.trim()) {
    throw new AppError('Category name is required.', 400);
  }
  if (!categoryCode || typeof categoryCode !== 'string' || !categoryCode.trim()) {
    throw new AppError('Category code is required.', 400);
  }

  const normalizedCode = categoryCode.trim().toUpperCase();
  const existing = await ProductCategory.findOne({ categoryCode: normalizedCode });
  if (existing) {
    throw new AppError(`Category with code "${normalizedCode}" already exists.`, 409);
  }

  const resolvedParent = await validateParentCategory(parentCategory);

  const category = await ProductCategory.create({
    categoryName: categoryName.trim(),
    categoryCode: normalizedCode,
    description: description ? String(description).trim() : undefined,
    parentCategory: resolvedParent,
  });

  return category.populate('parentCategory', 'categoryName categoryCode');
}

const DEFAULT_STARTER_CATEGORIES = [
  { categoryName: 'Handloom Sarees', categoryCode: 'CAT-SAREE', description: 'Woven sarees and traditional drapes' },
  { categoryName: 'Natural Dye Textiles', categoryCode: 'CAT-TEXTILE', description: 'Naturally dyed fabrics and garments' },
  { categoryName: 'Pottery & Terracotta', categoryCode: 'CAT-POTTERY', description: 'Handcrafted clay and terracotta items' },
  { categoryName: 'Bamboo & Cane', categoryCode: 'CAT-BAMBOO', description: 'Woven bamboo and cane products' },
  { categoryName: 'Artisan Crafts', categoryCode: 'CAT-CRAFT', description: 'General handcrafted artisan goods' },
];

export async function listProductCategories(query) {
  const { page, limit, skip } = parsePagination(query);

  if (process.env.NODE_ENV !== 'test' && (await ProductCategory.estimatedDocumentCount()) === 0) {
    await ProductCategory.insertMany(DEFAULT_STARTER_CATEGORIES, { ordered: false }).catch(() => {});
  }

  const filter = {};

  if (query.parentCategory) {
    validateObjectId(query.parentCategory, 'parentCategory ID');
    filter.parentCategory = query.parentCategory;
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
    filter.$or = [{ categoryName: regex }, { categoryCode: regex }];
  }

  const [categories, total] = await Promise.all([
    ProductCategory.find(filter)
      .populate('parentCategory', 'categoryName categoryCode')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    ProductCategory.countDocuments(filter),
  ]);

  return {
    categories,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export async function getProductCategoryById(categoryId) {
  validateObjectId(categoryId, 'category ID');

  const category = await ProductCategory.findById(categoryId).populate(
    'parentCategory',
    'categoryName categoryCode'
  );
  if (!category) {
    throw new AppError('Product category not found.', 404);
  }
  return category;
}

export async function updateProductCategory(categoryId, payload) {
  validateObjectId(categoryId, 'category ID');

  const category = await ProductCategory.findById(categoryId);
  if (!category) {
    throw new AppError('Product category not found.', 404);
  }

  if (payload.categoryName !== undefined) {
    category.categoryName = String(payload.categoryName).trim();
  }
  if (payload.description !== undefined) {
    category.description = String(payload.description).trim();
  }
  if (payload.categoryCode !== undefined) {
    const normalizedCode = String(payload.categoryCode).trim().toUpperCase();
    const duplicate = await ProductCategory.findOne({
      categoryCode: normalizedCode,
      _id: { $ne: category._id },
    });
    if (duplicate) {
      throw new AppError(`Category with code "${normalizedCode}" already exists.`, 409);
    }
    category.categoryCode = normalizedCode;
  }
  if (payload.parentCategory !== undefined) {
    category.parentCategory = await validateParentCategory(
      payload.parentCategory,
      category._id
    );
  }

  await category.save();
  return category.populate('parentCategory', 'categoryName categoryCode');
}

export async function updateProductCategoryStatus(categoryId, isActive) {
  validateObjectId(categoryId, 'category ID');

  if (typeof isActive !== 'boolean') {
    throw new AppError('isActive must be a boolean value.', 400);
  }

  const category = await ProductCategory.findByIdAndUpdate(
    categoryId,
    { isActive },
    { new: true, runValidators: true }
  ).populate('parentCategory', 'categoryName categoryCode');

  if (!category) {
    throw new AppError('Product category not found.', 404);
  }

  return category;
}
