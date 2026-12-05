import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  loadIdentity: vi.fn(),
  wideRef: { value: true },
}))

vi.mock('@vueuse/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vueuse/core')>()
  return {
    ...actual,
    useBreakpoints: () => ({
      greaterOrEqual: () => mocks.wideRef,
    }),
  }
})

vi.mock('@/framework/identity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/framework/identity')>()
  return {
    ...actual,
    loadIdentity: mocks.loadIdentity,
  }
})

import { identityStatus } from '@/framework/identity'
import PortalLayout from './portal.layout.vue'

let wrapper: VueWrapper | undefined

function createPortalRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: defineComponent({ template: '<div>Home</div>' }) },
      { path: '/map', name: 'map', meta: { fullBleed: true }, component: defineComponent({ template: '<div>Map</div>' }) },
      { path: '/create-report', name: 'create-report', component: defineComponent({ template: '<div>Report</div>' }) },
      { path: '/auth/login', name: 'auth-login', component: defineComponent({ template: '<div>Login</div>' }) },
      { path: '/dashboard', name: 'dashboard', component: defineComponent({ template: '<div>Dashboard</div>' }) },
    ],
  })
}

async function mountLayout(initialPath = '/') {
  const router = createPortalRouter()
  await router.push(initialPath)
  await router.isReady()
  wrapper = mount(PortalLayout, {
    attachTo: document.body,
    global: {
      plugins: [createPinia(), router],
    },
  })
  await flushPromises()
  return { router, wrapper }
}

beforeEach(() => {
  mocks.wideRef.value = true
  identityStatus.value = 'unknown'
  mocks.loadIdentity.mockReset()
  mocks.loadIdentity.mockImplementation(async () => {
    identityStatus.value = 'anonymous'
    return null
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.documentElement.className = 'light'
})

describe('portal layout', () => {
  it('renders Masuk for guests and switches to Admin when identity loads as authenticated', async () => {
    const view = await mountLayout('/')
    expect(view.wrapper.get('a[href="/auth/login"]').text()).toContain('Masuk')

    view.wrapper.unmount()
    mocks.loadIdentity.mockImplementationOnce(async () => {
      identityStatus.value = 'authenticated'
      return { userId: 'u1' }
    })

    const authed = await mountLayout('/')
    expect(authed.wrapper.get('a[href="/dashboard"]').text()).toContain('Admin')
  })

  it('collapses and expands the desktop sidebar and isolates map viewport classes to /map', async () => {
    const view = await mountLayout('/')
    const main = view.wrapper.get('main')
    expect(main.classes()).not.toContain('portal-map-viewport')

    await view.router.push('/map')
    await flushPromises()
    expect(view.wrapper.get('main').classes()).toContain('portal-map-viewport')
    expect(view.wrapper.get('main').classes()).toContain('public-map-viewport')

    const sidebar = view.wrapper.get('#portal-desktop-sidebar')
    const toggle = view.wrapper.get('#portal-sidebar-toggle')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(sidebar.attributes('inert')).toBeUndefined()

    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(sidebar.attributes('inert')).toBeDefined()
    expect(sidebar.attributes('aria-hidden')).toBe('true')
  })

  it('opens the mobile slide-over drawer, supports theme toggle, and closes on navigation', async () => {
    mocks.wideRef.value = false
    const view = await mountLayout('/')

    const trigger = view.wrapper.get('#portal-mobile-menu-trigger')
    await trigger.trigger('click')
    await flushPromises()

    const drawer = document.getElementById('portal-mobile-drawer')
    expect(drawer).not.toBeNull()
    expect(drawer?.textContent).toContain('Navigasi Utama')
    expect(drawer?.textContent).toContain('Eksplorasi Cepat Peta')
    expect(drawer?.textContent).toContain('Informasi')

    const themeButton = view.wrapper.findAll('button').find((button) => button.attributes('aria-label')?.includes('mode gelap'))
    expect(themeButton).toBeDefined()
    await themeButton!.trigger('click')
    expect(document.documentElement.className).toBe('dark')

    await view.router.push('/map?preset=progeo')
    await flushPromises()
    expect(document.getElementById('portal-mobile-drawer')).toBeNull()
  })

  it('clears the active quick-explore preset back to /map when clicked a second time', async () => {
    const view = await mountLayout('/map')
    const sidebar = view.wrapper.get('#portal-desktop-sidebar')
    const keterpaparanLink = sidebar.findAll('a').find((link) => link.text().includes('Keterpaparan'))
    expect(keterpaparanLink).toBeDefined()

    await keterpaparanLink!.trigger('click')
    await flushPromises()
    expect(view.router.currentRoute.value.fullPath).toBe('/map?preset=keterpaparan')
    expect(keterpaparanLink!.attributes('aria-current')).toBe('page')

    await keterpaparanLink!.trigger('click')
    await flushPromises()
    expect(view.router.currentRoute.value.fullPath).toBe('/map')
    expect(keterpaparanLink!.attributes('aria-current')).toBeUndefined()
  })
})
