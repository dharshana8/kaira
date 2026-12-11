const ALL_ROLES = [
  'SUPER_ADMIN',
  'CLUSTER_MANAGER',
  'ARTISAN',
  'QUALITY_INSPECTOR',
  'FINANCE_MANAGER',
]

const MANAGEMENT_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER']

export const PAGE_ACCESS = {
  '/overview': ALL_ROLES,
  '/copilot': ALL_ROLES,
  '/ml-insights': ALL_ROLES,
  '/orders': ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'],
  '/customers': ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'],
  '/production': ALL_ROLES,
  '/quality-control': ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR', 'FINANCE_MANAGER'],
  '/delivery': ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR', 'FINANCE_MANAGER'],
  '/inventory': ALL_ROLES,
  '/procurement': ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'],
  '/artisans': [...MANAGEMENT_ROLES, 'ARTISAN'],
  '/attendance': ALL_ROLES,
  '/payments': [...MANAGEMENT_ROLES, 'ARTISAN', 'FINANCE_MANAGER'],
}

export function hasPageAccess(path, role) {
  return PAGE_ACCESS[path]?.includes(role) ?? false
}

export function getAccessibleSections(sections, role) {
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => hasPageAccess(item.path, role)),
    }))
    .filter((section) => section.items.length > 0)
}
