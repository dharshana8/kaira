import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import api from '../api/client.js'
import { getWorkspaceClusterParams } from '../utils/workspace.js'
import {
  AlertBanner,
  EmptyState,
  Modal,
  PageHeader,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  formatCurrency,
  formatDateTime,
  isManagerOrAdmin,
} from '../components/ErpUI.jsx'
import { useAuth } from '../context/AuthContext.jsx'

const UNITS = ['piece', 'unit', 'kg', 'g', 'mg', 'l', 'ml', 'm', 'cm', 'mm', 'sqft', 'sqm', 'roll', 'pack', 'set']

export default function InventoryPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const canManage = isManagerOrAdmin(user?.role)

  const [tab, setTab] = useState('stock')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [inventory, setInventory] = useState([])
  const [movements, setMovements] = useState([])
  const [rawMaterials, setRawMaterials] = useState([])
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [clusters, setClusters] = useState([])

  const [lowStockOnly, setLowStockOnly] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState(null)
  const [loading, setLoading] = useState(true)

  // Modals
  const [initModal, setInitModal] = useState(false)
  const [initForm, setInitForm] = useState({
    cluster: '',
    rawMaterial: '',
    quantityOnHand: 0,
    reorderLevel: 10,
    storageLocation: '',
  })

  const [adjustTarget, setAdjustTarget] = useState(null)
  const [adjustForm, setAdjustForm] = useState({ adjustmentType: 'IN', quantity: 1, reason: '' })

  const [rmModal, setRmModal] = useState(false)
  const [rmForm, setRmForm] = useState({
    materialName: '',
    materialCode: '',
    category: '',
    unit: 'kg',
    description: '',
  })

  const [prodModal, setProdModal] = useState(false)
  const [prodForm, setProdForm] = useState({
    productName: '',
    productCode: '',
    category: '',
    cluster: '',
    unit: 'piece',
    basePrice: 0,
    sellingPrice: 0,
    description: '',
  })

  const [catModal, setCatModal] = useState(false)
  const [catForm, setCatForm] = useState({
    categoryName: '',
    categoryCode: '',
    description: '',
  })

  const [recipeTarget, setRecipeTarget] = useState(null)
  const [recipeItems, setRecipeItems] = useState([
    { rawMaterial: '', quantityRequired: 1, unit: 'kg', wastagePercentage: 0 },
  ])
  const [recipeLoading, setRecipeLoading] = useState(false)
  const [savingRecipe, setSavingRecipe] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (tab === 'stock') {
        const params = { page, limit: 15, ...getWorkspaceClusterParams(activeWorkspace) }
        if (lowStockOnly) params.lowStock = true
        if (search.trim()) params.search = search.trim()
        const { data } = await api.get('/inventory', { params })
        setInventory(data?.data?.inventory || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'movements') {
        const { data } = await api.get('/inventory/movements', {
          params: { page, limit: 15, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setMovements(data?.data?.movements || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'materials') {
        const { data } = await api.get('/raw-materials', { params: { page, limit: 20 } })
        setRawMaterials(data?.data?.rawMaterials || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'products') {
        const { data } = await api.get('/products', {
          params: { page, limit: 20, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setProducts(data?.data?.products || [])
        setPagination(data?.data?.pagination || null)
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load inventory data.'))
    } finally {
      setLoading(false)
    }
  }, [tab, page, lowStockOnly, search, activeWorkspace?.id])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    if (!canManage) return
    Promise.allSettled([
      api.get('/clusters', { params: { limit: 50, isActive: true } }),
      api.get('/raw-materials', { params: { limit: 100 } }),
      api.get('/product-categories', { params: { limit: 100 } }),
    ]).then(([cRes, rmRes, catRes]) => {
      if (cRes.status === 'fulfilled') {
        setClusters(cRes.value.data?.data?.clusters || [])
      }
      if (rmRes.status === 'fulfilled') {
        setRawMaterials(rmRes.value.data?.data?.rawMaterials || [])
      }
      if (catRes.status === 'fulfilled') {
        setCategories(catRes.value.data?.data?.categories || catRes.value.data?.data?.productCategories || [])
      }
    })
  }, [canManage])

  const handleInitStock = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.post('/inventory', {
        cluster: initForm.cluster,
        rawMaterial: initForm.rawMaterial,
        quantityOnHand: Number(initForm.quantityOnHand || 0),
        reorderLevel: Number(initForm.reorderLevel || 0),
        storageLocation: initForm.storageLocation.trim() || undefined,
      })
      setNotice('Inventory initialized.')
      setInitModal(false)
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to initialize inventory.'))
    }
  }

  const handleAdjustStock = async (e) => {
    e.preventDefault()
    if (!adjustTarget) return
    setError('')
    try {
      await api.patch(`/inventory/${adjustTarget._id}/adjust`, {
        adjustmentType: adjustForm.adjustmentType,
        quantity: Number(adjustForm.quantity),
        reason: adjustForm.reason.trim(),
      })
      setNotice('Stock adjusted.')
      setAdjustTarget(null)
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to adjust stock.'))
    }
  }

  const handleCreateRawMaterial = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.post('/raw-materials', {
        materialName: rmForm.materialName.trim(),
        materialCode: rmForm.materialCode.trim().toUpperCase(),
        category: rmForm.category.trim() || undefined,
        unit: rmForm.unit,
        description: rmForm.description.trim() || undefined,
      })
      setNotice(`Raw material "${rmForm.materialName}" created.`)
      setRmModal(false)
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create raw material.'))
    }
  }

  const handleCreateCategory = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const { data } = await api.post('/product-categories', {
        categoryName: catForm.categoryName.trim(),
        categoryCode: catForm.categoryCode.trim().toUpperCase(),
        description: catForm.description.trim() || undefined,
      })
      const created = data?.data?.category
      if (created) {
        setCategories((prev) => [created, ...prev])
        setProdForm((prev) => ({ ...prev, category: created._id }))
      }
      setNotice(`Category "${catForm.categoryName.trim()}" created.`)
      setCatModal(false)
      setCatForm({ categoryName: '', categoryCode: '', description: '' })
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create category.'))
    }
  }

  const openRecipeModal = async (product) => {
    setRecipeTarget(product)
    setRecipeLoading(true)
    setError('')
    try {
      const { data } = await api.get(`/products/${product._id}/recipe`)
      const mats = data?.data?.recipe?.materials || []
      if (mats.length > 0) {
        setRecipeItems(
          mats.map((m) => ({
            rawMaterial: m.rawMaterial?._id || m.rawMaterial || '',
            quantityRequired: m.quantityRequired ?? 1,
            unit: m.unit || m.rawMaterial?.unit || 'kg',
            wastagePercentage: m.wastagePercentage ?? 0,
          }))
        )
      } else {
        setRecipeItems([
          {
            rawMaterial: rawMaterials[0]?._id || '',
            quantityRequired: 1,
            unit: rawMaterials[0]?.unit || 'kg',
            wastagePercentage: 0,
          },
        ])
      }
    } catch {
      setRecipeItems([
        {
          rawMaterial: rawMaterials[0]?._id || '',
          quantityRequired: 1,
          unit: rawMaterials[0]?.unit || 'kg',
          wastagePercentage: 0,
        },
      ])
    } finally {
      setRecipeLoading(false)
    }
  }

  const updateRecipeRow = (idx, field, value) => {
    setRecipeItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row
        if (field === 'rawMaterial') {
          const rm = rawMaterials.find((r) => r._id === value)
          return { ...row, rawMaterial: value, unit: rm?.unit || row.unit }
        }
        return { ...row, [field]: value }
      })
    )
  }

  const handleSaveRecipe = async (e) => {
    e.preventDefault()
    if (!recipeTarget) return
    setSavingRecipe(true)
    setError('')
    try {
      const materials = recipeItems.map((r) => ({
        rawMaterial: r.rawMaterial,
        quantityRequired: Number(r.quantityRequired),
        unit: r.unit,
        wastagePercentage: Number(r.wastagePercentage || 0),
      }))
      const { data } = await api.post(`/products/${recipeTarget._id}/recipe`, { materials })
      setNotice(data?.message || `Recipe saved for ${recipeTarget.productName}.`)
      setRecipeTarget(null)
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save product recipe.'))
    } finally {
      setSavingRecipe(false)
    }
  }

  const handleCreateProduct = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const payload = {
        productName: prodForm.productName.trim(),
        productCode: prodForm.productCode.trim().toUpperCase(),
        category: prodForm.category,
        unit: prodForm.unit,
        basePrice: Number(prodForm.basePrice),
        sellingPrice: Number(prodForm.sellingPrice),
        description: prodForm.description.trim() || undefined,
      }
      if (prodForm.cluster) payload.cluster = prodForm.cluster
      await api.post('/products', payload)
      setNotice(`Product "${prodForm.productName}" created.`)
      setProdModal(false)
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create product.'))
    }
  }

  return (
    <section className="kt-page">
      <PageHeader
        kicker="Resources / Inventory"
        title="Inventory & Catalog"
        subtitle="Cluster raw-material balances, stock reservations, movement ledger, and product catalog."
        actions={
          canManage && (
            <>
              {tab === 'stock' && (
                <button
                  type="button"
                  className="kt-btn kt-btn-primary"
                  onClick={() => {
                    setInitForm({
                      cluster: getWorkspaceClusterParams(activeWorkspace).cluster || clusters[0]?._id || '',
                      rawMaterial: rawMaterials[0]?._id || '',
                      quantityOnHand: 0,
                      reorderLevel: 10,
                      storageLocation: '',
                    })
                    setInitModal(true)
                  }}
                >
                  + Initialize Stock
                </button>
              )}
              {tab === 'materials' && (
                <button
                  type="button"
                  className="kt-btn kt-btn-primary"
                  onClick={() => {
                    setRmForm({ materialName: '', materialCode: '', category: '', unit: 'kg', description: '' })
                    setRmModal(true)
                  }}
                >
                  + New Raw Material
                </button>
              )}
              {tab === 'products' && (
                <>
                  {user?.role === 'SUPER_ADMIN' && (
                    <button
                      type="button"
                      className="kt-btn kt-btn-secondary"
                      onClick={() => {
                        setCatForm({ categoryName: '', categoryCode: '', description: '' })
                        setCatModal(true)
                      }}
                    >
                      + New Category
                    </button>
                  )}
                  <button
                    type="button"
                    className="kt-btn kt-btn-primary"
                    onClick={() => {
                      setProdForm({
                        productName: '',
                        productCode: '',
                        category: categories[0]?._id || '',
                        cluster: getWorkspaceClusterParams(activeWorkspace).cluster || clusters[0]?._id || '',
                        unit: 'piece',
                        basePrice: 0,
                        sellingPrice: 0,
                        description: '',
                      })
                      setProdModal(true)
                    }}
                  >
                    + New Product
                  </button>
                </>
              )}
            </>
          )
        }
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      <div className="kt-tabs">
        <button
          type="button"
          className={`kt-tab${tab === 'stock' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('stock')
            setPage(1)
          }}
        >
          Stock Levels
        </button>
        <button
          type="button"
          className={`kt-tab${tab === 'movements' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('movements')
            setPage(1)
          }}
        >
          Movement Ledger
        </button>
        <button
          type="button"
          className={`kt-tab${tab === 'materials' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('materials')
            setPage(1)
          }}
        >
          Raw Materials
        </button>
        <button
          type="button"
          className={`kt-tab${tab === 'products' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('products')
            setPage(1)
          }}
        >
          Products
        </button>
      </div>

      {tab === 'stock' && (
        <div className="kt-toolbar">
          <input
            className="kt-input kt-search"
            placeholder="Search material or storage location…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.84rem' }}>
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => {
                setLowStockOnly(e.target.checked)
                setPage(1)
              }}
            />
            Low-stock alerts only
          </label>
        </div>
      )}

      {loading ? (
        <div className="kt-card">Loading {tab}…</div>
      ) : tab === 'stock' ? (
        inventory.length === 0 ? (
          <EmptyState title="No inventory records" description="Initialize raw material stock for a cluster." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Cluster</th>
                  <th>On Hand</th>
                  <th>Reserved</th>
                  <th>Available</th>
                  <th>Status</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {inventory.map((inv) => {
                  const isLow = (inv.availableQuantity ?? 0) <= (inv.reorderLevel ?? 0)
                  return (
                    <tr key={inv._id}>
                      <td>
                        <span className="kt-cell-main">{inv.rawMaterial?.materialName || 'Material'}</span>
                        <span className="kt-cell-sub kt-mono">
                          {inv.rawMaterial?.materialCode} · {inv.storageLocation || 'Main store'}
                        </span>
                      </td>
                      <td>{inv.cluster?.clusterName || '—'}</td>
                      <td className="kt-mono">
                        {inv.quantityOnHand} {inv.rawMaterial?.unit}
                      </td>
                      <td className="kt-mono">{inv.reservedQuantity}</td>
                      <td className="kt-mono">
                        <b>{inv.availableQuantity}</b> {inv.rawMaterial?.unit}
                      </td>
                      <td>
                        <StatusBadge value={isLow ? 'INSUFFICIENT' : 'SUFFICIENT'} />
                      </td>
                      {canManage && (
                        <td>
                          <button
                            type="button"
                            className="kt-btn kt-btn-secondary kt-btn-sm"
                            onClick={() => {
                              setAdjustTarget(inv)
                              setAdjustForm({ adjustmentType: 'IN', quantity: 1, reason: '' })
                            }}
                          >
                            Adjust
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'movements' ? (
        movements.length === 0 ? (
          <EmptyState title="No movements recorded" description="Stock receipts, adjustments, and issues appear here." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Material</th>
                  <th>Type</th>
                  <th>Qty</th>
                  <th>Balance</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m._id}>
                    <td>{formatDateTime(m.createdAt)}</td>
                    <td>
                      <span className="kt-cell-main">{m.rawMaterial?.materialName || '—'}</span>
                      <span className="kt-cell-sub">{m.cluster?.clusterName || ''}</span>
                    </td>
                    <td>
                      <StatusBadge value={m.movementType} tone="brass" />
                    </td>
                    <td className="kt-mono">{m.quantity}</td>
                    <td className="kt-mono">
                      {m.previousQuantity} → {m.newQuantity}
                    </td>
                    <td>{m.reason || m.referenceType}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'materials' ? (
        rawMaterials.length === 0 ? (
          <EmptyState title="No raw materials" description="Add raw materials to track cluster stock." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Code</th>
                  <th>Category</th>
                  <th>Unit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rawMaterials.map((rm) => (
                  <tr key={rm._id}>
                    <td className="kt-cell-main">{rm.materialName}</td>
                    <td className="kt-mono">{rm.materialCode}</td>
                    <td>{rm.category || '—'}</td>
                    <td className="kt-mono">{rm.unit}</td>
                    <td>
                      <StatusBadge value={rm.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : products.length === 0 ? (
        <EmptyState title="No products" description="Add products to create customer orders and recipes." />
      ) : (
        <div className="kt-table-wrap">
          <table className="kt-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Code</th>
                <th>Base Price</th>
                <th>Selling Price</th>
                <th>Status</th>
                {canManage && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p._id}>
                  <td className="kt-cell-main">{p.productName}</td>
                  <td className="kt-mono">{p.productCode}</td>
                  <td className="kt-mono">{formatCurrency(p.basePrice)}</td>
                  <td className="kt-mono">{formatCurrency(p.sellingPrice)}</td>
                  <td>
                    <StatusBadge value={p.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  {canManage && (
                    <td>
                      <button
                        type="button"
                        className="kt-btn kt-btn-secondary kt-btn-sm"
                        onClick={() => openRecipeModal(p)}
                      >
                        Recipe / BOM
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PaginationBar pagination={pagination} onPageChange={setPage} />

      {/* Init Stock Modal */}
      <Modal
        open={initModal}
        title="Initialize Cluster Inventory"
        onClose={() => setInitModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setInitModal(false)}>
              Cancel
            </button>
            <button type="submit" form="init-inv-form" className="kt-btn kt-btn-primary">
              Initialize
            </button>
          </>
        }
      >
        <form id="init-inv-form" className="kt-form-grid" onSubmit={handleInitStock}>
          <div className="kt-field">
            <label>Cluster *</label>
            <select
              className="kt-select"
              required
              value={initForm.cluster}
              onChange={(e) => setInitForm({ ...initForm, cluster: e.target.value })}
            >
              <option value="">Select cluster…</option>
              {clusters.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.clusterName}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Raw Material *</label>
            <select
              className="kt-select"
              required
              value={initForm.rawMaterial}
              onChange={(e) => setInitForm({ ...initForm, rawMaterial: e.target.value })}
            >
              <option value="">Select raw material…</option>
              {rawMaterials.map((rm) => (
                <option key={rm._id} value={rm._id}>
                  {rm.materialName} ({rm.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Opening Qty</label>
            <input
              type="number"
              min={0}
              step="0.01"
              className="kt-input"
              value={initForm.quantityOnHand}
              onChange={(e) => setInitForm({ ...initForm, quantityOnHand: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Reorder Level</label>
            <input
              type="number"
              min={0}
              step="0.01"
              className="kt-input"
              value={initForm.reorderLevel}
              onChange={(e) => setInitForm({ ...initForm, reorderLevel: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Storage Location</label>
            <input
              className="kt-input"
              value={initForm.storageLocation}
              onChange={(e) => setInitForm({ ...initForm, storageLocation: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(adjustTarget)}
        title={`Adjust Stock · ${adjustTarget?.rawMaterial?.materialName || ''}`}
        onClose={() => setAdjustTarget(null)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setAdjustTarget(null)}>
              Cancel
            </button>
            <button type="submit" form="adjust-inv-form" className="kt-btn kt-btn-primary">
              Apply Adjustment
            </button>
          </>
        }
      >
        <form id="adjust-inv-form" className="kt-form-grid" onSubmit={handleAdjustStock}>
          <div className="kt-field">
            <label>Type</label>
            <select
              className="kt-select"
              value={adjustForm.adjustmentType}
              onChange={(e) => setAdjustForm({ ...adjustForm, adjustmentType: e.target.value })}
            >
              <option value="IN">IN (Add Stock)</option>
              <option value="OUT">OUT (Deduct Stock)</option>
            </select>
          </div>
          <div className="kt-field">
            <label>Quantity *</label>
            <input
              type="number"
              min={0.0001}
              step="any"
              className="kt-input"
              required
              value={adjustForm.quantity}
              onChange={(e) => setAdjustForm({ ...adjustForm, quantity: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Reason *</label>
            <input
              className="kt-input"
              required
              placeholder="Cycle count correction, damaged material, etc."
              value={adjustForm.reason}
              onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Raw Material Modal */}
      <Modal
        open={rmModal}
        title="New Raw Material"
        onClose={() => setRmModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setRmModal(false)}>
              Cancel
            </button>
            <button type="submit" form="rm-form" className="kt-btn kt-btn-primary">
              Create Raw Material
            </button>
          </>
        }
      >
        <form id="rm-form" className="kt-form-grid" onSubmit={handleCreateRawMaterial}>
          <div className="kt-field">
            <label>Material Name *</label>
            <input
              className="kt-input"
              required
              value={rmForm.materialName}
              onChange={(e) => setRmForm({ ...rmForm, materialName: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Material Code *</label>
            <input
              className="kt-input"
              required
              placeholder="RM-COTTON-01"
              value={rmForm.materialCode}
              onChange={(e) => setRmForm({ ...rmForm, materialCode: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Unit *</label>
            <select
              className="kt-select"
              value={rmForm.unit}
              onChange={(e) => setRmForm({ ...rmForm, unit: e.target.value })}
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Category</label>
            <input
              className="kt-input"
              value={rmForm.category}
              onChange={(e) => setRmForm({ ...rmForm, category: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Product Modal */}
      <Modal
        open={prodModal}
        title="New Product"
        onClose={() => setProdModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setProdModal(false)}>
              Cancel
            </button>
            <button type="submit" form="prod-form" className="kt-btn kt-btn-primary">
              Create Product
            </button>
          </>
        }
      >
        <form id="prod-form" className="kt-form-grid" onSubmit={handleCreateProduct}>
          <div className="kt-field">
            <label>Product Name *</label>
            <input
              className="kt-input"
              required
              value={prodForm.productName}
              onChange={(e) => setProdForm({ ...prodForm, productName: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Product Code *</label>
            <input
              className="kt-input"
              required
              placeholder="PRD-001"
              value={prodForm.productCode}
              onChange={(e) => setProdForm({ ...prodForm, productCode: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <label style={{ margin: 0 }}>Category *</label>
              {user?.role === 'SUPER_ADMIN' && (
                <button
                  type="button"
                  className="kt-btn kt-btn-secondary kt-btn-sm"
                  style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                  onClick={() => {
                    setCatForm({ categoryName: '', categoryCode: '', description: '' })
                    setCatModal(true)
                  }}
                >
                  + Add Category
                </button>
              )}
            </div>
            <select
              className="kt-select"
              required
              value={prodForm.category}
              onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })}
            >
              <option value="">Select category…</option>
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.categoryName || c.name}
                </option>
              ))}
            </select>
            {categories.length === 0 && (
              <span className="kt-cell-sub" style={{ marginTop: 4 }}>
                {user?.role === 'SUPER_ADMIN'
                  ? 'No categories found yet. Click "+ Add Category" above to create one.'
                  : 'No categories available yet. Ask a Super Admin to create a category.'}
              </span>
            )}
          </div>
          <div className="kt-field">
            <label>Cluster (optional)</label>
            <select
              className="kt-select"
              value={prodForm.cluster}
              onChange={(e) => setProdForm({ ...prodForm, cluster: e.target.value })}
            >
              <option value="">All clusters</option>
              {clusters.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.clusterName}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Unit</label>
            <select
              className="kt-select"
              value={prodForm.unit}
              onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })}
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Base Price (₹) *</label>
            <input
              type="number"
              min={0}
              step="0.01"
              className="kt-input"
              required
              value={prodForm.basePrice}
              onChange={(e) => setProdForm({ ...prodForm, basePrice: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Selling Price (₹) *</label>
            <input
              type="number"
              min={0}
              step="0.01"
              className="kt-input"
              required
              value={prodForm.sellingPrice}
              onChange={(e) => setProdForm({ ...prodForm, sellingPrice: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Category Modal */}
      <Modal
        open={catModal}
        title="New Product Category"
        onClose={() => setCatModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setCatModal(false)}>
              Cancel
            </button>
            <button type="submit" form="cat-form" className="kt-btn kt-btn-primary">
              Create Category
            </button>
          </>
        }
      >
        <form id="cat-form" className="kt-form-grid" onSubmit={handleCreateCategory}>
          <div className="kt-field">
            <label>Category Name *</label>
            <input
              className="kt-input"
              required
              placeholder="e.g. Handloom Sarees"
              value={catForm.categoryName}
              onChange={(e) => setCatForm({ ...catForm, categoryName: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Category Code *</label>
            <input
              className="kt-input"
              required
              placeholder="e.g. CAT-SAREE"
              value={catForm.categoryCode}
              onChange={(e) => setCatForm({ ...catForm, categoryCode: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Description</label>
            <textarea
              className="kt-textarea"
              value={catForm.description}
              onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Product Recipe / BOM Modal */}
      <Modal
        open={Boolean(recipeTarget)}
        title={`Recipe / BOM · ${recipeTarget?.productName || ''}`}
        subtitle={`Product Code: ${recipeTarget?.productCode || ''} — Link raw materials required per 1 ${recipeTarget?.unit || 'unit'} so orders can be confirmed.`}
        size="lg"
        onClose={() => setRecipeTarget(null)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setRecipeTarget(null)}>
              Cancel
            </button>
            <button type="submit" form="recipe-form" className="kt-btn kt-btn-primary" disabled={savingRecipe || recipeLoading}>
              {savingRecipe ? 'Saving…' : 'Save Recipe'}
            </button>
          </>
        }
      >
        {recipeLoading ? (
          <p>Loading product recipe…</p>
        ) : (
          <form id="recipe-form" className="kt-form-grid" onSubmit={handleSaveRecipe}>
            <div className="kt-field is-full">
              <AlertBanner tone="error" message={error} onClose={() => setError('')} />
            </div>
            <div className="kt-field is-full">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label style={{ margin: 0 }}>Raw Materials Required (per 1 {recipeTarget?.unit || 'unit'}) *</label>
                <button
                  type="button"
                  className="kt-btn kt-btn-secondary kt-btn-sm"
                  onClick={() =>
                    setRecipeItems((prev) => [
                      ...prev,
                      {
                        rawMaterial: rawMaterials[0]?._id || '',
                        quantityRequired: 1,
                        unit: rawMaterials[0]?.unit || 'kg',
                        wastagePercentage: 0,
                      },
                    ])
                  }
                >
                  + Add Material
                </button>
              </div>
              <div className="kt-line-items">
                <div className="kt-line-head">
                  <span>Raw Material *</span>
                  <span>Qty *</span>
                  <span>Unit</span>
                  <span>Wastage %</span>
                  <span />
                </div>
                {recipeItems.map((row, idx) => (
                  <div className="kt-line-row" key={idx}>
                    <select
                      className="kt-select"
                      required
                      value={row.rawMaterial}
                      onChange={(e) => updateRecipeRow(idx, 'rawMaterial', e.target.value)}
                    >
                      <option value="">Select raw material…</option>
                      {rawMaterials.map((rm) => (
                        <option key={rm._id} value={rm._id}>
                          {rm.materialName} ({rm.materialCode})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0.0001}
                      step="any"
                      className="kt-input"
                      required
                      value={row.quantityRequired}
                      onChange={(e) => updateRecipeRow(idx, 'quantityRequired', e.target.value)}
                    />
                    <select
                      className="kt-select"
                      value={row.unit}
                      onChange={(e) => updateRecipeRow(idx, 'unit', e.target.value)}
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      className="kt-input"
                      value={row.wastagePercentage}
                      onChange={(e) => updateRecipeRow(idx, 'wastagePercentage', e.target.value)}
                    />
                    <button
                      type="button"
                      className="kt-btn kt-btn-danger kt-btn-sm"
                      disabled={recipeItems.length === 1}
                      onClick={() => setRecipeItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </form>
        )}
      </Modal>
    </section>
  )
}
