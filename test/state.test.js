import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import {
  DEFAULT_TRANSPARENCY,
  DEFAULT_SETTINGS,
  DEFAULT_WALLPAPER_OPTIONS,
  MAX_EXTRA_FOLDERS,
  MAX_INTERVAL_SECONDS,
  MAX_STATE_BYTES,
  MAX_WALLPAPER_OVERRIDES,
  MIN_INTERVAL_SECONDS,
  StateStore,
  isValidId,
  normalizeSettings,
  normalizeState,
  normalizeTransparency,
  normalizeWallpaperOptions,
  resolveStatePath,
} from '../lib/state.js'

const tempRoots = []

async function tempDir() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wallpaper-state-'))
  tempRoots.push(root)
  return root
}

after(async () => {
  for (const root of tempRoots) await fs.rm(root, { recursive: true, force: true })
})

describe('normalizeSettings', () => {
  it('starts from defaults that keep everything off', () => {
    const settings = normalizeSettings()
    assert.deepEqual(settings, {
      enabled: false,
      steamPath: '',
      extraFolders: [],
      currentId: null,
      rotation: { enabled: false, intervalSeconds: 1800, order: 'random', ids: [] },
      rotateOnStartup: false,
      dim: 0,
      autoVeil: false,
      transparency: { topbar: 0.42, sidebar: 0.27, composer: 0, base: 0.47 },
      accentFromWallpaper: false,
      hiddenIds: [],
      wallpapers: {},
    })
    assert.equal(DEFAULT_SETTINGS.enabled, false)
  })

  it('keeps fields a patch does not mention', () => {
    const base = normalizeSettings({
      enabled: true,
      currentId: '123',
      dim: 0.5,
      autoVeil: true,
      rotation: { ids: ['123'] },
      wallpapers: { 123: { blur: 12, fit: 'zoom', zoom: 1.5, paused: true } },
    })
    const next = normalizeSettings({ rotation: { order: 'sequential' }, paused: false }, base)
    assert.equal(next.enabled, true)
    assert.equal(next.currentId, '123')
    assert.equal(next.dim, 0.5)
    assert.equal(next.autoVeil, true)
    assert.deepEqual(next.transparency, normalizeTransparency())
    assert.deepEqual(next.rotation.ids, ['123'])
    assert.equal(next.rotation.order, 'sequential')
    assert.equal('paused' in next, false)
    assert.deepEqual(next.wallpapers['123'], { color: null, blur: 12, fit: 'zoom', zoom: 1.5, positionX: 50, positionY: 50, paused: true, veilMode: 'inherit', autoVeil: false, dim: 0 })
  })

  it('clamps numbers and rejects unknown enums', () => {
    const settings = normalizeSettings({
      dim: 5,
      autoVeil: 'yes',
      rotation: { intervalSeconds: 1, order: 'spiral' },
      wallpapers: { 1: { blur: -3, fit: 'spiral', zoom: 99, positionX: -10, positionY: 200, paused: 'yes' } },
    })
    assert.equal(settings.dim, 0.9)
    assert.equal(settings.autoVeil, false)
    assert.deepEqual(settings.wallpapers['1'], { color: null, blur: 0, fit: 'cover', zoom: 4, positionX: 0, positionY: 100, paused: false, veilMode: 'inherit', autoVeil: false, dim: 0 })
    assert.equal(settings.rotation.intervalSeconds, MIN_INTERVAL_SECONDS)
    assert.equal(settings.rotation.order, 'random')
    assert.equal(normalizeSettings({ rotation: { intervalSeconds: 10 ** 9 } }).rotation.intervalSeconds, MAX_INTERVAL_SECONDS)
    assert.equal(normalizeSettings({ dim: '0.5' }).dim, 0)
  })

  it('normalizes the four region transparencies and hidden ids', () => {
    assert.deepEqual(normalizeTransparency(), DEFAULT_TRANSPARENCY)
    assert.deepEqual(normalizeTransparency({ topbar: 2, sidebar: -1, composer: 0.45678, base: 'x' }), {
      topbar: 1, sidebar: 0, composer: 0.4568, base: 0.47,
    })
    const base = normalizeSettings({ transparency: { topbar: 0.1, composer: 0.25 }, hiddenIds: ['1', '1', 'bad/id', 5] })
    assert.deepEqual(base.transparency, { topbar: 0.1, sidebar: 0.27, composer: 0.25, base: 0.47 })
    assert.deepEqual(base.hiddenIds, ['1'])
    const next = normalizeSettings({ rotation: { order: 'sequential' } }, base)
    assert.deepEqual(next.transparency, base.transparency)
    assert.deepEqual(next.hiddenIds, ['1'])
  })

  it('cleans ids, id lists and folder lists', () => {
    assert.equal(normalizeSettings({ currentId: null }).currentId, null)
    assert.equal(normalizeSettings({ currentId: ' 12345 ' }).currentId, '12345')
    assert.equal(normalizeSettings({ currentId: '../etc' }).currentId, null)
    assert.equal(normalizeSettings({ currentId: 'a\\b' }).currentId, null)
    const rotation = normalizeSettings({ rotation: { ids: ['1', '1', '2', 'bad/id', 3, 'x'.repeat(200)] } }).rotation
    assert.deepEqual(rotation.ids, ['1', '2'])
    const folders = normalizeSettings({ extraFolders: [' C:\\a ', 'C:\\a', '', 7, ...Array.from({ length: 40 }, (_, i) => `C:\\f${i}`)] }).extraFolders
    assert.equal(folders[0], 'C:\\a')
    assert.equal(new Set(folders).size, folders.length)
    assert.equal(folders.length, MAX_EXTRA_FOLDERS)
  })

  it('ignores non-object input', () => {
    assert.deepEqual(normalizeSettings(null), normalizeSettings())
    assert.deepEqual(normalizeSettings([1, 2]), normalizeSettings())
    assert.deepEqual(normalizeSettings('x'), normalizeSettings())
  })

  it('validates ids', () => {
    assert.equal(isValidId('3776778760'), true)
    assert.equal(isValidId('wallpaper-1'), true)
    assert.equal(isValidId(''), false)
    assert.equal(isValidId('.'), false)
    assert.equal(isValidId('..'), false)
    assert.equal(isValidId('__proto__'), false)
    assert.equal(isValidId('constructor'), false)
    assert.equal(isValidId('a/b'), false)
    assert.equal(isValidId('a\\b'), false)
    assert.equal(isValidId('a\u0000b'), false)
    assert.equal(isValidId('x'.repeat(65)), false)
  })

  it('normalizes per-wallpaper look overrides', () => {
    assert.deepEqual(normalizeWallpaperOptions(), DEFAULT_WALLPAPER_OPTIONS)
    assert.equal(normalizeWallpaperOptions({ color: '#ABC' }).color, '#aabbcc')
    assert.equal(normalizeWallpaperOptions({ color: null }).color, null)
    assert.equal(normalizeWallpaperOptions({ color: 'red' }, { ...DEFAULT_WALLPAPER_OPTIONS, color: '#112233' }).color, '#112233')
    assert.equal(normalizeWallpaperOptions({ blur: 99, fit: 'position', extra: true }).blur, 40)
    assert.equal(normalizeWallpaperOptions({ fit: 'nope' }).fit, 'cover')
    assert.equal(normalizeWallpaperOptions({ paused: true }).paused, true)
    assert.equal(normalizeWallpaperOptions({ paused: 'yes' }, { ...DEFAULT_WALLPAPER_OPTIONS, paused: true }).paused, true)
    assert.equal(normalizeWallpaperOptions({ paused: false }).paused, false)
    assert.equal('allowScripts' in normalizeWallpaperOptions({ allowScripts: true }), false)
    assert.equal(normalizeWallpaperOptions({ veilMode: 'custom', autoVeil: true, dim: 2 }).veilMode, 'custom')
    assert.equal(normalizeWallpaperOptions({ veilMode: 'custom', autoVeil: true, dim: 2 }).autoVeil, true)
    assert.equal(normalizeWallpaperOptions({ veilMode: 'custom', autoVeil: true, dim: 2 }).dim, 0.9)
  })

  it('merges wallpaper overrides per id and enforces the cap', () => {
    const base = normalizeSettings({
      wallpapers: { 1: { blur: 5, fit: 'contain' }, '../x': { blur: 2 } },
    })
    const next = normalizeSettings({ wallpapers: { 1: { color: '#ff0000' }, 2: { zoom: 2 } } }, base)
    assert.deepEqual(Object.keys(next.wallpapers).sort(), ['1', '2'])
    assert.equal(next.wallpapers['1'].blur, 5)
    assert.equal(next.wallpapers['1'].fit, 'contain')
    assert.equal(next.wallpapers['1'].color, '#ff0000')
    assert.equal(next.wallpapers['2'].zoom, 2)
    const paused = normalizeSettings({ wallpapers: { 1: { paused: true }, 2: { paused: false } } }, base)
    assert.equal(paused.wallpapers['1'].paused, true)
    assert.equal(paused.wallpapers['2'].paused, false)
    const many = {}
    for (let i = 0; i < MAX_WALLPAPER_OVERRIDES + 20; i++) many[String(i)] = { blur: 1 }
    assert.equal(Object.keys(normalizeSettings({ wallpapers: many }).wallpapers).length, MAX_WALLPAPER_OVERRIDES)
  })
})

