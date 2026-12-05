import { createFrameworkQueryClient, FrameworkPlugin, resetResourceRuntimeForTests } from '@southneuhof/loom'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const mocks = vi.hoisted(() => ({
  getPins: vi.fn(),
}))

vi.mock('@/framework/rpc', () => ({
  apiUrl: 'http://api.test/api/',
  rpc: {
    public: {
      'map-pins': {
        $get: mocks.getPins,
      },
    },
  },
}))

vi.mock('@/components/maps/useEwsStations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/maps/useEwsStations')>()
  return {
    ...actual,
    useEwsStations: () => ({
      stations: ref([]),
      state: ref<'loading' | 'ready' | 'error'>('ready'),
      errorMessage: ref(''),
      retry: vi.fn(),
    }),
  }
})

if (typeof SVGElement !== 'undefined' && !('createSVGRect' in SVGElement.prototype)) {
  Object.defineProperty(SVGElement.prototype, 'createSVGRect', {
    configurable: true,
    value: () => ({}),
  })
}

const { default: LocationMap } = await import('./LocationMap.vue')

const dusunDemografiGeoJson = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 1,
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [110.44, -7.13],
            [110.45, -7.13],
            [110.45, -7.14],
            [110.44, -7.14],
            [110.44, -7.13],
          ],
        ],
      },
      properties: {
        Id: '1',
        'NAMA DUSUN': 'Dsn. Bandungan',
        RW: '02',
        KK: 120,
        PENDUDUK: 410,
        KEPADATAN: 52,
        'PEN MISKIN': 8,
        BALITA: 25,
        LANSIA: 34,
        DISABILITA: 2,
        'IBU HAMIL': 4,
        'PEN LAKI': 202,
        'PEN WANITA': 208,
      },
    },
  ],
}

let wrapper: VueWrapper | undefined

function stubBrowserApis() {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })

  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
}

function createFetchMock() {
  return vi.fn(async (input: URL | RequestInfo) => {
    const href = String(input)
    if (href.endsWith('/public/gis-data')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              code: 'dusun-demografi',
              name: 'Demografi Dusun',
              layers: ['dusun-demografi', 'batas-dusun'],
              available: true,
            },
          ],
        }),
        { status: 200 }
      )
    }
    if (href.endsWith('/public/gis-data/dusun-demografi')) {
      return new Response(JSON.stringify(dusunDemografiGeoJson), { status: 200 })
    }
    return new Response('not found', { status: 404 })
  })
}

