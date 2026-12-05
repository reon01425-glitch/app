<script setup lang="ts">
import Card from '@southneuhof/loom/components/base/Card.vue'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger, DialogContent, DialogDescription, DialogRoot, DialogTitle, DialogTrigger } from 'reka-ui'
import Button from '@southneuhof/loom/components/base/Button.vue'
import Icon from '@southneuhof/loom/components/base/Icon.vue'
import Tooltip from '@southneuhof/loom/components/base/Tooltip.vue'
import { breakpointsTailwind, onClickOutside, useBreakpoints, usePermission, useSupported } from '@vueuse/core'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { motion, useReducedMotion, type $Transition } from 'motion-v'
import { directive as vTippy } from 'vue-tippy'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { z } from 'zod/v4'
import type { Feature, Position } from 'geojson'
import { mapPinsSelectSchema } from '@southneuhof/api/src/routes/(authenticated)/map-pins/schema.ts'
import { isGisTileDataset, isProgeoDataset, type ProgeoCode } from '@southneuhof/api/src/routes/(authenticated)/gis-data/schema.ts'
import { routeLeaveCleanup } from '@/components/routing/routeTransition'
import { rpc } from '@/framework/rpc'
import { collectGroupBulkToggleLayers, gisLayers, gisResolvedCatalog, isGisGroupId, resolvePresetActivation } from './gisCatalog'
import { evacuationStyle, gisLegend, gisPane, gisStyle } from './gisStyles'
import GisLayerPicker from './GisLayerPicker.vue'
import { useGisLayers } from './useGisLayers'
import { GisRasterTiles } from './gisRasterTiles'
import { batasDusunPopup, progeoPopup } from './progeoPopups'
import MapSearch from './MapSearch.vue'
import { buildMapSearchResults, ewsStationSearchKey, type MapSearchResult, type SearchableProgeoFeature } from './mapSearch'
import type { EwsFilters } from './ewsFilters'
import { kalonganBoundingBox, useEwsStations, type EwsStation } from './useEwsStations'
import { useCollection, type CollectionLoadContext } from '@southneuhof/loom'

const props = defineProps<{
  initialPreset?: string
  initialLayers?: readonly string[]
}>()

const kalonganCenter = L.latLng(-7.13528, 110.44667)
const pinSchema = mapPinsSelectSchema.pick({ id: true, name: true, description: true, latitude: true, longitude: true })
async function loadPins({ signal }: CollectionLoadContext) {
  const response = await rpc.public['map-pins'].$get({}, { init: { signal } })
  if (!response.ok) throw new Error('Cannot load locations.')
  return { data: z.array(pinSchema).parse(await response.json()) }
}
const { records: pins, error, refresh } = useCollection(() => ({ load: loadPins, query: {} }))
const gis = useGisLayers()
const ewsFilters = ref<EwsFilters>({})
const { stations, state: ewsState, errorMessage: ewsError, retry: retryEws } = useEwsStations(ewsFilters)
const detectionFillId = useId()
const deferCleanup = inject(routeLeaveCleanup, (cleanup) => cleanup())
const mobile = useBreakpoints(breakpointsTailwind).smaller('lg')
const layersOpen = ref(false)
const layersAnchor = ref<HTMLElement>()
const expandedGroups = ref<Record<string, boolean>>({})
const expandedSubgroups = ref<Record<string, boolean>>({})
const searchQuery = ref('')
const progeoSearchFeatures = shallowRef<SearchableProgeoFeature[]>([])
const MotionPath = motion.path
const reducedMotion = useReducedMotion()
const layersIconTransition = computed<$Transition>(() => (reducedMotion.value ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 38, mass: 0.85 }))
const legendOpen = ref(!mobile.value)
const legendCard = ref<InstanceType<typeof Card>>()
const host = ref<HTMLElement>()
const tileError = ref(false)
const pinRetry = ref<'idle' | 'loading' | 'failed'>('idle')
const retryingTiles = ref(false)
const pinError = computed(() => error.value?.message ?? (pinRetry.value === 'failed' ? 'Cannot load locations.' : ''))
const mapError = computed(() => [pinError.value, ewsError.value, tileError.value ? 'Map tiles could not load.' : ''].filter(Boolean).join(' '))
const retryingMap = computed(() => pinRetry.value === 'loading' || (ewsState.value === 'loading' && Boolean(ewsError.value)) || retryingTiles.value)
const locationSupported = useSupported(() => Boolean(navigator.geolocation))
const { state: locationPermission, isSupported: permissionSupported } = usePermission('geolocation', { controls: true })
const locationState = ref<'idle' | 'locating' | 'located' | 'denied' | 'error'>('idle')
const userLocationLabel = 'Lokasi Anda'
const showLocationAction = computed(
  () => locationSupported.value && (locationPermission.value === 'prompt' || !permissionSupported.value) && (locationState.value === 'idle' || locationState.value === 'locating')
)
const locationWarning = computed(() => {
  if (locationPermission.value === 'denied' || locationState.value === 'denied') return 'Akses lokasi diblokir. Izinkan akses lokasi di pengaturan situs pada browser Anda.'
  if (locationState.value === 'error') return 'Lokasi tidak dapat ditemukan. Periksa layanan lokasi perangkat, lalu muat ulang halaman.'
  return ''
})
const searchResults = computed(() =>
  buildMapSearchResults({
    query: searchQuery.value,
    pins: pins.value,
    stations: stations.value,
    progeoFeatures: progeoSearchFeatures.value,
    availableCodes: gis.available.value,
    selectedLayerIds: gis.selected.value,
  })
)

onClickOutside(legendCard, () => {
  legendOpen.value = false
})
watch(mobile, (isMobile) => {
  layersOpen.value = false
  legendOpen.value = !isMobile
})
async function closeLayers() {
  layersOpen.value = false
  await nextTick()
  layersAnchor.value?.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.focus({ preventScroll: true })
}
async function retryMap() {
  if (retryingMap.value) return
  if (ewsState.value === 'error') retryEws()
  if (tileError.value) retryTiles()
  if (!pinError.value) return
  pinRetry.value = 'loading'
  try {
    await refresh()
    pinRetry.value = 'idle'
  } catch {
    pinRetry.value = 'failed'
  }
}
let map: L.Map | undefined
let tiles: L.TileLayer | undefined
let tileRetryFailed = false
let markers: L.LayerGroup | undefined
let ewsLayers: L.LayerGroup | undefined
let observer: ResizeObserver | undefined
let gisGroup: L.LayerGroup | undefined
let gisDusunLabels: L.LayerGroup | undefined
let gisPolygonRenderer: L.Canvas | undefined
const dusunLabelMinZoom = 13
let gisToggleSequence = 0
let appliedDeepLinkKey = ''
let activePresetGroup: string | undefined
let locationWatch: number | undefined
let locationMarker: L.Marker | undefined
let activeMoveEndHandler: (() => void) | undefined
const pinMarkersById = new Map<string, L.Marker>()
const ewsMarkersByKey = new Map<string, L.Marker>()
const progeoLayersByKey = new Map<string, { layer: L.Layer; latlng: L.LatLng }>()

