import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Customer } from '../src/models/customer.model.js';
import { Order } from '../src/models/order.model.js';
import { OrderCounter, generateOrderNumber } from '../src/models/orderCounter.model.js';
import { Product } from '../src/models/product.model.js';
import { ProductCategory } from '../src/models/productCategory.model.js';
import { ProductRecipe } from '../src/models/productRecipe.model.js';
import { ProductionBatch } from '../src/models/productionBatch.model.js';
import { ProductionPlan } from '../src/models/productionPlan.model.js';
import {
  generateProductionBatchNumber,
  generateProductionPlanNumber,
} from '../src/models/productionPlanCounter.model.js';
import { RawMaterial } from '../src/models/rawMaterial.model.js';
import { User } from '../src/models/user.model.js';
import {
  assertValidBatchTransition,
  assertValidPlanTransition,
} from '../src/utils/productionTransitions.js';
import {
  validateBatchParentRelationship,
  validateConfirmedOrderForPlan,
  validateCrossClusterMatch,
  validateNoOverproduction,
  validatePositiveInteger,
  validateProductionDateRange,
  validateProgressAccounting,
} from '../src/utils/productionValidation.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m7_phase1_test';
const RUN_TAG = `M7P1_${Date.now()}`;

describe('Milestone 7 Phase 1 – Production Foundation', () => {
  const createdIds = {
    users: [],
    clusters: [],
    categories: [],
    rawMaterials: [],
    products: [],
    recipes: [],
    customers: [],
    orders: [],
    plans: [],
    batches: [],
  };

  let admin;
  let manager;
  let clusterA;
  let clusterB;
  let category;
  let rawMaterial;
  let product;
  let recipe;
  let customer;
  let confirmedOrder;
  let draftOrder;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await Promise.all([ProductionPlan.init(), ProductionBatch.init()]);

    [admin, manager] = await Promise.all([
      User.create({
        name: 'M7 Admin',
        email: `m7.admin.${RUN_TAG}@kaira.org`,
        password: 'Password@2026!',
        role: 'SUPER_ADMIN',
      }),
      User.create({
        name: 'M7 Manager',
        email: `m7.manager.${RUN_TAG}@kaira.org`,
        password: 'Password@2026!',
        role: 'CLUSTER_MANAGER',
      }),
    ]);
    createdIds.users.push(admin._id, manager._id);

    clusterA = await Cluster.create({
      clusterName: `M7 Cluster A ${RUN_TAG}`,
      clusterCode: `M7A-${RUN_TAG.slice(-6)}`,
      village: 'V1',
      district: 'D1',
      state: 'Tamil Nadu',
      address: 'Addr A',
      manager: manager._id,
      contactNumber: '9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: `M7 Cluster B ${RUN_TAG}`,
      clusterCode: `M7B-${RUN_TAG.slice(-6)}`,
      village: 'V2',
      district: 'D2',
      state: 'Kerala',
      address: 'Addr B',
      manager: manager._id,
      contactNumber: '9876543211',
    });
    createdIds.clusters.push(clusterA._id, clusterB._id);

    category = await ProductCategory.create({
      categoryName: `M7 Cat ${RUN_TAG}`,
      categoryCode: `M7C-${RUN_TAG.slice(-6)}`,
    });
    createdIds.categories.push(category._id);

    rawMaterial = await RawMaterial.create({
      materialName: 'M7 Coconut Shell',
      materialCode: `M7RM-${RUN_TAG.slice(-6)}`,
      unit: 'piece',
    });
    createdIds.rawMaterials.push(rawMaterial._id);

    product = await Product.create({
      productName: 'M7 Coconut Bowl',
      productCode: `M7P-${RUN_TAG.slice(-6)}`,
      category: category._id,
      unit: 'piece',
      basePrice: 100,
      sellingPrice: 250,
      cluster: clusterA._id,
      createdBy: admin._id,
    });
    createdIds.products.push(product._id);

    recipe = await ProductRecipe.create({
      product: product._id,
      version: 1,
      materials: [
        { rawMaterial: rawMaterial._id, quantityRequired: 1, unit: 'piece', wastagePercentage: 5 },
      ],
      createdBy: admin._id,
    });
    createdIds.recipes.push(recipe._id);

    customer = await Customer.create({
      customerName: 'M7 Buyer',
      customerCode: `M7CU-${RUN_TAG.slice(-6)}`,
      phoneNumber: '9876543210',
      cluster: clusterA._id,
      createdBy: admin._id,
    });
    createdIds.customers.push(customer._id);

    confirmedOrder = await Order.create({
      orderNumber: await generateOrderNumber(),
      customer: customer._id,
      cluster: clusterA._id,
      status: 'CONFIRMED',
      orderItems: [
        {
          product: product._id,
          productName: product.productName,
          productCode: product.productCode,
          quantity: 10,
          unit: 'piece',
          unitPrice: 250,
          discount: 0,
          taxPercentage: 0,
          subtotal: 2500,
          taxAmount: 0,
          total: 2500,
        },
      ],
      subtotal: 2500,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 2500,
      materialPlanSnapshot: {
        generatedAt: new Date(),
        recipeSnapshots: [
          {
            product: product._id,
            productCode: product.productCode,
            recipeId: recipe._id,
            recipeVersion: 1,
          },
        ],
        requirements: [
          {
            rawMaterialId: rawMaterial._id,
            materialName: rawMaterial.materialName,
            materialCode: rawMaterial.materialCode,
            unit: 'piece',
            baseQuantity: 10,
            wastagePercentage: 5,
            wastageQuantity: 0.5,
            totalRequiredQuantity: 10.5,
          },
        ],
      },
      createdBy: admin._id,
    });

    draftOrder = await Order.create({
      orderNumber: await generateOrderNumber(),
      customer: customer._id,
      cluster: clusterA._id,
      status: 'DRAFT',
      orderItems: [
        {
          product: product._id,
          productName: product.productName,
          productCode: product.productCode,
          quantity: 5,
          unit: 'piece',
          unitPrice: 250,
          discount: 0,
          taxPercentage: 0,
          subtotal: 1250,
          taxAmount: 0,
          total: 1250,
        },
      ],
      subtotal: 1250,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 1250,
      createdBy: admin._id,
    });
    createdIds.orders.push(confirmedOrder._id, draftOrder._id);
  });

  after(async () => {
    await Promise.all([
      ProductionBatch.deleteMany({
        $or: [{ _id: { $in: createdIds.batches } }, { order: { $in: createdIds.orders } }],
      }),
      ProductionPlan.deleteMany({
        $or: [{ _id: { $in: createdIds.plans } }, { order: { $in: createdIds.orders } }],
      }),
      Order.deleteMany({ _id: { $in: createdIds.orders } }),
      OrderCounter.deleteMany({ _id: { $exists: true } }),
      ProductRecipe.deleteMany({ _id: { $in: createdIds.recipes } }),
      Product.deleteMany({ _id: { $in: createdIds.products } }),
      RawMaterial.deleteMany({ _id: { $in: createdIds.rawMaterials } }),
      ProductCategory.deleteMany({ _id: { $in: createdIds.categories } }),
      Customer.deleteMany({ _id: { $in: createdIds.customers } }),
      Cluster.deleteMany({ _id: { $in: createdIds.clusters } }),
      User.deleteMany({ _id: { $in: createdIds.users } }),
    ]);
    await disconnectDB();
  });

  it('validates CONFIRMED order requirement and rejects DRAFT orders for planning', () => {
    assert.doesNotThrow(() => validateConfirmedOrderForPlan(confirmedOrder));
    assert.throws(() => validateConfirmedOrderForPlan(draftOrder), /CONFIRMED orders/);
    assert.throws(
      () => validateProductionDateRange('2026-12-10', '2026-12-01'),
      /cannot be earlier/
    );
  });

  it('generates unique plan and batch numbers atomically and prevents duplicate non-cancelled plans for an order', async () => {
    const [n1, n2, n3] = await Promise.all([
      generateProductionPlanNumber(),
      generateProductionPlanNumber(),
      generateProductionPlanNumber(),
    ]);
    assert.equal(new Set([n1, n2, n3]).size, 3);
    assert.match(n1, /^KAIRA-PLAN-\d{4}-\d{6}$/);

    const batchNum = await generateProductionBatchNumber();
    assert.match(batchNum, /^KAIRA-BATCH-\d{4}-\d{6}$/);

    const plan = await ProductionPlan.create({
      planNumber: n1,
      order: confirmedOrder._id,
      cluster: confirmedOrder.cluster,
      priority: 'HIGH',
      plannedStartDate: new Date('2026-12-05'),
      plannedEndDate: new Date('2026-12-15'),
      items: [
        {
          product: product._id,
          productNameSnapshot: product.productName,
          productCodeSnapshot: product.productCode,
          unit: 'piece',
          orderedQuantity: 10,
          remainingQuantity: 10,
        },
      ],
      recipeSnapshotRef: confirmedOrder.materialPlanSnapshot.recipeSnapshots,
      createdBy: admin._id,
    });
    createdIds.plans.push(plan._id);

    // Duplicate non-cancelled plan for same order fails with MongoDB 11000
    await assert.rejects(
      () =>
        ProductionPlan.create({
          planNumber: n2,
          order: confirmedOrder._id,
          cluster: confirmedOrder.cluster,
          plannedStartDate: new Date('2026-12-05'),
          plannedEndDate: new Date('2026-12-15'),
          items: [
            {
              product: product._id,
              productNameSnapshot: product.productName,
              productCodeSnapshot: product.productCode,
              unit: 'piece',
              orderedQuantity: 10,
              remainingQuantity: 10,
            },
          ],
          createdBy: admin._id,
        }),
      (err) => err.code === 11000
    );

    // Order status was NOT modified by creating ProductionPlan
    const reloadedOrder = await Order.findById(confirmedOrder._id);
    assert.equal(reloadedOrder.status, 'CONFIRMED');
  });

  it('enforces valid and invalid ProductionPlan and ProductionBatch transitions including QC_PENDING', () => {
    assert.equal(assertValidPlanTransition('DRAFT', 'APPROVED'), 'APPROVED');
    assert.equal(
      assertValidPlanTransition('PRODUCTION_COMPLETED', 'QC_PENDING'),
      'QC_PENDING'
    );
    assert.throws(
      () => assertValidPlanTransition('DRAFT', 'QC_APPROVED'),
      /Invalid ProductionPlan status transition/
    );

    assert.equal(assertValidBatchTransition('PLANNED', 'READY'), 'READY');
    assert.equal(
      assertValidBatchTransition('IN_PROGRESS', 'PRODUCTION_COMPLETED'),
      'PRODUCTION_COMPLETED'
    );
    assert.equal(
      assertValidBatchTransition('PRODUCTION_COMPLETED', 'QC_PENDING'),
      'QC_PENDING'
    );
    assert.throws(
      () => assertValidBatchTransition('PLANNED', 'QC_PENDING'),
      /Invalid ProductionBatch status transition/
    );
  });

  it('validates quantities, overproduction, cross-cluster match, and batch-parent relationships', async () => {
    assert.throws(() => validatePositiveInteger(0, 'quantity'), /positive integer/);
    assert.throws(() => validatePositiveInteger(-5, 'quantity'), /positive integer/);
    assert.throws(
      () => validateCrossClusterMatch(clusterB._id, clusterA._id, 'Artisan'),
      /different cluster/
    );
    assert.throws(
      () =>
        validateNoOverproduction({
          targetQuantity: 10,
          existingPlannedQuantity: 6,
          newBatchQuantity: 5,
          batchType: 'ORIGINAL',
        }),
      /Overproduction prevented/
    );

    const plan = await ProductionPlan.findOne({ order: confirmedOrder._id });

    const b1 = await generateProductionBatchNumber();
    const b2 = await generateProductionBatchNumber();

    // ORIGINAL batch cannot have parentBatch
    await assert.rejects(
      () =>
        ProductionBatch.create({
          batchNumber: b1,
          batchType: 'ORIGINAL',
          parentBatch: new mongoose.Types.ObjectId(),
          productionPlan: plan._id,
          order: confirmedOrder._id,
          cluster: clusterA._id,
          product: product._id,
          unit: 'piece',
          plannedQuantity: 6,
          remainingQuantity: 6,
          scheduledStartDate: new Date('2026-12-05'),
          scheduledEndDate: new Date('2026-12-10'),
          createdBy: admin._id,
        }),
      /ORIGINAL batches cannot have a parentBatch/
    );

    // REWORK batch without parentBatch rejected
    await assert.rejects(
      () =>
        ProductionBatch.create({
          batchNumber: b2,
          batchType: 'REWORK',
          productionPlan: plan._id,
          order: confirmedOrder._id,
          cluster: clusterA._id,
          product: product._id,
          unit: 'piece',
          plannedQuantity: 2,
          remainingQuantity: 2,
          scheduledStartDate: new Date('2026-12-05'),
          scheduledEndDate: new Date('2026-12-10'),
          createdBy: admin._id,
        }),
      /REWORK batches must reference a parentBatch/
    );
  });

  it('validates rejected vs good/reworked quantity accounting and parentBatch rework traceability', async () => {
    const plan = await ProductionPlan.findOne({ order: confirmedOrder._id });

    const originalBatch = await ProductionBatch.create({
      batchNumber: await generateProductionBatchNumber(),
      batchType: 'ORIGINAL',
      productionPlan: plan._id,
      order: confirmedOrder._id,
      cluster: clusterA._id,
      product: product._id,
      unit: 'piece',
      plannedQuantity: 10,
      remainingQuantity: 10,
      scheduledStartDate: new Date('2026-12-05'),
      scheduledEndDate: new Date('2026-12-10'),
      status: 'IN_PROGRESS',
      materialAllocations: [
        { rawMaterial: rawMaterial._id, unit: 'piece', allocatedQuantity: 10.5 },
      ],
      createdBy: admin._id,
    });
    createdIds.batches.push(originalBatch._id);

    // Cannot create REWORK batch if parent has 0 rejectedQuantity
    assert.throws(
      () =>
        validateBatchParentRelationship({
          batchType: 'REWORK',
          parentBatchId: originalBatch._id,
          parentBatchDoc: originalBatch,
          productionPlanId: plan._id,
          productId: product._id,
        }),
      /no rejected units/
    );

    // Record 8 good + 2 rejected: rejected does NOT count as goodQuantity
    const acct = validateProgressAccounting({
      batch: originalBatch,
      goodQuantityDelta: 8,
      rejectedQuantityDelta: 2,
    });
    assert.equal(acct.nextGoodQuantity, 8);
    assert.equal(acct.nextRejectedQuantity, 2);
    assert.equal(acct.nextRemainingQuantity, 2);

    originalBatch.goodQuantity = acct.nextGoodQuantity;
    originalBatch.rejectedQuantity = acct.nextRejectedQuantity;
    originalBatch.remainingQuantity = acct.nextRemainingQuantity;
    await originalBatch.save();

    // Cannot log reworkedQuantityDelta on an ORIGINAL batch
    assert.throws(
      () =>
        validateProgressAccounting({
          batch: originalBatch,
          reworkedQuantityDelta: 1,
        }),
      /only be recorded on a REWORK batch/
    );

    // Now REWORK batch can be linked to originalBatch
    assert.doesNotThrow(() =>
      validateBatchParentRelationship({
        batchType: 'REWORK',
        parentBatchId: originalBatch._id,
        parentBatchDoc: originalBatch,
        productionPlanId: plan._id,
        productId: product._id,
      })
    );

    const reworkBatch = await ProductionBatch.create({
      batchNumber: await generateProductionBatchNumber(),
      batchType: 'REWORK',
      parentBatch: originalBatch._id,
      productionPlan: plan._id,
      order: confirmedOrder._id,
      cluster: clusterA._id,
      product: product._id,
      unit: 'piece',
      plannedQuantity: 2,
      remainingQuantity: 2,
      scheduledStartDate: new Date('2026-12-11'),
      scheduledEndDate: new Date('2026-12-12'),
      status: 'QC_PENDING',
      createdBy: admin._id,
    });
    createdIds.batches.push(reworkBatch._id);
    assert.equal(reworkBatch.status, 'QC_PENDING');
    assert.equal(reworkBatch.parentBatch.toString(), originalBatch._id.toString());
  });
});