describe('normalizeState', () => {
  it('drops unknown keys and clamps rotation bookkeeping', () => {
    const state = normalizeState({
      version: 8,
      settings: { enabled: true, secret: 'x' },
      rotation: { cursor: -4, lastPickedAt: 'soon', nextAt: 12.7 },
      extra: true,
    })
    assert.equal(state.settings.enabled, true)
    assert.equal('secret' in state.settings, false)
    assert.deepEqual(state.rotation, { cursor: 0, lastPickedAt: null, nextAt: 13 })
    assert.deepEqual(state.trust, {})
    assert.throws(() => normalizeState({ version: 99, settings: { enabled: true } }), error => error.code === 'unsupported-state-version')
  })

  it('migrates v1 presentation settings while keeping selection and rotation', () => {
    const state = normalizeState({
      version: 1,
      settings: {
        enabled: true,
        currentId: '42',
        dim: 0.6,
        paused: true,
        rotation: { enabled: true, ids: ['42', '7'] },
        wallpapers: { 42: { blur: 30 } },
      },
    })
    assert.equal(state.version, 9)
    assert.equal(state.settings.enabled, true)
    assert.equal(state.settings.currentId, '42')
    assert.deepEqual(state.settings.rotation.ids, ['42', '7'])
    assert.equal(state.settings.dim, 0)
    assert.equal(state.settings.autoVeil, false)
    assert.equal('paused' in state.settings, false)
    assert.deepEqual(state.settings.transparency, normalizeTransparency())
    assert.deepEqual(state.settings.hiddenIds, [])
    assert.deepEqual(state.settings.wallpapers['42'], { color: null, blur: 0, fit: 'cover', zoom: 1, positionX: 50, positionY: 50, paused: true, veilMode: 'inherit', autoVeil: false, dim: 0 })
  })

  it('migrates the v2 global pause to the wallpapers current at that time', () => {
    const state = normalizeState({
      version: 2,
      settings: {
        enabled: true,
        currentId: '42',
        paused: true,
        autoVeil: true,
        dim: 0.2,
        wallpapers: { 42: { blur: 12, fit: 'zoom', zoom: 1.5 }, 7: { color: '#ff0000' } },
      },
    })
    assert.equal(state.version, 9)
    assert.equal('paused' in state.settings, false)
    assert.equal(state.settings.dim, 0.2)
    assert.equal(state.settings.autoVeil, true)
    assert.deepEqual(state.settings.wallpapers['42'], { color: null, blur: 12, fit: 'zoom', zoom: 1.5, positionX: 50, positionY: 50, paused: true, veilMode: 'inherit', autoVeil: false, dim: 0 })
    assert.equal(state.settings.wallpapers['7'].paused, false)
    assert.equal(state.settings.wallpapers['7'].color, '#ff0000')
    assert.deepEqual(state.settings.transparency, normalizeTransparency())
  })

  it('upgrades v3 defaults without changing existing presentation settings', () => {
    const state = normalizeState({
      version: 3,
      settings: {
        enabled: true, currentId: '42', dim: 0.2, autoVeil: true,
        rotation: { enabled: true, ids: ['42'] },
        wallpapers: { 42: { blur: 6, paused: true } },
      },
    })
    assert.equal(state.version, 9)
    assert.equal(state.settings.dim, 0.2)
    assert.equal(state.settings.autoVeil, true)
    assert.equal(state.settings.wallpapers['42'].paused, true)
    assert.deepEqual(state.settings.transparency, normalizeTransparency())
    assert.deepEqual(state.settings.hiddenIds, [])
    assert.equal('readabilityFloor' in state.settings, false)
    assert.equal('titlebarTint' in state.settings, false)
  })

  it('upgrades v4/v5 states and drops the retired readability and title-bar fields', () => {
    const state = normalizeState({
      version: 4,
      settings: {
        enabled: true, currentId: '42', accentFromWallpaper: true,
        transparency: { topbar: 1, sidebar: 0.5, composer: 0.25, base: 0.75 },
        hiddenIds: [],
      },
    })
    assert.equal(state.version, 9)
    assert.equal(state.settings.accentFromWallpaper, true)
    assert.deepEqual(state.settings.transparency, { topbar: 1, sidebar: 0.5, composer: 0.25, base: 0.75 })
    assert.equal('readabilityFloor' in state.settings, false)
    assert.equal('titlebarTint' in state.settings, false)
    const v5 = normalizeState({
      version: 5,
      settings: {
        enabled: true, currentId: '42', readabilityFloor: false, titlebarTint: true,
        transparency: { topbar: 0.08, sidebar: 1, composer: 1, base: 1 },
        accentFromWallpaper: true, hiddenIds: ['7'],
      },
    })
    assert.equal(v5.version, 9)
    assert.equal('readabilityFloor' in v5.settings, false)
    assert.equal('titlebarTint' in v5.settings, false)
    assert.deepEqual(v5.settings.transparency, { topbar: 0.08, sidebar: 1, composer: 1, base: 1 })
    assert.equal(v5.settings.accentFromWallpaper, true)
    assert.deepEqual(v5.settings.hiddenIds, ['7'])
  })

  it('upgrades v7 options with per-wallpaper veil defaults and never converts retired script opt-in into trust', () => {
    const v6 = normalizeState({
      version: 7,
      settings: {
        enabled: true, currentId: '42',
        wallpapers: { 42: { blur: 6, paused: true, allowScripts: true } },
      },
      trust: { 42: { scripts: { rev: 'legacy', grantedAt: 1 } } },
    })
    assert.equal(v6.version, 9)
    assert.equal('allowScripts' in v6.settings.wallpapers['42'], false)
    assert.equal(v6.settings.wallpapers['42'].veilMode, 'inherit')
    assert.deepEqual(v6.trust, {})
    assert.equal(v6.settings.wallpapers['42'].paused, true)
    const explicit = normalizeState({
      version: 8,
      settings: { enabled: true, currentId: '42', wallpapers: { 42: { veilMode: 'custom', autoVeil: true, dim: 0.25 } } },
      trust: { 42: { scripts: { rev: 'm1', grantedAt: 12 }, network: null } },
    })
    assert.deepEqual(explicit.settings.wallpapers['42'], { color: null, blur: 0, fit: 'cover', zoom: 1, positionX: 50, positionY: 50, paused: false, veilMode: 'custom', autoVeil: true, dim: 0.25 })
    assert.equal(explicit.trust['42'].scripts.rev, 'm1')
  })

  it('migrates v8 states to v9 by dropping readabilityFloor and preserving every other field', () => {
    for (const readabilityFloor of [true, false]) {
      const state = normalizeState({
        version: 8,
        settings: {
          enabled: true, currentId: '42', readabilityFloor,
          steamPath: 'C:\\Steam', extraFolders: ['C:\\Wallpapers'],
          transparency: { topbar: 1, sidebar: 0.5, composer: 0.25, base: 0.75 },
          accentFromWallpaper: true, autoVeil: true, dim: 0.2,
          rotation: { enabled: true, intervalSeconds: 40, order: 'sequential', ids: ['42'] },
          rotateOnStartup: true, hiddenIds: ['7'],
          wallpapers: { 42: { color: '#112233', blur: 4, fit: 'contain' } },
        },
        trust: { 42: { scripts: { rev: 'm1', grantedAt: 12 }, network: null } },
      })
      assert.equal(state.version, 9)
      assert.equal('readabilityFloor' in state.settings, false)
      assert.equal(state.settings.enabled, true)
      assert.equal(state.settings.currentId, '42')
      assert.equal(state.settings.steamPath, 'C:\\Steam')
      assert.deepEqual(state.settings.extraFolders, ['C:\\Wallpapers'])
      assert.deepEqual(state.settings.transparency, { topbar: 1, sidebar: 0.5, composer: 0.25, base: 0.75 })
      assert.equal(state.settings.accentFromWallpaper, true)
      assert.equal(state.settings.autoVeil, true)
      assert.equal(state.settings.dim, 0.2)
      assert.deepEqual(state.settings.rotation, { enabled: true, intervalSeconds: 40, order: 'sequential', ids: ['42'] })
      assert.equal(state.settings.rotateOnStartup, true)
      assert.deepEqual(state.settings.hiddenIds, ['7'])
      assert.equal(state.settings.wallpapers['42'].blur, 4)
      assert.equal(state.trust['42'].scripts.rev, 'm1')
    }
  })

  it('drops removed wallpapers from current, rotation and startup rotation', () => {
    const state = normalizeState({
      version: 4,
      settings: {
        enabled: true, currentId: '42', hiddenIds: ['42', '7'],
        rotateOnStartup: true,
        rotation: { enabled: true, ids: ['42', '7'] },
        wallpapers: { 42: { blur: 4 } },
      },
    })
    assert.equal(state.settings.currentId, null)
    assert.equal(state.settings.enabled, false)
    assert.deepEqual(state.settings.rotation.ids, [])
    assert.equal(state.settings.rotation.enabled, false)
    assert.equal(state.settings.rotateOnStartup, false)
    assert.deepEqual(state.settings.hiddenIds, ['42', '7'])
    const partial = normalizeState({
      version: 4,
      settings: { enabled: true, currentId: '9', hiddenIds: ['7'], rotation: { enabled: true, ids: ['7', '9'] } },
    })
    assert.deepEqual(partial.settings.rotation.ids, ['9'])
    assert.equal(partial.settings.rotation.enabled, true)
    assert.equal(partial.settings.currentId, '9')
  })
})