function clearLocation() {
  if (locationWatch !== undefined) navigator.geolocation.clearWatch(locationWatch)
  locationWatch = undefined
  locationMarker?.remove()
  locationMarker = undefined
}
function locate() {
  if (!map || !locationSupported.value || locationWatch !== undefined) return
  locationState.value = 'locating'
  locationWatch = navigator.geolocation.watchPosition(
    ({ coords }) => {
      if (!map || locationWatch === undefined) return
      const position = L.latLng(coords.latitude, coords.longitude)
      if (locationMarker) {
        locationMarker.setLatLng(position)
      } else {
        locationMarker = L.marker(position, {
          title: userLocationLabel,
          alt: userLocationLabel,
          keyboard: false,
          interactive: false,
          icon: L.divIcon({ className: 'map-user-location', iconSize: [16, 16] }),
        }).addTo(map)
      }
      locationState.value = 'located'
    },
    (reason) => {
      if (locationWatch === undefined) return
      clearLocation()
      locationState.value = reason.code === reason.PERMISSION_DENIED ? 'denied' : 'error'
    },
    { maximumAge: 30_000, timeout: 10_000 }
  )
}
function syncLocationPermission(permission: PermissionState | undefined, previousPermission?: PermissionState) {
  if (permission === 'granted') locate()
  else if (permission === 'denied' || previousPermission === 'granted' || locationState.value === 'denied') {
    clearLocation()
    locationState.value = permission === 'denied' ? 'denied' : 'idle'
  }
}
watch(locationPermission, syncLocationPermission)

function focusOverlay(code: string) {
  const overlay = gis.datasets.value[code]
  if (!map || !overlay) return
  const animate = !reducedMotion.value
  if (overlay.kind === 'tiles') {
    const { bounds, header } = overlay.data
    const zoom = Math.max(header.minZoom, Math.min(map.getBoundsZoom(bounds, false, L.point(48, 48)), header.maxZoom))
    if (animate) map.flyTo(bounds.getCenter(), zoom, { duration: 0.65 })
    else map.setView(bounds.getCenter(), zoom, { animate: false })
    return
  }
  const bounds = L.geoJSON(overlay.data).getBounds()
  if (!bounds.isValid()) return
  if (animate) map.flyToBounds(bounds, { padding: [48, 48], maxZoom: 17, duration: 0.65 })
  else map.fitBounds(bounds, { padding: [48, 48], maxZoom: 17, animate: false })
}

function flyToAndRun(latlng: L.LatLng, targetZoom: number, action: () => void) {
  if (!map) return
  if (activeMoveEndHandler) {
    map.off('moveend', activeMoveEndHandler)
    activeMoveEndHandler = undefined
  }
  if (reducedMotion.value) {
    map.setView(latlng, targetZoom, { animate: false })
    action()
    return
  }
  if (map.getCenter().distanceTo(latlng) < 5 && Math.abs(map.getZoom() - targetZoom) < 0.25) {
    action()
    return
  }
  activeMoveEndHandler = () => {
    activeMoveEndHandler = undefined
    action()
  }
  map.once('moveend', activeMoveEndHandler)
  map.flyTo(latlng, targetZoom, { duration: 0.65 })
}

async function toggleGisLayer(id: string, code: string) {
  const sequence = ++gisToggleSequence
  await gis.toggle(id, code)
  const overlay = gis.datasets.value[code]
  if (sequence !== gisToggleSequence || !map || !gis.selected.value.includes(id) || overlay?.kind !== 'tiles') return
  const { bounds, header } = overlay.data
  const zoom = map.getBoundsZoom(bounds, false, L.point(48, 48))
  map.setView(bounds.getCenter(), Math.max(header.minZoom, Math.min(zoom, header.maxZoom)), { animate: false })
}

async function toggleGisGroup(layers: { id: string; code: string }[], active: boolean) {
  gisToggleSequence += 1
  await gis.setLayersActive(layers, active)
}

function clearAllGisLayers() {
  gisToggleSequence += 1
  gis.clearAll()
}

async function applyInitialDeepLinks() {
  if (!gis.ready.value) return
  const key = JSON.stringify({ preset: props.initialPreset ?? '', layers: props.initialLayers ?? [] })
  if (key === appliedDeepLinkKey) return
  appliedDeepLinkKey = key
  if (!props.initialPreset && !props.initialLayers?.length) {
    if (!activePresetGroup) return
    const previousGroup = gisResolvedCatalog.find((entry) => entry.id === activePresetGroup)
    activePresetGroup = undefined
    if (!previousGroup) return
    expandedGroups.value = { ...expandedGroups.value, [previousGroup.id]: false }
    const layersToDisable = collectGroupBulkToggleLayers(previousGroup).map((layer) => ({ id: layer.id, code: layer.code }))
    await gis.setLayersActive(layersToDisable, false)
    return
  }
  activePresetGroup = props.initialPreset && isGisGroupId(props.initialPreset) ? props.initialPreset : undefined
  const resolution = resolvePresetActivation({
    preset: props.initialPreset,
    layers: props.initialLayers,
    availableCodes: gis.available.value,
  })
  if (resolution.expandedGroups.length) {
    expandedGroups.value = {
      ...expandedGroups.value,
      ...Object.fromEntries(resolution.expandedGroups.map((id) => [id, true])),
    }
  }
  if (resolution.expandedSubgroups.length) {
    expandedSubgroups.value = {
      ...expandedSubgroups.value,
      ...Object.fromEntries(resolution.expandedSubgroups.map((id) => [id, true])),
    }
  }
  if (resolution.layers.length) {
    await gis.setLayersActive(
      resolution.layers.map((layer) => ({ id: layer.id, code: layer.code })),
      true
    )
  }
}

watch(
  [() => gis.ready.value, () => props.initialPreset, () => props.initialLayers],
  () => {
    void applyInitialDeepLinks()
  },
  { immediate: true }
)

