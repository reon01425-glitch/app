import type { RouteLocationNormalizedLoaded, RouteLocationRaw } from 'vue-router'
import { gisDatasets } from '@southneuhof/api/src/routes/(authenticated)/gis-data/schema.ts'
import { collectGroupLayers, gisResolvedCatalog, type GisGroupId, type GisIconName } from '@/components/maps/gisCatalog'

export interface PortalNavItem {
  readonly id: string
  readonly label: string
  readonly to: RouteLocationRaw
  readonly icon: GisIconName
  readonly path: string
  readonly preset?: GisGroupId
  readonly hash?: string
}

export interface PortalNavSection {
  readonly id: string
  readonly title: string
  readonly items: readonly PortalNavItem[]
}

export interface PortalPresetCardMeta {
  readonly groupId: GisGroupId
  readonly title: string
  readonly description: string
  readonly icon: GisIconName
  readonly badge: string
  readonly highlights: readonly string[]
  readonly containerClass: string
  readonly accentBorderClass: string
}

export const portalNavSections: readonly PortalNavSection[] = [
  {
    id: 'utama',
    title: 'Navigasi Utama',
    items: [
      { id: 'beranda', label: 'Beranda', to: { path: '/' }, path: '/', icon: 'home' },
      { id: 'peta', label: 'Peta Interaktif', to: { path: '/map' }, path: '/map', icon: 'map-2' },
      { id: 'buat-laporan', label: 'Buat Laporan', to: { path: '/create-report' }, path: '/create-report', icon: 'alarm-warning' },
    ],
  },
  {
    id: 'eksplorasi',
    title: 'Eksplorasi Cepat Peta',
    items: [
      { id: 'preset-bahaya', label: 'Bahaya & Skoring', to: { path: '/map', query: { preset: 'bahaya' } }, path: '/map', preset: 'bahaya', icon: 'alert' },
      { id: 'preset-keterpaparan', label: 'Keterpaparan', to: { path: '/map', query: { preset: 'keterpaparan' } }, path: '/map', preset: 'keterpaparan', icon: 'community' },
      { id: 'preset-kerentanan', label: 'Kerentanan', to: { path: '/map', query: { preset: 'kerentanan' } }, path: '/map', preset: 'kerentanan', icon: 'shield-flash' },
      { id: 'preset-jalur-evakuasi', label: 'Jalur Evakuasi', to: { path: '/map', query: { preset: 'jalur-evakuasi' } }, path: '/map', preset: 'jalur-evakuasi', icon: 'route' },
      { id: 'preset-tanah-musnah', label: 'Tanah Musnah', to: { path: '/map', query: { preset: 'tanah-musnah' } }, path: '/map', preset: 'tanah-musnah', icon: 'landscape' },
      { id: 'preset-progeo', label: 'Progeo (Profil Dusun)', to: { path: '/map', query: { preset: 'progeo' } }, path: '/map', preset: 'progeo', icon: 'heart-pulse' },
    ],
  },
  {
    id: 'informasi',
    title: 'Informasi',
    items: [
      { id: 'katalog-gis', label: 'Katalog Layer GIS', to: { path: '/', hash: '#katalog-gis' }, path: '/', hash: '#katalog-gis', icon: 'stack' },
      { id: 'tentang-kalongan', label: 'Tentang & Profil Kalongan', to: { path: '/', hash: '#tentang-kalongan' }, path: '/', hash: '#tentang-kalongan', icon: 'information' },
    ],
  },
]