describe('resolveStatePath', () => {
  it('uses DSH_HOME and DSH_PROFILE when present', () => {
    const file = resolveStatePath({ env: { DSH_HOME: 'C:\\home\\.dsh', DSH_PROFILE: 'desktop' }, homedir: 'C:\\users\\me', argv: [] })
    assert.equal(file, path.join('C:\\home\\.dsh', 'dsh-wallpaper', 'state-desktop.json'))
  })

  it('falls back to the profile directory name, then to a --profile argument', () => {
    const fromDir = resolveStatePath({ env: { DSH_PROFILE_DIR: 'C:\\home\\.dsh\\profiles\\web' }, homedir: 'C:\\users\\me', argv: [] })
    assert.equal(fromDir, path.join('C:\\users\\me', '.dsh', 'dsh-wallpaper', 'state-web.json'))
    const fromArgv = resolveStatePath({ env: {}, homedir: 'C:\\users\\me', argv: ['node', 'dsh', '--profile', 'C:\\users\\me\\.dsh\\profiles\\desktop'] })
    assert.equal(fromArgv, path.join('C:\\users\\me', '.dsh', 'dsh-wallpaper', 'state-desktop.json'))
  })

  it('ignores a --profile argument that does not point into <home>/profiles', () => {
    const file = resolveStatePath({ env: {}, homedir: 'C:\\users\\me', argv: ['node', 'dsh', '--profile', 'C:\\elsewhere\\desktop'] })
    assert.equal(file, path.join('C:\\users\\me', '.dsh', 'dsh-wallpaper', 'state-default.json'))
  })

  it('sanitizes the profile component', () => {
    const file = resolveStatePath({ env: { DSH_PROFILE: '../evil profile' }, homedir: 'C:\\users\\me', argv: [] })
    assert.equal(path.basename(file).startsWith('state-'), true)
    assert.equal(file.includes('..'), false)
    assert.equal(file.includes(' '), false)
  })
})

