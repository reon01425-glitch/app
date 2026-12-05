import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
  const { ref } = await import('vue')
  return {
    ...actual,
    useEwsStations: () => ({
      stations: ref([
        {
          type: 'landslide',
          name: 'EWS Kalongan 1',
          latitude: -7.135,
          longitude: 110.446,
          statusCode: 'normal',
          sourceUpdatedAt: null,
          readings: {
            waterLevelMeters: null,
            rainfallMm: null,
            groundMovementCm: null,
            humidityPercent: null,
            batteryVolts: null,
            sensorBatteryVolts: null,
            hornOhms: null,
          },
        },
      ]),
      state: ref<'loading' | 'ready' | 'error'>('ready'),
      errorMessage: ref(''),
      retry: vi.fn(),
    }),
  }
})

import HomeRoute from './index.route.vue'

let wrapper: VueWrapper | undefined

function mountHome() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: HomeRoute },
      { path: '/map', name: 'map', component: defineComponent({ template: '<div />' }) },
      { path: '/create-report', name: 'create-report', component: defineComponent({ template: '<div />' }) },
    ],
  })
  wrapper = mount(HomeRoute, {
    global: {
      plugins: [router],
    },
  })
  return wrapper
}

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches: false,
      media: '',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('portal landing page', () => {
  it('renders live public API metrics, preset deep links, and group availability counts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: [
                { code: 'bahaya', name: 'Bahaya', layers: ['bahaya'], available: true, featureCount: 12 },
                { code: 'jalur-evakuasi', name: 'Jalur Evakuasi', layers: ['jalur-evakuasi'], available: true, featureCount: 8 },
                { code: 'dusun-demografi', name: 'Demografi Dusun', layers: ['dusun-demografi', 'batas-dusun'], available: true, featureCount: 5 },
              ],
            }),
            { status: 200 }
          )
      )
    )
    mocks.getPins.mockResolvedValue(new Response(JSON.stringify([{ id: 'p1' }, { id: 'p2' }]), { status: 200 }))

    const view = mountHome()
    await flushPromises()

    expect(view.get('h1').text()).toBe('WebGIS Kebencanaan & Potensi Desa Kalongan')
    expect(view.text()).toContain('4 / 32 Lapisan GIS Tersedia')
    expect(view.text()).toContain('3 / 30 dataset GIS terunggah')
    expect(view.text()).toContain('1 Stasiun EWS')
    expect(view.text()).toContain('2 Titik Lokasi')
    expect(view.text()).toContain('Akses Terbuka Publik')
    expect(view.text()).toContain('Alur Evakuasi Dua Tahap')
    expect(view.text()).not.toContain('Durian')
    expect(view.find('a[href="/map?preset=jalur-evakuasi"]').exists()).toBe(true)

    const hrefs = view.findAll('a').map((link) => link.attributes('href'))
    expect(hrefs).toContain('/map')
    expect(hrefs).toContain('/create-report')
    expect(hrefs).toContain('/map?preset=batas-wilayah')
    expect(hrefs).toContain('/map?preset=bahaya')
    expect(hrefs).toContain('/map?preset=keterpaparan')
    expect(hrefs).toContain('/map?preset=kerentanan')
    expect(hrefs).toContain('/map?preset=jalur-evakuasi')
    expect(hrefs).toContain('/map?preset=tanah-musnah')
    expect(hrefs).toContain('/map?preset=progeo')
  })

  it('shows graceful error states with retry when public APIs fail without fabricating metrics', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('fail', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ code: 'bahaya', name: 'Bahaya', layers: ['bahaya'], available: true }],
          }),
          { status: 200 }
        )
      )
    vi.stubGlobal('fetch', fetchMock)
    mocks.getPins.mockResolvedValueOnce(new Response('fail', { status: 500 }))

    const view = mountHome()
    await flushPromises()

    expect(view.text()).toContain('Daftar lapisan GIS tidak dapat dimuat.')
    expect(view.text()).toContain('Data pin peta tidak dapat dimuat.')
    expect(view.text()).not.toContain('Lapisan GIS Tersedia')

    const retryButton = view.findAll('button').find((button) => button.text().includes('Coba lagi'))
    expect(retryButton).toBeDefined()
    await retryButton!.trigger('click')
    await flushPromises()

    expect(view.text()).toContain('1 / 32 Lapisan GIS Tersedia')
  })
})