export const portalPresetCards: readonly PortalPresetCardMeta[] = [
  {
    groupId: 'bahaya',
    title: 'Bahaya Longsor & Skoring',
    description: 'Sebaran kelas bahaya gerakan tanah serta overlay raster hasil skoring interseksi parameter lereng.',
    icon: 'alert',
    badge: 'Risiko Bahaya',
    highlights: ['Kelas Bahaya', '6 Overlay Interseksi'],
    containerClass: 'bg-error-container text-on-error-container',
    accentBorderClass: 'hover:border-error/50',
  },
  {
    groupId: 'keterpaparan',
    title: 'Keterpaparan & Penggunaan Lahan',
    description: 'Peta tutupan lahan desa dan estimasi sebaran penduduk yang berada di zona permukiman.',
    icon: 'community',
    badge: 'Paparan Wilayah',
    highlights: ['Penggunaan Lahan', 'Estimasi Penduduk'],
    containerClass: 'bg-info-container text-on-info-container',
    accentBorderClass: 'hover:border-info/50',
  },
  {
    groupId: 'kerentanan',
    title: 'Kerentanan Fisik & Lingkungan',
    description: 'Pemetaan kerentanan bangunan rumah, fasilitas kesehatan, umum, pendidikan, hutan, dan semak.',
    icon: 'shield-flash',
    badge: 'Indeks Kerentanan',
    highlights: ['Kerentanan Fisik', 'Lingkungan & Fasilitas'],
    containerClass: 'bg-warning-container text-on-warning-container',
    accentBorderClass: 'hover:border-warning/60',
  },
  {
    groupId: 'jalur-evakuasi',
    title: 'Jalur & Rambu Evakuasi (TES/TEA)',
    description: 'Rute evakuasi dari titik longsor menuju TES dan TEA, rambu peringatan, jaringan jalan, dan masjid.',
    icon: 'route',
    badge: 'Evakuasi Darurat',
    highlights: ['Rute TES & TEA', 'Rambu & Titik Longsor'],
    containerClass: 'bg-success-container text-on-success-container',
    accentBorderClass: 'hover:border-success/50',
  },
  {
    groupId: 'tanah-musnah',
    title: 'Tanah Musnah & Persil Terdampak',
    description: 'Delimitasi area longsor, zona wilayah terdampak, dan identifikasi bidang persil tanah warga.',
    icon: 'landscape',
    badge: 'Bidang & Lahan',
    highlights: ['Area Longsor', 'Persil Tanah'],
    containerClass: 'bg-tertiary-container text-on-tertiary-container',
    accentBorderClass: 'hover:border-tertiary/50',
  },
  {
    groupId: 'progeo',
    title: 'Profil Dusun & Kesehatan (Progeo)',
    description: 'Data demografi dusun, komoditas buah unggulan lokal, serta titik lokasi Posyandu dan Puskesmas.',
    icon: 'heart-pulse',
    badge: 'Profil Dusun',
    highlights: ['Demografi & Komoditas', 'Posyandu & Puskesmas'],
    containerClass: 'bg-primary-container text-on-primary-container',
    accentBorderClass: 'hover:border-primary/50',
  },
]

export const totalGisDatasetCount = gisDatasets.length

export function getGroupLayerCounts(groupId: GisGroupId, availableCodes: readonly string[]) {
  const group = gisResolvedCatalog.find((entry) => entry.id === groupId)
  if (!group) return { available: 0, total: 0 }
  const layers = collectGroupLayers(group)
  const availableSet = new Set(availableCodes)
  return {
    available: layers.filter((layer) => availableSet.has(layer.code)).length,
    total: layers.length,
  }
}

export function isPortalNavItemActive(item: PortalNavItem, route: Pick<RouteLocationNormalizedLoaded, 'path' | 'query' | 'hash'>): boolean {
  if (item.path === '/map') {
    if (route.path !== '/map') return false
    const activePreset = typeof route.query.preset === 'string' ? route.query.preset.trim() : ''
    return item.preset ? activePreset === item.preset : !activePreset
  }
  if (item.path === '/' && item.hash) {
    return route.path === '/' && route.hash === item.hash
  }
  if (item.path === '/') {
    return route.path === '/' && !route.hash
  }
  return route.path === item.path
}

export function resolvePortalNavTarget(item: PortalNavItem, route: Pick<RouteLocationNormalizedLoaded, 'path' | 'query' | 'hash'>): RouteLocationRaw {
  if (item.preset && isPortalNavItemActive(item, route)) return { path: '/map' }
  return item.to
}

export function resolvePortalPageContext(route: Pick<RouteLocationNormalizedLoaded, 'path' | 'query' | 'hash'>): string {
  if (route.path === '/map') {
    const preset = typeof route.query.preset === 'string' ? route.query.preset.trim() : ''
    if (preset) {
      const matched = portalNavSections.flatMap((section) => section.items).find((item) => item.preset === preset)
      if (matched) return `Peta · ${matched.label}`
    }
    return 'Peta Interaktif'
  }
  if (route.path === '/' && route.hash === '#katalog-gis') return 'Katalog Layer GIS'
  if (route.path === '/' && route.hash === '#tentang-kalongan') return 'Tentang Kalongan'
  if (route.path === '/create-report') return 'Buat Laporan'
  return 'Beranda'
}