async function handleSearchSelect(result: MapSearchResult) {
  if (!map || result.disabled) return
  if (result.kind === 'pin') {
    const marker = pinMarkersById.get(result.pinId)
    const target = marker?.getLatLng() ?? L.latLng(result.lat, result.lng)
    flyToAndRun(target, Math.max(map.getZoom(), 16), () => marker?.openPopup())
    return
  }
  if (result.kind === 'ews') {
    const marker = ewsMarkersByKey.get(result.stationKey)
    const target = marker?.getLatLng() ?? L.latLng(result.lat, result.lng)
    flyToAndRun(target, Math.max(map.getZoom(), 15), () => marker?.openPopup())
    return
  }
  if (result.kind === 'progeo') {
    const entry = progeoLayersByKey.get(result.featureKey)
    const target = entry?.latlng ?? L.latLng(result.lat, result.lng)
    const targetZoom = result.isPolygon ? Math.max(map.getZoom(), 15) : Math.max(map.getZoom(), 16)
    flyToAndRun(target, targetZoom, () => entry?.layer.openPopup(target))
    return
  }
  const definition = gisLayers.find((layer) => layer.id === result.layerId)
  if (definition) {
    expandedGroups.value = { ...expandedGroups.value, [definition.groupId]: true }
    if (definition.ancestorCollapsibleSubgroupIds.length) {
      expandedSubgroups.value = {
        ...expandedSubgroups.value,
        ...Object.fromEntries(definition.ancestorCollapsibleSubgroupIds.map((id) => [id, true])),
      }
    }
  }
  if (!gis.selected.value.includes(result.layerId)) {
    gisToggleSequence += 1
    await gis.setLayersActive([{ id: result.layerId, code: result.layerCode }], true)
  }
  focusOverlay(result.layerCode)
}

function ringCentroid(ring: readonly Position[]): { area: number; lat: number; lng: number } {
  let area = 0
  let cx = 0
  let cy = 0
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [x0, y0] = ring[index]!
    const [x1, y1] = ring[index + 1]!
    const cross = x0 * y1 - x1 * y0
    area += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  if (Math.abs(area) < 1e-12) return { area: 0, lat: 0, lng: 0 }
  return { area: Math.abs(area), lng: cx / (3 * area), lat: cy / (3 * area) }
}

function polygonCenter(feature: Feature, featureLayer: L.Layer): L.LatLng | undefined {
  const geometry = feature.geometry
  if (geometry) {
    const rings = geometry.type === 'Polygon' ? [geometry.coordinates[0]] : geometry.type === 'MultiPolygon' ? geometry.coordinates.map((polygon) => polygon[0]) : []
    let best = { area: 0, lat: 0, lng: 0 }
    for (const ring of rings) {
      if (!ring || ring.length < 4) continue
      const candidate = ringCentroid(ring)
      if (candidate.area > best.area) best = candidate
    }
    if (best.area > 0 && Number.isFinite(best.lat) && Number.isFinite(best.lng)) {
      return L.latLng(best.lat, best.lng)
    }
  }
  if ('getBounds' in featureLayer && typeof featureLayer.getBounds === 'function') {
    const bounds = (featureLayer as L.Polygon).getBounds()
    if (bounds.isValid()) return bounds.getCenter()
  }
  return undefined
}

function syncDusunLabelsVisibility() {
  if (!map || !gisDusunLabels) return
  const visible = gis.selected.value.includes('batas-dusun') && map.getZoom() >= dusunLabelMinZoom
  if (visible && !map.hasLayer(gisDusunLabels)) gisDusunLabels.addTo(map)
  else if (!visible && map.hasLayer(gisDusunLabels)) gisDusunLabels.removeFrom(map)
}

function findMatchingDusunFeature(targetCode: 'dusun-demografi' | 'dusun-komoditas', feature: Feature) {
  const dataset = gis.datasets.value[targetCode]
  if (dataset?.kind !== 'geojson') return undefined
  return dataset.data.features.find(({ properties }) => properties?.Id === feature.properties?.Id && properties?.['NAMA DUSUN'] === feature.properties?.['NAMA DUSUN'])
}

function buildDusunFeaturePopup(layerId: string, code: ProgeoCode, feature: Feature) {
  if (layerId === 'batas-dusun') {
    const demografiSelected = gis.selected.value.includes('dusun-demografi')
    const komoditasSelected = gis.selected.value.includes('dusun-komoditas')
    if (demografiSelected) {
      const companion = komoditasSelected ? findMatchingDusunFeature('dusun-komoditas', feature) : undefined
      return progeoPopup('dusun-demografi', feature, companion)
    }
    if (komoditasSelected) {
      return progeoPopup('dusun-komoditas', findMatchingDusunFeature('dusun-komoditas', feature) ?? feature)
    }
    return batasDusunPopup(feature)
  }
  const companionCode = code === 'dusun-demografi' ? 'dusun-komoditas' : code === 'dusun-komoditas' ? 'dusun-demografi' : undefined
  const companion = companionCode && gis.selected.value.includes(companionCode) ? findMatchingDusunFeature(companionCode, feature) : undefined
  return progeoPopup(code, feature, companion)
}