beforeEach(() => {
  stubBrowserApis()
  mocks.getPins.mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }))
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  resetResourceRuntimeForTests()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('LocationMap batas-dusun integration', () => {
  it('renders dashed outlines, zoom-gated dusun labels, concise popup, and search results, and shares cache with dusun-demografi', async () => {
    const fetchMock = createFetchMock()
    vi.stubGlobal('fetch', fetchMock)

    const container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 1280, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 800, configurable: true })
    document.body.append(container)

    const queryClient = createFrameworkQueryClient({ retry: 0, staleTime: 0 })
    wrapper = mount(LocationMap, {
      attachTo: container,
      global: {
        plugins: [[FrameworkPlugin, { queryClient }]],
      },
      props: {
        initialLayers: ['batas-dusun'],
      },
    })
    await flushPromises()

    expect(wrapper.find('.batas-dusun-label-text').text()).toBe('Dsn. Bandungan')
    expect(wrapper.find('.leaflet-gis-labels-pane').attributes('style')).toContain('pointer-events: none')

    const zoomOut = wrapper.find('.leaflet-control-zoom-out')
    expect(zoomOut.exists()).toBe(true)
    await zoomOut.trigger('click')
    await zoomOut.trigger('click')
    await zoomOut.trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.batas-dusun-label-text')).toHaveLength(0)

    const zoomIn = wrapper.find('.leaflet-control-zoom-in')
    await zoomIn.trigger('click')
    await zoomIn.trigger('click')
    await zoomIn.trigger('click')
    await flushPromises()
    expect(wrapper.find('.batas-dusun-label-text').text()).toBe('Dsn. Bandungan')

    const polygonPath = wrapper.find('.leaflet-gis-polygons-pane path')
    expect(polygonPath.exists()).toBe(true)
    expect(polygonPath.attributes('fill-opacity')).toBe('0')
    expect(polygonPath.attributes('stroke-dasharray')).toBe('6 4')

    const legendTrigger = wrapper.findAll('button').find((button) => button.text().includes('Legend'))
    expect(legendTrigger).toBeDefined()
    await legendTrigger!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Batas Dusun')
    expect(wrapper.find('.legend-items .border-dashed').exists()).toBe(true)

    await polygonPath.trigger('click')
    await flushPromises()
    const concisePopup = wrapper.find('.leaflet-popup-content')
    expect(concisePopup.text()).toContain('Dsn. Bandungan')
    expect(concisePopup.text()).toContain('RW')
    expect(concisePopup.text()).toContain('02')
    expect(concisePopup.text()).not.toContain('Kepala keluarga')

    const searchInput = wrapper.get('input[role="combobox"]')
    await searchInput.setValue('Bandungan')
    await flushPromises()
    expect(wrapper.text()).toContain('Dsn. Bandungan')
    expect(wrapper.text()).toContain('Dusun · RW 02')

    const layersTrigger = wrapper.get('button[aria-label="Map layers"]')
    await layersTrigger.trigger('click')
    await flushPromises()

    const progeoButton = wrapper.findAll('button').find((button) => button.text().includes('Progeo (Profil Dusun & Kesehatan)'))
    expect(progeoButton).toBeDefined()
    await progeoButton!.trigger('click')
    await flushPromises()

    const demografiCheckbox = wrapper.findAll('[role="checkbox"]').find((node) => node.text().includes('Demografi Dusun'))
    expect(demografiCheckbox).toBeDefined()
    await demografiCheckbox!.trigger('click')
    await flushPromises()

    const datasetCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/public/gis-data/dusun-demografi'))
    expect(datasetCalls).toHaveLength(1)

    const paths = wrapper.findAll('.leaflet-gis-polygons-pane path')
    expect(paths).toHaveLength(2)
    await paths[1]!.trigger('click')
    await flushPromises()
    const fullPopups = wrapper.findAll('.leaflet-popup-content')
    expect(fullPopups).toHaveLength(1)
    expect(fullPopups[0]!.text()).toContain('Dsn. Bandungan')
    expect(fullPopups[0]!.text()).toContain('Kepala keluarga')
    expect(fullPopups[0]!.text()).toContain('410')

    container.remove()
  })

  it('disables active preset layers and removes their map features when initialPreset clears', async () => {
    const fetchMock = createFetchMock()
    vi.stubGlobal('fetch', fetchMock)

    const container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 1280, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 800, configurable: true })
    document.body.append(container)

    const queryClient = createFrameworkQueryClient({ retry: 0, staleTime: 0 })
    wrapper = mount(LocationMap, {
      attachTo: container,
      global: {
        plugins: [[FrameworkPlugin, { queryClient }]],
      },
      props: {
        initialPreset: 'progeo',
      },
    })
    await flushPromises()

    expect(wrapper.findAll('.leaflet-gis-polygons-pane path')).toHaveLength(1)
    expect(wrapper.get('.map-layers').text()).toContain('1')

    await wrapper.setProps({ initialPreset: undefined })
    await flushPromises()

    expect(wrapper.findAll('.leaflet-gis-polygons-pane path')).toHaveLength(0)
    expect(wrapper.get('.map-layers').text()).not.toContain('1')

    await wrapper.setProps({ initialPreset: 'progeo' })
    await flushPromises()
    expect(wrapper.findAll('.leaflet-gis-polygons-pane path')).toHaveLength(1)

    container.remove()
  })
})
