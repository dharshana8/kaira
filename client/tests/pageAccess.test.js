import assert from 'node:assert/strict'
import test from 'node:test'
import { getAccessibleSections, hasPageAccess } from '../src/auth/permissions.js'
import { DEFAULT_WORKSPACE_ID, getWorkspaceClusterParams } from '../src/utils/workspace.js'

test('page access mirrors the roles permitted by the backend routes', () => {
  assert.equal(hasPageAccess('/payments', 'FINANCE_MANAGER'), true)
  assert.equal(hasPageAccess('/payments', 'QUALITY_INSPECTOR'), false)
  assert.equal(hasPageAccess('/artisans', 'ARTISAN'), true)
  assert.equal(hasPageAccess('/artisans', 'FINANCE_MANAGER'), false)
  assert.equal(hasPageAccess('/unregistered', 'SUPER_ADMIN'), false)
})

test('navigation omits pages and sections unavailable to the current role', () => {
  const sections = [
    { id: 'ops', items: [{ path: '/orders' }, { path: '/delivery' }] },
    { id: 'finance', items: [{ path: '/payments' }] },
  ]

  assert.deepEqual(
    getAccessibleSections(sections, 'QUALITY_INSPECTOR').map((section) => section.id),
    ['ops']
  )
  assert.deepEqual(
    getAccessibleSections(sections, 'QUALITY_INSPECTOR')[0].items.map((item) => item.path),
    ['/delivery']
  )
})

test('default workspace leaves cluster scope unset while a selected workspace adds it', () => {
  assert.deepEqual(getWorkspaceClusterParams({ id: DEFAULT_WORKSPACE_ID }), {})
  assert.deepEqual(getWorkspaceClusterParams({ id: 'cluster-123' }), { cluster: 'cluster-123' })
})