function renderGis() {
  if (!gisGroup) return
  gisGroup.clearLayers()
  gisDusunLabels?.clearLayers()
  progeoLayersByKey.clear()
  const nextProgeoSearch: SearchableProgeoFeature[] = []
  const dusunSearchByDedupKey = new Map<string, { index: number; rw: string; buah: string }>()
  const seenDusunLabelKeys = new Set<string>()
  for (const definition of gisLayers) {
    if (!gis.selected.value.includes(definition.id)) continue
    const overlay = gis.datasets.value[definition.code]
    if (!overlay) continue
    if (overlay.kind === 'tiles') {
      new GisRasterTiles(overlay.data, { pane: 'gis-tiles' })
        .on('tileerror', () => {
          gis.error.value = `Ubin ${definition.label} tidak dapat dimuat.`
        })
        .addTo(gisGroup)
      continue
    }
    const code = definition.code
    const isBatasDusun = definition.id === 'batas-dusun'
    const progeo = isProgeoDataset(code)
    let facilityIndex = 0
    let geoJsonLayer: L.GeoJSON | undefined
    const options: L.GeoJSONOptions & L.PathOptions = {
      pane: gisPane(definition.id),
      renderer: definition.id === 'kerentanan-fisik' || definition.id === 'rumah' ? gisPolygonRenderer : undefined,
      style: (feature) => gisStyle(definition.id, feature),
      pointToLayer: (feature, latlng) =>
        L.circleMarker(latlng, {
          pane: 'gis-points',
          radius: feature.properties?.kind === 'tea' ? 9 : 7,
        }),
      onEachFeature: (feature, featureLayer) => {
        if (isBatasDusun && featureLayer instanceof L.Path) {
          featureLayer.on('mouseover', () => {
            featureLayer.setStyle({ weight: 3, fillOpacity: 0.08 })
          })
          featureLayer.on('mouseout', () => {
            geoJsonLayer?.resetStyle(featureLayer)
          })
        }
        if (progeo) {
          let latlng: L.LatLng | undefined
          let isPolygon = false
          if (featureLayer instanceof L.CircleMarker) {
            latlng = featureLayer.getLatLng()
          } else {
            latlng = polygonCenter(feature, featureLayer)
            isPolygon = Boolean(latlng)
          }
          if (latlng) {
            if (code === 'dusun-demografi' || code === 'dusun-komoditas') {
              const dusunName = String(feature.properties?.['NAMA DUSUN'] ?? '').trim()
              const dusunId = String(feature.properties?.Id ?? '')
              const dedupKey = `${dusunId}:${dusunName}`
              const key = `${definition.id}:${dedupKey}`
              progeoLayersByKey.set(key, { layer: featureLayer, latlng })
              if (isBatasDusun && gisDusunLabels && dusunName && !seenDusunLabelKeys.has(dedupKey)) {
                seenDusunLabelKeys.add(dedupKey)
                const label = document.createElement('span')
                label.className = 'batas-dusun-label-text'
                label.textContent = dusunName
                L.marker(latlng, {
                  pane: 'gis-labels',
                  interactive: false,
                  keyboard: false,
                  icon: L.divIcon({
                    className: 'batas-dusun-label',
                    html: label,
                    iconSize: [0, 0],
                  }),
                }).addTo(gisDusunLabels)
              }
              if (dusunName) {
                const rw = feature.properties?.RW ? `RW ${String(feature.properties.RW)}` : ''
                const buah = feature.properties?.BUAH ? String(feature.properties.BUAH) : ''
                const existing = dusunSearchByDedupKey.get(dedupKey)
                if (existing) {
                  const mergedRw = existing.rw || rw
                  const mergedBuah = existing.buah || buah
                  const subtitleParts = [mergedRw, mergedBuah].filter(Boolean)
                  existing.rw = mergedRw
                  existing.buah = mergedBuah
                  const current = nextProgeoSearch[existing.index]!
                  const preferredKey = definition.id === 'dusun-komoditas' && current.key.startsWith('dusun-demografi:') ? current.key : key
                  nextProgeoSearch[existing.index] = {
                    ...current,
                    key: preferredKey,
                    code,
                    subtitle: subtitleParts.length ? `Dusun · ${subtitleParts.join(' · ')}` : definition.label,
                    searchText: `${dusunName} ${mergedRw} ${mergedBuah} dusun`,
                  }
                } else {
                  const subtitleParts = [rw, buah].filter(Boolean)
                  dusunSearchByDedupKey.set(dedupKey, { index: nextProgeoSearch.length, rw, buah })
                  nextProgeoSearch.push({
                    key,
                    code,
                    title: dusunName,
                    subtitle: subtitleParts.length ? `Dusun · ${subtitleParts.join(' · ')}` : definition.label,
                    searchText: `${dusunName} ${rw} ${buah} dusun`,
                    lat: latlng.lat,
                    lng: latlng.lng,
                    isPolygon,
                  })
                }
              }
            } else {
              const facilityName = String(feature.properties?.Nama ?? '').trim()
              const key = `${code}:${facilityIndex}`
              facilityIndex += 1
              progeoLayersByKey.set(key, { layer: featureLayer, latlng })
              if (facilityName) {
                const dusun = feature.properties?.Dusun ? `Dusun ${String(feature.properties.Dusun)}` : ''
                nextProgeoSearch.push({
                  key,
                  code,
                  title: facilityName,
                  subtitle: dusun ? `${definition.label} · ${dusun}` : definition.label,
                  searchText: `${facilityName} ${dusun} ${definition.label}`,
                  lat: latlng.lat,
                  lng: latlng.lng,
                  isPolygon,
                })
              }
            }
          }
        }
        featureLayer.bindPopup(
          () => {
            if (progeo) {
              return buildDusunFeaturePopup(definition.id, code, feature)
            }
            const content = document.createElement('section')
            const heading = document.createElement('h2')
            heading.textContent = evacuationStyle(feature)?.label ?? definition.label
            heading.className = 'font-semibold'
            content.append(heading)
            const fields = [
              ['hazardClass', 'Kelas bahaya'],
              ['vulnerabilityClass', 'Kelas kerentanan'],
              ['landUse', 'Penggunaan lahan'],
              ['estimatedPopulation', 'Estimasi penduduk'],
              ['location', 'Lokasi'],
              ['parcelId', 'ID persil'],
              ['name', 'Nama'],
            ]
            for (const [key, label] of fields) {
              const value = feature.properties?.[key]
              if (value === null || value === undefined) continue
              const line = document.createElement('p')
              line.textContent = `${label}: ${String(value)}`
              content.append(line)
            }
            return content
          },
          progeo ? { maxWidth: 360, maxHeight: 380 } : undefined
        )
      },
    }
    geoJsonLayer = L.geoJSON(overlay.data, options).addTo(gisGroup)
  }
  progeoSearchFeatures.value = nextProgeoSearch
  syncDusunLabelsVisibility()
}
function mapGisLegend(layer: (typeof gisLayers)[number]): ReturnType<typeof gisLegend> {
  const overlay = gis.datasets.value[layer.code]
  if (overlay?.kind === 'tiles') return overlay.data.metadata.legend
  return isGisTileDataset(layer.code) ? [] : gisLegend(layer.id)
}
watch([gis.selected, gis.datasets], renderGis)
function renderPins() {
  if (!markers || !map) return
  markers.clearLayers()
  pinMarkersById.clear()
  for (const pin of pins.value) {
    const marker = L.marker([pin.latitude, pin.longitude], {
      title: pin.name,
      keyboard: true,
      icon: L.divIcon({
        className: '',
        html: '<span style="display:block;width:20px;height:20px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#b42318;border:3px solid white;box-shadow:0 2px 6px #0006"></span>',
        iconSize: [24, 24],
        iconAnchor: [12, 24],
        popupAnchor: [0, -24],
      }),
    })
    const content = document.createElement('section')
    content.setAttribute('aria-label', 'Location details')
    const heading = document.createElement('h2')
    heading.className = 'text-base font-semibold'
    heading.textContent = pin.name
    content.append(heading)
    if (pin.description) {
      const description = document.createElement('p')
      description.className = 'mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed'
      description.textContent = pin.description
      content.append(description)
    }
    const toolbarHeight = host.value?.parentElement?.querySelector('.map-toolbar')?.getBoundingClientRect().height ?? 100
    marker.bindPopup(content, { className: 'location-popup', maxWidth: 320, autoPanPaddingTopLeft: L.point(20, toolbarHeight + 20) })
    marker.addTo(markers)
    pinMarkersById.set(pin.id, marker)
  }
}
const statusLabels: Record<EwsStation['statusCode'], string> = {
  normal: 'Normal and active',
  warning: 'Danger',
  maintenance: 'Under repair',
  telemetry_inactive: 'Telemetry inactive',
  unknown: 'Unknown',
}
const typeLabels: Record<EwsStation['type'], string> = { flood: 'Flood', landslide: 'Landslide', tsunami: 'Tsunami' }
const iconBaseUrl = `${import.meta.env.BASE_URL}ews-icons/`
const iconStates: Record<EwsStation['statusCode'], string> = { normal: 'normal', warning: 'warning', maintenance: 'maintenance', telemetry_inactive: 'inactive', unknown: 'inactive' }
const legendGroups = [
  { type: 'landslide', statuses: ['telemetry_inactive', 'normal', 'warning', 'maintenance'] },
  { type: 'flood', statuses: ['telemetry_inactive', 'normal', 'warning', 'maintenance'] },
  { type: 'tsunami', statuses: ['telemetry_inactive', 'normal', 'maintenance'] },
] as const
const readings: { key: keyof EwsStation['readings']; label: string; unit: string }[] = [
  { key: 'waterLevelMeters', label: 'Water level', unit: 'm' },
  { key: 'rainfallMm', label: 'Rainfall', unit: 'mm' },
  { key: 'groundMovementCm', label: 'Ground movement', unit: 'cm' },
  { key: 'humidityPercent', label: 'Humidity', unit: '%' },
  { key: 'batteryVolts', label: 'Battery', unit: 'V' },
  { key: 'sensorBatteryVolts', label: 'Sensor battery', unit: 'V' },
  { key: 'hornOhms', label: 'Horn', unit: 'Ω' },
]
function renderEws() {
  if (!ewsLayers) return
  ewsLayers.clearLayers()
  ewsMarkersByKey.clear()
  for (const station of stations.value) {
    const iconState = iconStates[station.statusCode]
    const extension = iconState === 'warning' ? 'gif' : 'svg'
    const marker = L.marker([station.latitude, station.longitude], {
      title: `${station.name} — ${statusLabels[station.statusCode]}`,
      keyboard: true,
      icon:
        station.statusCode === 'unknown'
          ? L.divIcon({ className: 'ews-unknown-icon', html: '?', iconSize: [28, 28], iconAnchor: [14, 28], popupAnchor: [0, -28] })
          : L.icon({
              iconUrl: `${iconBaseUrl}${station.type}-${iconState}.${extension}`,
              iconSize: [32, 37],
              iconAnchor: [16, 37],
              popupAnchor: [0, -28],
            }),
    })
    const content = document.createElement('section')
    content.setAttribute('aria-label', 'Early warning station details')
    const heading = document.createElement('h2')
    heading.className = 'text-base font-semibold'
    heading.textContent = station.name
    content.append(heading)
    const status = document.createElement('p')
    status.className = 'mt-1 text-sm'
    status.textContent = `${typeLabels[station.type]} · ${statusLabels[station.statusCode]}`
    content.append(status)
    const list = document.createElement('dl')
    list.className = 'mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm'
    for (const reading of readings) {
      const value = station.readings[reading.key]
      if (value === null) continue
      const term = document.createElement('dt')
      term.textContent = reading.label
      const detail = document.createElement('dd')
      detail.textContent = `${value} ${reading.unit}`
      list.append(term, detail)
    }
    if (list.childElementCount) content.append(list)
    const updated = document.createElement('p')
    updated.className = 'mt-2 text-xs'
    updated.textContent = `Source update: ${station.sourceUpdatedAt && /^\d{4}-\d{2}-\d{2}/.test(station.sourceUpdatedAt) ? station.sourceUpdatedAt : 'Unavailable'}`
    content.append(updated)
    const toolbarHeight = host.value?.parentElement?.querySelector('.map-toolbar')?.getBoundingClientRect().height ?? 100
    marker.bindPopup(content, { className: 'location-popup', maxWidth: 320, autoPanPaddingTopLeft: L.point(20, toolbarHeight + 20) })
    L.circle(marker.getLatLng(), {
      radius: 1_000,
      pane: 'ews-ranges',
      stroke: false,
      fillColor: `url(#${detectionFillId})`,
      fillOpacity: 1,
      interactive: false,
      className: 'ews-detection-range',
    }).addTo(ewsLayers)
    marker.addTo(ewsLayers)
    ewsMarkersByKey.set(ewsStationSearchKey(station), marker)
  }
}
watch(pins, renderPins)
watch(stations, renderEws)
function retryTiles() {
  if (!tiles) return
  tileRetryFailed = false
  retryingTiles.value = true
  tiles.redraw()
  if (!tiles.isLoading()) retryingTiles.value = false
}
onMounted(() => {
  if (!host.value) return
  const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const bounds = L.latLngBounds([kalonganBoundingBox.south, kalonganBoundingBox.west], [kalonganBoundingBox.north, kalonganBoundingBox.east])
  const locationMap = L.map(host.value, { zoomAnimation: animate, fadeAnimation: animate, markerZoomAnimation: animate, zoomControl: false, zoomSnap: 0.25 })
  const initialZoom = Math.min(locationMap.getBoundsZoom(bounds, false, L.point(32, 32)), 15)
  map = locationMap.setView(kalonganCenter, initialZoom)
  map.createPane('gis-tiles').style.zIndex = '345'
  map.createPane('gis-polygons').style.zIndex = '350'
  gisPolygonRenderer = L.canvas({ pane: 'gis-polygons' })
  map.createPane('ews-ranges').style.zIndex = '360'
  map.createPane('gis-roads').style.zIndex = '405'
  map.createPane('gis-routes').style.zIndex = '410'
  const labelPane = map.createPane('gis-labels')
  labelPane.style.zIndex = '415'
  labelPane.style.pointerEvents = 'none'
  map.createPane('gis-points').style.zIndex = '420'
  const zoom = L.control.zoom({ position: 'bottomleft' })
  watch(
    mobile,
    (isMobile) => {
      if (isMobile) zoom.remove()
      else zoom.addTo(locationMap)
    },
    { immediate: true }
  )
  tiles = L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map)
  tiles.on('tileerror', () => {
    tileError.value = true
    tileRetryFailed = true
  })
  tiles.on('load', () => {
    if (!retryingTiles.value) return
    tileError.value = tileRetryFailed
    retryingTiles.value = false
  })
  gisGroup = L.layerGroup().addTo(map)
  gisDusunLabels = L.layerGroup()
  locationMap.on('zoomend', syncDusunLabelsVisibility)
  markers = L.layerGroup().addTo(map)
  ewsLayers = L.layerGroup().addTo(map)
  syncLocationPermission(locationPermission.value)
  observer = new ResizeObserver(() => map?.invalidateSize())
  observer.observe(host.value)
  renderPins()
  renderEws()
  renderGis()
})
onBeforeUnmount(() => {
  if (activeMoveEndHandler && map) map.off('moveend', activeMoveEndHandler)
  map?.off('zoomend', syncDusunLabelsVisibility)
  gisDusunLabels?.clearLayers()
  clearLocation()
  observer?.disconnect()
  deferCleanup(() => map?.remove())
})
</script>
<template>
  <div class="location-map absolute inset-0 isolate">
    <svg width="0" height="0" aria-hidden="true" class="pointer-events-none absolute text-info">
      <defs>
        <radialGradient :id="detectionFillId">
          <stop offset="72%" stop-color="currentColor" />
          <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
        </radialGradient>
      </defs>
    </svg>
    <div ref="host" class="absolute inset-0 z-0" aria-label="Location map" />
    <div class="map-toolbar pointer-events-none absolute inset-x-0 top-0 z-[510] px-5 py-5 text-on-surface sm:px-7 sm:py-6">
      <div class="map-atmosphere pointer-events-none absolute inset-x-0 -bottom-16 top-0" aria-hidden="true">
        <div />
        <div />
        <div />
      </div>
      <div class="map-toolbar-grid relative">
        <div class="map-toolbar-left pointer-events-auto order-1 flex min-w-0 items-center gap-1">
          <slot />
          <Button
            v-if="locationWarning"
            v-tippy="{ content: locationWarning, placement: 'bottom-start', trigger: 'mouseenter focus click', delay: 300, maxWidth: 260 }"
            type="button"
            kind="icon"
            variant="standard"
            color="warning"
            ariaLabel="Masalah lokasi"
            class="map-location-warning w-8 min-w-8"
          >
            <template #icon><Icon name="error-warning" /></template>
          </Button>
        </div>
        <div class="map-toolbar-search order-3 w-full">
          <MapSearch v-model:query="searchQuery" :results="searchResults" :mobile="mobile" @select="handleSearchSelect" />
        </div>
        <div class="map-toolbar-actions pointer-events-auto order-2 ml-auto flex flex-wrap items-center justify-end gap-2">
          <slot name="actions" />
        </div>
      </div>
    </div>
    <DialogRoot v-model:open="layersOpen" :modal="false">
      <div class="map-controls absolute flex items-end gap-2">
        <div v-if="showLocationAction || mapError || retryingMap" class="pointer-events-none absolute inset-x-0 bottom-12 z-[500] flex items-center justify-end gap-2" :inert="layersOpen">
          <div v-if="showLocationAction" class="pointer-events-auto min-w-0 flex-1">
            <Button
              type="button"
              variant="filled"
              class="w-full min-w-0 bg-secondary px-3 text-on-secondary after:bg-on-secondary-hover focus-visible:outline-secondary focus-visible:after:bg-on-secondary-active active:after:bg-on-secondary-active aria-disabled:bg-secondary aria-disabled:text-on-secondary"
              :soft-disabled="locationState === 'locating'"
              @click="locate"
            >
              <template #icon
                ><span aria-hidden="true"><Icon name="crosshair" /></span
              ></template>
              <span class="truncate" aria-live="polite">{{ locationState === 'locating' ? 'Mencari lokasi…' : 'Izinkan lokasi' }}</span>
            </Button>
          </div>
          <div v-if="mapError || retryingMap" class="pointer-events-auto size-10 shrink-0" :aria-busy="retryingMap">
            <Tooltip>
              <template #trigger>
                <Button
                  type="button"
                  kind="icon"
                  variant="filled"
                  color="warning"
                  ariaLabel="Refresh map data"
                  class="aria-disabled:bg-warning aria-disabled:text-on-warning"
                  :soft-disabled="retryingMap"
                  @click="retryMap"
                >
                  <template #icon><Icon name="refresh" :class="{ 'motion-safe:animate-spin': retryingMap }" /></template>
                </Button>
              </template>
              <template #content>{{ retryingMap ? 'Refreshing map data…' : mapError }}</template>
            </Tooltip>
          </div>
        </div>
        <div class="relative z-[500] min-w-0 flex-1 lg:w-64 lg:flex-none" :inert="layersOpen">
          <Card ref="legendCard" variant="elevated" color="surfaceContainer" class="w-full gap-0 p-0">
            <CollapsibleRoot v-model:open="legendOpen" class="flex flex-col-reverse">
              <CollapsibleTrigger
                class="group flex min-h-10 w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-on-surface/[8%] focus-visible:outline-none focus-visible:bg-on-surface/[8%]"
              >
                <span class="flex items-center gap-2"
                  ><span aria-hidden="true" class="inline-flex text-primary"><Icon name="map-2" size="lg" /></span>Legend</span
                >
                <span aria-hidden="true" class="inline-flex transition-transform duration-[400ms] ease-[cubic-bezier(0.16,1,0.3,1)] group-data-[state=open]:rotate-180 motion-reduce:transition-none">
                  <Icon name="arrow-up-s" />
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent class="legend-content">
                <div class="legend-items space-y-2 overflow-y-auto overscroll-contain border-b border-outline-variant/50 px-3 py-2 text-xs">
                  <section v-for="layer in gisLayers.filter((item) => gis.selected.value.includes(item.id))" :key="layer.id">
                    <h2 class="font-medium">{{ layer.label }}</h2>
                    <p v-if="layer.id === 'estimasi-penduduk'" class="mt-1">Estimasi berdasarkan luas permukiman.</p>
                    <ul class="mt-1 space-y-1">
                      <li v-for="entry in mapGisLegend(layer)" :key="entry.label" class="flex items-center gap-2">
                        <span
                          class="shrink-0"
                          :class="[
                            entry.symbol === 'point'
                              ? 'size-3 rounded-full border'
                              : entry.symbol === 'line'
                                ? 'h-1 w-5 rounded-full border'
                                : entry.symbol === 'outline'
                                  ? 'h-3 w-5 rounded-sm border-2'
                                  : 'h-3 w-5 rounded-sm border',
                            entry.dashed ? 'border-dashed' : '',
                          ]"
                          :style="{ backgroundColor: entry.symbol === 'outline' ? 'transparent' : entry.color, borderColor: entry.color }"
                        /><span>{{ entry.label }}</span>
                      </li>
                    </ul>
                  </section>
                  <section v-for="group in legendGroups" :key="group.type">
                    <h2 class="font-medium">{{ typeLabels[group.type] }}</h2>
                    <ul class="mt-1 space-y-1">
                      <li v-for="status in group.statuses" :key="status" class="flex items-center gap-2">
                        <img :src="`${iconBaseUrl}${group.type}-${iconStates[status]}.${status === 'warning' ? 'gif' : 'svg'}`" alt="" class="size-5 object-contain" />
                        <span>{{ statusLabels[status] }}</span>
                      </li>
                    </ul>
                  </section>
                  <div class="flex items-center gap-2"><span aria-hidden="true" class="ews-unknown-icon size-5">?</span><span>Unknown status</span></div>
                </div>
              </CollapsibleContent>
            </CollapsibleRoot>
          </Card>
        </div>
        <div ref="layersAnchor" class="map-layers relative z-[500] size-10 shrink-0">
          <div class="map-layers-surface pointer-events-none absolute bottom-0 right-0 overflow-hidden" :class="{ 'is-open': layersOpen }">
            <Transition name="map-layers-content">
              <DialogContent v-if="layersOpen" class="map-layers-panel absolute bottom-0 right-0 flex flex-col text-on-surface outline-none" @escape-key-down.prevent="closeLayers">
                <DialogDescription class="sr-only">Pilih lapisan yang ingin ditampilkan pada peta.</DialogDescription>
                <div class="min-h-0 flex-1 overflow-hidden">
                  <GisLayerPicker
                    v-model:expanded-groups="expandedGroups"
                    v-model:expanded-subgroups="expandedSubgroups"
                    :available="gis.available.value"
                    :selected="gis.selected.value"
                    :loading="gis.loading.value"
                    :loading-codes="gis.loadingCodes.value"
                    :error="gis.error.value"
                    @toggle="toggleGisLayer"
                    @toggle-group="toggleGisGroup"
                    @clear-all="clearAllGisLayers"
                    @retry="gis.refresh"
                  />
                </div>
                <footer class="flex shrink-0 items-center justify-between border-t border-outline-variant/50 pl-4">
                  <DialogTitle class="text-sm font-medium leading-5">Map layers</DialogTitle>
                  <Button type="button" kind="icon" variant="tonal" ariaLabel="Close map layers" class="map-layers-button border-0 focus-visible:outline-offset-[-3px]" @click="closeLayers" />
                </footer>
              </DialogContent>
            </Transition>
          </div>
          <DialogTrigger as-child>
            <Button
              v-show="!layersOpen"
              type="button"
              kind="icon"
              :variant="gis.selected.value.length ? 'tonal' : 'elevated'"
              ariaLabel="Map layers"
              class="map-layers-button border-0 focus-visible:outline-offset-[-3px]"
            />
          </DialogTrigger>
          <span class="map-layers-icon" :class="layersOpen || gis.selected.value.length ? 'text-on-secondary-container' : 'text-primary'" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">
              <MotionPath :initial="false" :animate="{ d: layersOpen ? 'M 6 6 L 9 9 L 12 12 L 15 15 L 18 18' : 'M 4 8 L 12 4 L 20 8 L 12 12 L 4 8' }" :transition="layersIconTransition" />
              <MotionPath :initial="false" :animate="{ d: layersOpen ? 'M 12 12 L 12 12 L 12 12' : 'M 4 12 L 12 16 L 20 12', opacity: layersOpen ? 0 : 1 }" :transition="layersIconTransition" />
              <MotionPath :initial="false" :animate="{ d: layersOpen ? 'M 6 18 L 12 12 L 18 6' : 'M 4 16 L 12 20 L 20 16' }" :transition="layersIconTransition" />
            </svg>
          </span>
          <span
            v-if="gis.selected.value.length && !layersOpen"
            aria-hidden="true"
            class="pointer-events-none absolute -right-1 -top-1 rounded-full bg-on-secondary-container px-1.5 text-[10px] font-semibold leading-4 text-secondary-container tabular-nums"
            >{{ gis.selected.value.length }}</span
          >
        </div>
      </div>
    </DialogRoot>
  </div>
