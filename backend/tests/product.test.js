import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Product } from '../src/models/product.model.js';
import { ProductCategory } from '../src/models/productCategory.model.js';
import { ProductRecipe } from '../src/models/productRecipe.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_product_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'Product@2026!';

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Product, Category, RawMaterial, and Recipe Management', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let managerA;
  let managerB;
  let qualityUser;
  let financeUser;
  let artisanUser;
  let clusterA;
  let clusterB;
  let adminToken;
  let managerAToken;
  let qualityToken;
  let financeToken;
  let artisanToken;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    await ProductRecipe.deleteMany({});
    await Product.deleteMany({});
    await RawMaterial.deleteMany({});
    await ProductCategory.deleteMany({});
    await Cluster.deleteMany({});
    await User.deleteMany({});

    superAdmin = await User.create({
      name: 'Super Admin',
      email: 'admin@kaira.org',
      password: VALID_PASSWORD,
      role: 'SUPER_ADMIN',
    });
    managerA = await User.create({
      name: 'Manager A',
      email: 'managera@kaira.org',
      password: VALID_PASSWORD,
      role: 'CLUSTER_MANAGER',
    });
    managerB = await User.create({
      name: 'Manager B',
      email: 'managerb@kaira.org',
      password: VALID_PASSWORD,
      role: 'CLUSTER_MANAGER',
    });
    qualityUser = await User.create({
      name: 'Quality Inspector',
      email: 'qi@kaira.org',
      password: VALID_PASSWORD,
      role: 'QUALITY_INSPECTOR',
    });
    financeUser = await User.create({
      name: 'Finance Manager',
      email: 'finance@kaira.org',
      password: VALID_PASSWORD,
      role: 'FINANCE_MANAGER',
    });
    artisanUser = await User.create({
      name: 'Artisan User',
      email: 'artisan@kaira.org',
      password: VALID_PASSWORD,
      role: 'ARTISAN',
    });

    clusterA = await Cluster.create({
      clusterName: 'Cluster A',
      clusterCode: 'CLA-01',
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: managerA._id,
      contactNumber: '9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: 'Cluster B',
      clusterCode: 'CLB-01',
      village: 'V2',
      district: 'D2',
      state: 'Kerala',
      address: 'Addr B',
      manager: managerB._id,
      contactNumber: '9876543211',
    });

    adminToken = issueToken(superAdmin);
    managerAToken = issueToken(managerA);
    qualityToken = issueToken(qualityUser);
    financeToken = issueToken(financeUser);
    artisanToken = issueToken(artisanUser);
  });

  after(async () => {
    await ProductRecipe.deleteMany({});
    await Product.deleteMany({});
    await RawMaterial.deleteMany({});
    await ProductCategory.deleteMany({});
    await Cluster.deleteMany({});
    await User.deleteMany({});
    await disconnectDB();
    await new Promise((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  describe('Product Categories', () => {
    it('creates a product category', async () => {
      const res = await fetch(`${baseUrl}/api/product-categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          categoryName: 'Eco Homeware',
          categoryCode: 'eco-01',
          description: 'Biodegradable artisan crafts',
        }),
      });
      const body = await res.json();

      assert.equal(res.status, 201);
      assert.equal(body.data.category.categoryCode, 'ECO-01');
    });

    it('rejects duplicate category code with 409', async () => {
      await ProductCategory.create({
        categoryName: 'Eco Homeware',
        categoryCode: 'ECO-01',
      });

      const res = await fetch(`${baseUrl}/api/product-categories`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          categoryName: 'Duplicate',
          categoryCode: 'eco-01',
        }),
      });

      assert.equal(res.status, 409);
    });

    it('updates a product category', async () => {
      const cat = await ProductCategory.create({
        categoryName: 'Old Cat',
        categoryCode: 'CAT-01',
      });

      const res = await fetch(`${baseUrl}/api/product-categories/${cat._id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ categoryName: 'Updated Cat' }),
      });
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(body.data.category.categoryName, 'Updated Cat');
    });

    it('prevents invalid circular parent-category relationships', async () => {
      const catA = await ProductCategory.create({
        categoryName: 'Cat A',
        categoryCode: 'CA-01',
      });
      const catB = await ProductCategory.create({
        categoryName: 'Cat B',
        categoryCode: 'CB-01',
        parentCategory: catA._id,
      });

      // Self-parenting
      const selfRes = await fetch(`${baseUrl}/api/product-categories/${catA._id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ parentCategory: catA._id.toString() }),
      });
      assert.equal(selfRes.status, 400);

      // Cycle A -> B -> A
      const cycleRes = await fetch(`${baseUrl}/api/product-categories/${catA._id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ parentCategory: catB._id.toString() }),
      });
      assert.equal(cycleRes.status, 400);
    });
  });

  describe('Products', () => {
    let category;

    beforeEach(async () => {
      category = await ProductCategory.create({
        categoryName: 'Coconut Crafts',
        categoryCode: 'COCO-01',
      });
    });

    it('allows SUPER_ADMIN to create a product', async () => {
      const res = await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          productName: 'Coconut Shell Bowl',
          productCode: 'csb-001',
          category: category._id.toString(),
          unit: 'piece',
          basePrice: 120,
          sellingPrice: 250,
          productionTime: 2,
          cluster: clusterA._id.toString(),
          productImages: ['https://cdn.kaira.org/products/csb-001.jpg'],
        }),
      });
      const body = await res.json();

      assert.equal(res.status, 201);
      assert.equal(body.data.product.productCode, 'CSB-001');
      assert.equal(body.data.product.sellingPrice, 250);
    });

    it('rejects duplicate product code with 409', async () => {
      await Product.create({
        productName: 'Bowl',
        productCode: 'CSB-001',
        category: category._id,
        basePrice: 100,
        sellingPrice: 200,
        createdBy: superAdmin._id,
      });

      const res = await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          productName: 'Bowl 2',
          productCode: 'csb-001',
          category: category._id.toString(),
          basePrice: 100,
          sellingPrice: 200,
        }),
      });

      assert.equal(res.status, 409);
    });

    it('rejects invalid category reference', async () => {
      const badIdRes = await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          productName: 'Bad Cat Product',
          productCode: 'BAD-01',
          category: 'not-an-id',
          basePrice: 10,
          sellingPrice: 20,
        }),
      });
      assert.equal(badIdRes.status, 400);

      const missingCatRes = await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          productName: 'Missing Cat Product',
          productCode: 'BAD-02',
          category: new mongoose.Types.ObjectId().toString(),
          basePrice: 10,
          sellingPrice: 20,
        }),
      });
      assert.equal(missingCatRes.status, 404);
    });

    it('retrieves product details and updates product', async () => {
      const product = await Product.create({
        productName: 'Handloom Scarf',
        productCode: 'HLS-01',
        category: category._id,
        basePrice: 300,
        sellingPrice: 550,
        cluster: clusterA._id,
        createdBy: superAdmin._id,
      });

      const getRes = await fetch(`${baseUrl}/api/products/${product._id}`, {
        headers: { Authorization: `Bearer ${qualityToken}` },
      });
      assert.equal(getRes.status, 200);

      const putRes = await fetch(`${baseUrl}/api/products/${product._id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({ sellingPrice: 600 }),
      });
      const putBody = await putRes.json();
      assert.equal(putRes.status, 200);
      assert.equal(putBody.data.product.sellingPrice, 600);
    });

    it('supports search, price range, and category filtering on GET /api/products', async () => {
      await Product.create([
        {
          productName: 'Coconut Bowl Small',
          productCode: 'CB-S',
          category: category._id,
          basePrice: 80,
          sellingPrice: 150,
          cluster: clusterA._id,
          createdBy: superAdmin._id,
        },
        {
          productName: 'Coconut Bowl Large',
          productCode: 'CB-L',
          category: category._id,
          basePrice: 180,
          sellingPrice: 400,
          cluster: clusterA._id,
          createdBy: superAdmin._id,
        },
      ]);

      const res = await fetch(
        `${baseUrl}/api/products?search=Coconut&minPrice=200&maxPrice=500&category=${category._id}`,
        { headers: { Authorization: `Bearer ${financeToken}` } }
      );
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(body.data.products.length, 1);
      assert.equal(body.data.products[0].productCode, 'CB-L');
    });

    it('prevents unauthorized roles and cross-cluster managers from modifying products', async () => {
      const productB = await Product.create({
        productName: 'Cluster B Product',
        productCode: 'CBP-01',
        category: category._id,
        basePrice: 100,
        sellingPrice: 200,
        cluster: clusterB._id,
        createdBy: superAdmin._id,
      });

      for (const token of [qualityToken, financeToken, artisanToken, managerAToken]) {
        const res = await fetch(`${baseUrl}/api/products/${productB._id}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ sellingPrice: 999 }),
        });
        assert.equal(res.status, 403);
      }
    });
  });

  describe('Raw Materials and Product Recipes', () => {
    let product;
    let shellMaterial;
    let polishMaterial;

    beforeEach(async () => {
      const cat = await ProductCategory.create({
        categoryName: 'Coconut Crafts',
        categoryCode: 'COCO-01',
      });
      product = await Product.create({
        productName: 'Coconut Shell Bowl',
        productCode: 'CSB-001',
        category: cat._id,
        basePrice: 120,
        sellingPrice: 250,
        cluster: clusterA._id,
        createdBy: superAdmin._id,
      });
      shellMaterial = await RawMaterial.create({
        materialName: 'Coconut Shell',
        materialCode: 'RM-SHELL',
        category: 'Natural',
        unit: 'piece',
      });
      polishMaterial = await RawMaterial.create({
        materialName: 'Natural Polish',
        materialCode: 'RM-POLISH',
        category: 'Finishing',
        unit: 'ml',
      });
    });

    it('creates a raw material and rejects duplicate material code', async () => {
      const createRes = await fetch(`${baseUrl}/api/raw-materials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          materialName: 'Eco Packaging Box',
          materialCode: 'rm-pack',
          category: 'Packaging',
          unit: 'unit',
        }),
      });
      const createBody = await createRes.json();
      assert.equal(createRes.status, 201);
      assert.equal(createBody.data.rawMaterial.materialCode, 'RM-PACK');

      const dupRes = await fetch(`${baseUrl}/api/raw-materials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          materialName: 'Duplicate Box',
          materialCode: 'rm-pack',
          unit: 'unit',
        }),
      });
      assert.equal(dupRes.status, 409);
    });

    it('creates a product recipe and retrieves it', async () => {
      const createRes = await fetch(`${baseUrl}/api/products/${product._id}/recipe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerAToken}`,
        },
        body: JSON.stringify({
          materials: [
            {
              rawMaterial: shellMaterial._id.toString(),
              quantityRequired: 1,
              unit: 'piece',
              wastagePercentage: 5,
            },
            {
              rawMaterial: polishMaterial._id.toString(),
              quantityRequired: 20,
              unit: 'ml',
              wastagePercentage: 2,
            },
          ],
        }),
      });
      const createBody = await createRes.json();
      assert.equal(createRes.status, 201);
      assert.equal(createBody.data.recipe.version, 1);
      assert.equal(createBody.data.recipe.materials.length, 2);

      const getRes = await fetch(`${baseUrl}/api/products/${product._id}/recipe`, {
        headers: { Authorization: `Bearer ${qualityToken}` },
      });
      const getBody = await getRes.json();
      assert.equal(getRes.status, 200);
      assert.equal(getBody.data.activeRecipe.version, 1);
    });

    it('rejects invalid raw material reference and negative material quantity', async () => {
      const badRefRes = await fetch(`${baseUrl}/api/products/${product._id}/recipe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          materials: [
            {
              rawMaterial: new mongoose.Types.ObjectId().toString(),
              quantityRequired: 1,
              unit: 'piece',
            },
          ],
        }),
      });
      assert.equal(badRefRes.status, 404);

      const negQtyRes = await fetch(`${baseUrl}/api/products/${product._id}/recipe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          materials: [
            {
              rawMaterial: shellMaterial._id.toString(),
              quantityRequired: -5,
              unit: 'piece',
            },
          ],
        }),
      });
      assert.equal(negQtyRes.status, 400);
    });

    it('updates recipe to a new version while preserving previous versions', async () => {
      await fetch(`${baseUrl}/api/products/${product._id}/recipe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          materials: [
            {
              rawMaterial: shellMaterial._id.toString(),
              quantityRequired: 1,
              unit: 'piece',
            },
          ],
        }),
      });

      const updateRes = await fetch(`${baseUrl}/api/products/${product._id}/recipe`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          materials: [
            {
              rawMaterial: shellMaterial._id.toString(),
              quantityRequired: 1,
              unit: 'piece',
              wastagePercentage: 10,
            },
            {
              rawMaterial: polishMaterial._id.toString(),
              quantityRequired: 25,
              unit: 'ml',
            },
          ],
        }),
      });
      const updateBody = await updateRes.json();
      assert.equal(updateRes.status, 200);
      assert.equal(updateBody.data.recipe.version, 2);

      const historyRes = await fetch(
        `${baseUrl}/api/products/${product._id}/recipe?includeHistory=true`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const historyBody = await historyRes.json();
      assert.equal(historyRes.status, 200);
      assert.equal(historyBody.data.activeRecipe.version, 2);
      assert.equal(historyBody.data.history.length, 2);
      assert.equal(historyBody.data.history[1].version, 1);
      assert.equal(historyBody.data.history[1].isActive, false);
    });

    it('rejects unauthorized recipe modifications', async () => {
      for (const token of [qualityToken, financeToken, artisanToken]) {
        const res = await fetch(`${baseUrl}/api/products/${product._id}/recipe`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            materials: [
              {
                rawMaterial: shellMaterial._id.toString(),
                quantityRequired: 1,
                unit: 'piece',
              },
            ],
          }),
        });
        assert.equal(res.status, 403);
      }
    });
  });
});
