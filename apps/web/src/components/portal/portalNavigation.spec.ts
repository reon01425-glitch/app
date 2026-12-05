import { describe, expect, it } from 'vitest'
import { isGisGroupId } from '@/components/maps/gisCatalog'
import { isPortalNavItemActive, portalNavSections, portalPresetCards, resolvePortalNavTarget, resolvePortalPageContext } from './portalNavigation'

describe('portalNavigation', () => {
  it('maps every preset card and quick-explore nav item to a valid Drive GIS group', () => {
    const exploreSection = portalNavSections.find((section) => section.id === 'eksplorasi')
    expect(exploreSection).toBeDefined()
    for (const item of exploreSection!.items) {
      expect(item.preset).toBeDefined()
      expect(isGisGroupId(item.preset!)).toBe(true)
    }
    for (const card of portalPresetCards) {
      expect(isGisGroupId(card.groupId)).toBe(true)
    }
  })

  it('activates exactly one navigation item across root, anchors, map, and map presets', () => {
    const allItems = portalNavSections.flatMap((section) => section.items)
    const activeIds = (route: { path: string; query: Record<string, string>; hash: string }) => allItems.filter((item) => isPortalNavItemActive(item, route)).map((item) => item.id)

    expect(activeIds({ path: '/', query: {}, hash: '' })).toEqual(['beranda'])
    expect(activeIds({ path: '/', query: {}, hash: '#katalog-gis' })).toEqual(['katalog-gis'])
    expect(activeIds({ path: '/', query: {}, hash: '#tentang-kalongan' })).toEqual(['tentang-kalongan'])
    expect(activeIds({ path: '/map', query: {}, hash: '' })).toEqual(['peta'])
    expect(activeIds({ path: '/map', query: { preset: 'jalur-evakuasi' }, hash: '' })).toEqual(['preset-jalur-evakuasi'])
    expect(activeIds({ path: '/create-report', query: {}, hash: '' })).toEqual(['buat-laporan'])
  })

  it('resolves contextual header labels for portal routes and presets', () => {
    expect(resolvePortalPageContext({ path: '/', query: {}, hash: '' })).toBe('Beranda')
    expect(resolvePortalPageContext({ path: '/', query: {}, hash: '#katalog-gis' })).toBe('Katalog Layer GIS')
    expect(resolvePortalPageContext({ path: '/', query: {}, hash: '#tentang-kalongan' })).toBe('Tentang Kalongan')
    expect(resolvePortalPageContext({ path: '/map', query: {}, hash: '' })).toBe('Peta Interaktif')
    expect(resolvePortalPageContext({ path: '/map', query: { preset: 'progeo' }, hash: '' })).toBe('Peta · Progeo (Profil Dusun)')
  })

  it('toggles active quick-explore preset targets back to /map on repeat navigation', () => {
    const keterpaparan = portalNavSections.flatMap((section) => section.items).find((item) => item.id === 'preset-keterpaparan')!
    expect(resolvePortalNavTarget(keterpaparan, { path: '/', query: {}, hash: '' })).toEqual({ path: '/map', query: { preset: 'keterpaparan' } })
    expect(resolvePortalNavTarget(keterpaparan, { path: '/map', query: { preset: 'bahaya' }, hash: '' })).toEqual({ path: '/map', query: { preset: 'keterpaparan' } })
    expect(resolvePortalNavTarget(keterpaparan, { path: '/map', query: { preset: 'keterpaparan' }, hash: '' })).toEqual({ path: '/map' })
  })
})