</template>

<style scoped>
.location-map {
  --map-controls-bottom: var(--map-mobile-controls-bottom, calc(var(--mobile-navigation-pill-height, 56px) + env(safe-area-inset-bottom, 0px) + 1.75rem));
  --map-controls-left: max(1rem, env(safe-area-inset-left, 0px));
  --map-controls-right: max(1rem, env(safe-area-inset-right, 0px));
}
.map-controls {
  bottom: var(--map-controls-bottom);
  left: var(--map-controls-left);
  right: var(--map-controls-right);
}
.map-layers {
  --map-layers-width: min(22rem, calc(100vw - var(--map-controls-left) - var(--map-controls-right)));
  --map-layers-height: min(32rem, 68svh, calc(100svh - var(--map-controls-bottom) - env(safe-area-inset-top, 0px) - 7.5rem));
}
.map-layers-button {
  -webkit-tap-highlight-color: transparent;
}
.map-layers-icon {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
}
.map-layers-surface {
  width: 100%;
  height: 100%;
  border-radius: 1.25rem;
  transition:
    width 360ms cubic-bezier(0.22, 1, 0.36, 1),
    height 360ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 360ms ease,
    background-color 0s 360ms;
}
.map-layers-surface.is-open {
  @apply bg-surface-container;
  width: var(--map-layers-width);
  height: var(--map-layers-height);
  box-shadow: 0 12px 36px rgb(var(--md-sys-color-shadow) / 0.28);
  transition-delay: 0s;
}
.map-layers-panel {
  width: var(--map-layers-width);
  height: var(--map-layers-height);
  pointer-events: auto;
}
.map-layers-content-enter-active {
  transition: opacity 140ms ease 110ms;
}
.map-layers-content-leave-active {
  pointer-events: none;
  transition: opacity 120ms ease;
}
.map-layers-content-enter-from,
.map-layers-content-leave-to {
  opacity: 0;
}
.legend-items {
  max-height: min(26rem, 42svh, calc(100svh - var(--map-controls-bottom) - env(safe-area-inset-top, 0px) - 8rem));
}
@media (min-width: theme('screens.lg')) {
  .location-map {
    --map-controls-bottom: calc(env(safe-area-inset-bottom, 0px) + 1.5rem);
    --map-controls-right: max(0.75rem, env(safe-area-inset-right, 0px));
  }
  .map-controls {
    left: auto;
  }
  .map-layers {
    --map-layers-width: 22rem;
    --map-layers-height: min(42rem, 70svh, calc(100dvh - var(--map-controls-bottom) - env(safe-area-inset-top, 0px) - var(--app-toolbar-height, 0px) - 6.5rem));
  }
  .legend-items {
    max-height: min(26rem, calc(100svh - var(--map-controls-bottom) - env(safe-area-inset-top, 0px) - 14rem));
  }
}
.legend-content {
  overflow: hidden;
}
.legend-content[data-state='open'] {
  animation: legend-expand 400ms cubic-bezier(0.16, 1, 0.3, 1);
}
.legend-content[data-state='closed'] {
  animation: legend-collapse 350ms cubic-bezier(0.16, 1, 0.3, 1);
}
@keyframes legend-expand {
  from {
    height: 0;
    opacity: 0;
  }
  to {
    height: var(--reka-collapsible-content-height);
    opacity: 1;
  }
}
@keyframes legend-collapse {
  from {
    height: var(--reka-collapsible-content-height);
    opacity: 1;
  }
  to {
    height: 0;
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .legend-content {
    animation: none;
  }
  .map-layers-surface,
  .map-layers-content-enter-active,
  .map-layers-content-leave-active {
    transition: none;
  }
}

.map-toolbar {
  container-type: inline-size;
}
.map-toolbar-grid {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.75rem;
}
@container (min-width: 52rem) {
  .map-toolbar-grid {
    display: grid;
    grid-template-columns: auto minmax(15rem, 1fr) auto;
    align-items: center;
    gap: 0.75rem;
  }
  .map-toolbar-left {
    justify-self: start;
  }
  .map-toolbar-search {
    order: 2;
    width: 100%;
    max-width: 26rem;
    justify-self: center;
  }
  .map-toolbar-actions {
    order: 3;
    margin-left: 0;
    justify-self: end;
  }
}
@container (min-width: 68rem) {
  .map-toolbar-grid {
    grid-template-columns: minmax(0, 1fr) minmax(15rem, 26rem) minmax(0, 1fr);
  }
}
.map-atmosphere::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, rgb(0 0 0 / 0.12), transparent 70%), linear-gradient(to bottom, rgb(var(--md-sys-color-surface) / 0.72), rgb(var(--md-sys-color-surface) / 0));
}
.map-atmosphere > div {
  position: absolute;
  inset: 0;
  transform: translateZ(0);
  -webkit-mask-image: linear-gradient(to bottom, black 0%, black 40%, transparent 100%);
  mask-image: linear-gradient(to bottom, black 0%, black 40%, transparent 100%);
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
}
.map-atmosphere > div:nth-child(2) {
  -webkit-mask-image: linear-gradient(to bottom, black 0%, black 25%, transparent 65%);
  mask-image: linear-gradient(to bottom, black 0%, black 25%, transparent 65%);
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
}
.map-atmosphere > div:nth-child(3) {
  -webkit-mask-image: linear-gradient(to bottom, black 0%, transparent 40%);
  mask-image: linear-gradient(to bottom, black 0%, transparent 40%);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
}
@media (prefers-reduced-transparency: reduce) {
  .map-toolbar {
    background: rgb(var(--md-sys-color-surface));
  }
  .map-toolbar {
    container-type: inline-size;
  }
  .map-toolbar-grid {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
  }
  @container (min-width: 52rem) {
    .map-toolbar-grid {
      display: grid;
      grid-template-columns: auto minmax(15rem, 1fr) auto;
      align-items: center;
      gap: 0.75rem;
    }
    .map-toolbar-left {
      justify-self: start;
    }
    .map-toolbar-search {
      order: 2;
      width: 100%;
      max-width: 26rem;
      justify-self: center;
    }
    .map-toolbar-actions {
      order: 3;
      margin-left: 0;
      justify-self: end;
    }
  }
  @container (min-width: 68rem) {
    .map-toolbar-grid {
      grid-template-columns: minmax(0, 1fr) minmax(15rem, 26rem) minmax(0, 1fr);
    }
  }
  .map-atmosphere::after {
    display: none;
  }
  .map-atmosphere > div {
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}
</style>

<style>
.location-map .leaflet-ews-ranges-pane {
  opacity: 0.18;
}
.location-map .batas-dusun-label {
  pointer-events: none;
}
.location-map .batas-dusun-label-text {
  display: inline-block;
  transform: translate(-50%, -50%);
  white-space: nowrap;
  pointer-events: none;
  user-select: none;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.015em;
  line-height: 1.2;
  color: #5c1d0c;
  text-shadow:
    -1.5px -1.5px 0 rgb(253 252 248 / 0.96),
    1.5px -1.5px 0 rgb(253 252 248 / 0.96),
    -1.5px 1.5px 0 rgb(253 252 248 / 0.96),
    1.5px 1.5px 0 rgb(253 252 248 / 0.96),
    0 -1.5px 0 rgb(253 252 248 / 0.96),
    0 1.5px 0 rgb(253 252 248 / 0.96),
    -1.5px 0 0 rgb(253 252 248 / 0.96),
    1.5px 0 0 rgb(253 252 248 / 0.96),
    0 0 5px rgb(253 252 248 / 0.9);
}
.dark .location-map .batas-dusun-label-text {
  color: rgb(var(--md-sys-color-on-surface));
  text-shadow:
    -1.5px -1.5px 0 rgb(var(--md-sys-color-surface-container-lowest) / 0.92),
    1.5px -1.5px 0 rgb(var(--md-sys-color-surface-container-lowest) / 0.92),
    -1.5px 1.5px 0 rgb(var(--md-sys-color-surface-container-lowest) / 0.92),
    1.5px 1.5px 0 rgb(var(--md-sys-color-surface-container-lowest) / 0.92),
    0 -1.5px 0 rgb(var(--md-sys-color-surface-container-lowest) / 0.92),
    0 1.5px 0 rgb(var(--md-sys-color-surface-container-lowest) / 0.92),
    -1.5px 0 0 rgb(var(--md-sys-color-surface-container-lowest) / 0.92),
    1.5px 0 0 rgb(var(--md-sys-color-surface-container-lowest) / 0.92),
    0 0 5px rgb(var(--md-sys-color-surface-container-lowest) / 0.85);
}
.location-map .map-user-location {
  border: 2px solid white;
  border-radius: 50%;
  background: #1a73e8;
  box-shadow: 0 1px 4px #0005;
}
.ews-unknown-icon {
  display: grid;
  place-items: center;
  border: 2px solid white;
  border-radius: 50%;
  background: #374151;
  color: white;
  font-weight: 700;
}
.location-popup .leaflet-popup-content-wrapper,
.location-popup .leaflet-popup-tip {
  background: rgb(var(--md-sys-color-surface-container-lowest));
  color: rgb(var(--md-sys-color-on-surface));
}
.location-popup .leaflet-popup-content {
  margin: 1rem;
}
.location-popup a.leaflet-popup-close-button {
  color: rgb(var(--md-sys-color-on-surface));
}
.public-map-viewport .location-map {
  --map-mobile-controls-bottom: calc(env(safe-area-inset-bottom, 0px) + 2rem);
}
.public-map-viewport .map-toolbar {
  padding-top: calc(env(safe-area-inset-top, 0px) + 1.25rem);
  padding-left: max(1.25rem, env(safe-area-inset-left, 0px));
  padding-right: max(1.25rem, env(safe-area-inset-right, 0px));
}
.portal-map-viewport .map-atmosphere {
  display: none;
}
@media (max-width: 1023px) {
  .portal-map-viewport .map-toolbar {
    top: calc(3.5rem + env(safe-area-inset-top, 0px));
    padding-top: 0.625rem;
  }
}
.location-map .leaflet-bottom {
  bottom: env(safe-area-inset-bottom, 0px);
}
.location-map .leaflet-left {
  left: env(safe-area-inset-left, 0px);
}
.location-map .leaflet-right {
  right: env(safe-area-inset-right, 0px);
}
</style>