describe('StateStore', () => {
  it('round-trips settings and rotation state', async () => {
    const root = await tempDir()
    const file = path.join(root, 'nested', 'state-desktop.json')
    const store = new StateStore(file)
    await store.load()
    assert.equal(store.loaded, true)
    assert.equal(store.settings.enabled, false)
    store.settings = normalizeSettings({
      enabled: true,
      currentId: '42',
      autoVeil: true,
      transparency: { topbar: 0.1, sidebar: 0.55, composer: 0.2, base: 0.8 },
      hiddenIds: ['7'],
      rotation: { enabled: true, ids: ['42', '7'] },
      wallpapers: { 42: { color: '#ff8800', blur: 8, fit: 'position', zoom: 1.4, positionX: 70, paused: true } },
    })
    store.rotation = { cursor: 1, lastPickedAt: 123, nextAt: 456 }
    await store.save()

    const reloaded = new StateStore(file)
    await reloaded.load()
    assert.equal(reloaded.settings.enabled, true)
    assert.equal(reloaded.settings.currentId, '42')
    assert.equal(reloaded.settings.autoVeil, true)
    assert.deepEqual(reloaded.settings.transparency, { topbar: 0.1, sidebar: 0.55, composer: 0.2, base: 0.8 })
    assert.deepEqual(reloaded.settings.hiddenIds, ['7'])
    assert.deepEqual(reloaded.settings.rotation.ids, ['42'])
    assert.deepEqual(reloaded.settings.wallpapers['42'], { color: '#ff8800', blur: 8, fit: 'position', zoom: 1.4, positionX: 70, positionY: 50, paused: true, veilMode: 'inherit', autoVeil: false, dim: 0 })
    assert.deepEqual(reloaded.rotation, { cursor: 1, lastPickedAt: 123, nextAt: 456 })
    assert.equal(reloaded.quarantined, null)
  })

  it('quarantines a corrupt state file and starts clean', async () => {
    const root = await tempDir()
    const file = path.join(root, 'state.json')
    await fs.writeFile(file, '{ not json', 'utf8')
    const store = new StateStore(file)
    await store.load()
    assert.equal(store.settings.enabled, false)
    assert.ok(store.quarantined)
    assert.equal(await fs.readFile(store.quarantined, 'utf8'), '{ not json')
    await store.save()
    assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).version, 9)
  })

  it('quarantines an oversized state file', async () => {
    const root = await tempDir()
    const file = path.join(root, 'state.json')
    await fs.writeFile(file, 'x'.repeat(MAX_STATE_BYTES + 1), 'utf8')
    const store = new StateStore(file)
    await store.load()
    assert.ok(store.quarantined)
    assert.equal(store.settings.currentId, null)
  })

  it('leaves no temporary files behind', async () => {
    const root = await tempDir()
    const file = path.join(root, 'state.json')
    const store = new StateStore(file)
    await store.load()
    await store.save()
    await store.save()
    assert.deepEqual((await fs.readdir(root)).sort(), ['state.json'])
  })
})
