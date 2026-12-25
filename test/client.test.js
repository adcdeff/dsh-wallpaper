import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = await readFile(path.join(here, '..', 'client.js'), 'utf8')

const ReactStub = {
  createElement: (...args) => ({ args }),
  Fragment: 'Fragment',
  useCallback: fn => fn,
  useEffect() {},
  useId: () => 'id',
  useMemo: fn => fn(),
  useRef: () => ({ current: null }),
  useState: value => [value, () => {}],
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}

const statusPayload = {
  revision: 1,
  supported: true,
  settings: {
    enabled: false,
    steamPath: '',
    extraFolders: [],
    currentId: null,
    rotation: { enabled: false, intervalSeconds: 1800, order: 'random', ids: [] },
    rotateOnStartup: false,
    dim: 0,
    autoVeil: false,
    accentFromWallpaper: false,
    wallpapers: {},
  },
  current: null,
  rotation: { active: false, reason: null, count: 0, nextAt: null, lastPickedAt: null },
  library: { scannedAt: 0, count: 0, sources: [], weInstall: null, subscription: null, notes: [] },
  error: null,
}

function makeStyle() {
  const values = new Map()
  const priorities = new Map()
  return {
    colorScheme: '',
    getPropertyValue(name) { return values.get(name) ?? '' },
    getPropertyPriority(name) { return priorities.get(name) ?? '' },
    setProperty(name, value, priority = '') { values.set(name, String(value)); priorities.set(name, priority) },
    removeProperty(name) { values.delete(name); priorities.delete(name) },
  }
}

function makeElement(tag) {
  const attributes = new Map()
  return {
    tagName: String(tag).toUpperCase(),
    style: makeStyle(),
    dataset: {},
    children: [],
    textContent: '',
    removed: false,
    setAttribute(name, value) { attributes.set(name, String(value)) },
    getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null },
    hasAttribute(name) { return attributes.has(name) },
    removeAttribute(name) { attributes.delete(name) },
    append(...nodes) { this.children.push(...nodes) },
    remove() { this.removed = true },
  }
}

function makeSandbox() {
  const styles = []
  const listeners = { document: new Map(), window: new Map() }
  const addListener = (map, name, listener) => {
    if (!map.has(name)) map.set(name, new Set())
    map.get(name).add(listener)
  }
  const removeListener = (map, name, listener) => { if (map.has(name)) map.get(name).delete(listener) }
  const documentElement = {
    style: makeStyle(),
    hasAttribute: () => false,
    getAttribute: () => null,
  }
  const body = {
    style: makeStyle(),
    dataset: {},
    children: [],
    hasAttribute: () => false,
    append(element) { this.children.push(element); element.parentNode = this },
    insertBefore(element, reference) {
      const index = this.children.indexOf(reference)
      if (index >= 0) this.children.splice(index, 0, element)
      else this.children.push(element)
      element.parentNode = this
    },
  }
  const sandbox = {
    __DSH_WALLPAPER_TEST__: {},
    console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    AbortController,
    location: { origin: 'http://localhost' },
    MutationObserver: class {
      observe() {}
      disconnect() { this.disconnected = true }
    },
    fetch: async () => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(statusPayload)) }),
    document: {
      visibilityState: 'visible',
      head: { append(element) { if (element.tagName === 'STYLE') styles.push(element) } },
      documentElement,
      body,
      addEventListener(name, listener) { addListener(listeners.document, name, listener) },
      removeEventListener(name, listener) { removeListener(listeners.document, name, listener) },
      createElement(tag) {
        const element = makeElement(tag)
        if (element.tagName === 'STYLE') element.parentNode = { remove() {} }
        return element
      },
    },
  }
  sandbox.window = {
    __ModuleLoader__: { load: definition => sandbox.__registered.push(definition) },
    addEventListener(name, listener) { addListener(listeners.window, name, listener) },
    removeEventListener(name, listener) { removeListener(listeners.window, name, listener) },
    matchMedia: () => ({ matches: false }),
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
  }
  sandbox.__registered = []
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: 'client.js' })
  return { sandbox, styles, listeners, documentElement, body, plugin: sandbox.__registered[0].factory(() => ReactStub) }
}

function makeCtx() {
  const effects = []
  const registrations = []
  const listeners = []
  const dictionaries = []
  const intervals = []
  const theme = {
    getTheme: () => ({ active: { colorScheme: 'dark' } }),
    overrideTokens: () => () => {},
  }
  const services = {
    theme,
    layout: { selectPanel() {}, panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} } },
    timer: {
      interval: (callback, ms) => {
        const entry = { callback, ms, active: true }
        intervals.push(entry)
        return () => { entry.active = false }
      },
    },
    uiWorkspace: { pickDirectory: async () => null },
  }
  const ctx = {
    theme,
    locale: {
      register: (ns, dicts) => {
        dictionaries.push({ ns, dicts })
        return () => {}
      },
      bind: () => (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
    },
    slots: {
      inject(key, callback) {
        const dispose = callback()
        return () => dispose()
      },
      register(options, component) {
        registrations.push({ ...options, component })
        return () => {}
      },
    },
    effect(fn, label) {
      const dispose = fn()
      effects.push({ label, dispose })
      return dispose
    },
    on(name, listener) {
      const entry = { name, listener }
      listeners.push(entry)
      return () => {
        const index = listeners.indexOf(entry)
        if (index >= 0) listeners.splice(index, 1)
      }
    },
    get: name => services[name],
  }
  return { ctx, effects, registrations, listeners, dictionaries, intervals }
}

let surface

/** Values created inside the vm realm have foreign prototypes; compare their JSON shape. */
function plain(value) {
  return JSON.parse(JSON.stringify(value))
}

before(() => {
  surface = makeSandbox().sandbox.__DSH_WALLPAPER_TEST__.surface
})

describe('client module', () => {
  it('registers one lazy factory that returns a plugin', () => {
    const { sandbox, plugin } = makeSandbox()
    assert.equal(sandbox.__registered.length, 1)
    assert.equal(sandbox.__registered[0].id, 'dsh-wallpaper')
    assert.deepEqual(plain(plugin.inject), ['slots', 'locale', 'theme', 'layout'])
    assert.equal(typeof plugin.apply, 'function')
  })

  it('registers the sidebar launcher, sidebar entry and library overlay slots, and cleans up', async () => {
    const { plugin, documentElement, body, listeners } = makeSandbox()
    const { ctx, effects, registrations, listeners: ctxListeners, dictionaries, intervals } = makeCtx()
    plugin.apply(ctx)
    await new Promise(resolve => setTimeout(resolve, 20))

    assert.equal(dictionaries.length, 1)
    assert.equal(dictionaries[0].ns, 'dsh-wallpaper')
    assert.deepEqual(Object.keys(dictionaries[0].dicts).sort(), ['en', 'zh'])

    assert.deepEqual(
      registrations.map(entry => [entry.name, entry.key ?? entry.id, entry.order]),
      [
        ['main', 'dsh-wallpaper', undefined],
        ['sidebar.panellist', 'dsh-wallpaper', 90],
        ['shell.overlay', 'dsh-wallpaper.library', 60],
      ],
    )
    assert.ok(registrations.every(entry => typeof entry.component === 'function'))
    assert.deepEqual(ctxListeners.map(entry => entry.name), ['theme/change'])
    assert.ok(intervals.some(entry => entry.ms === 5000 && entry.active))
    assert.ok(listeners.document.get('visibilitychange')?.size >= 1)
    assert.ok(listeners.window.get('focus')?.size >= 1)
    assert.equal(documentElement.hasAttribute('data-dsh-skin'), false)
    assert.equal(body.dataset.dshWallpaper, undefined)

    for (const effect of [...effects].reverse()) if (typeof effect.dispose === 'function') effect.dispose()
    assert.equal(intervals.every(entry => entry.active === false), true)
    assert.equal(ctxListeners.length, 0)
    assert.equal(listeners.document.get('visibilitychange')?.size ?? 0, 0)
    assert.equal(listeners.window.get('focus')?.size ?? 0, 0)
    assert.equal(body.dataset.dshWallpaper, undefined)
  })

  it('exposes the v0.4 renderer routes and keeps legacy filter fields out of the client', () => {
    assert.deepEqual(Object.keys(surface.constants.ROUTES).sort(), [
      'asset', 'health', 'library', 'options', 'preview', 'remove', 'rescan', 'select', 'settings', 'status', 'storageRetry', 'trust', 'vendor',
    ])
    assert.equal('ratingFilter' in statusPayload.settings, false)
    assert.equal('maxWidth' in statusPayload.settings, false)
    assert.equal('paused' in statusPayload.settings, false)
    assert.equal(surface.DEFAULT_OPTIONS.paused, false)
    assert.equal(surface.DEFAULT_OPTIONS.blur, 0)
  })

  it('declares compatibility with the DSH 0.4 runtime and its updated light palette', async () => {
    const manifest = JSON.parse(await readFile(path.join(here, '..', 'package.json'), 'utf8'))
    assert.equal(manifest.version, '0.13.4')
    assert.equal(manifest.engines.dsh, '^0.4.0-alpha.1')
    assert.equal(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-workspace'), true)
    const tokens = plain(surface.constants.SURFACE_TOKENS)
    for (const name of [
      '--dsw-alias-bg-module-platform',
      '--dsw-alias-bg-multi-select',
      '--dsw-alias-markdown-placeholder',
      '--dsw-specific-selector',
    ]) assert.deepEqual(tokens[name].light, [245, 246, 247], name)
    assert.deepEqual(tokens['--dsw-specific-sidebar-fill'].light, [249, 250, 251])
  })

  it('keeps the settings scroller on an opaque ground and contains bottom overscroll', () => {
    const { plugin, styles } = makeSandbox()
    const { ctx, effects } = makeCtx()
    plugin.apply(ctx)
    const css = styles.map(style => style.textContent).join('\n')
    const rule = /\.dshw-modal-body\{([^}]*)\}/.exec(css)?.[1] ?? ''
    for (const declaration of [
      'overflow-y:auto;',
      'overflow-x:hidden;',
      'overscroll-behavior:contain;',
      'scrollbar-gutter:stable;',
      'background:var(--dshw-panel);',
      'will-change:scroll-position;',
      'transform:translateZ(0);',
      'contain:paint;',
      'overflow-anchor:none;',
    ]) assert.ok(rule.includes(declaration), declaration)
    for (const effect of [...effects].reverse()) if (typeof effect.dispose === 'function') effect.dispose()
  })
})

describe('pure helpers', () => {
  it('solves the veil opacity from luminance, scheme and extra dim', () => {
    assert.equal(surface.solveVeilAlpha('light', 0.2, 0), 0.286)
    assert.equal(surface.solveVeilAlpha('light', 0.9, 0), 0)
    assert.equal(surface.solveVeilAlpha('light', 1, 0), 0)
    assert.equal(surface.solveVeilAlpha('dark', 0.01, 0), 0)
    assert.equal(surface.solveVeilAlpha('dark', 1, 0), 0.763)
    assert.equal(surface.solveVeilAlpha('dark', 0.5, 0), 0.522)
    assert.equal(surface.solveVeilAlpha('light', 0, 0.9), 0.9)
    assert.equal(surface.solveVeilAlpha('light', 0.2, 0.35), 0.35)
  })

  it('uses only the manual veil by default and auto veil only when explicitly enabled', () => {
    assert.equal(surface.veilAlpha({ settings: { dim: 0, autoVeil: false } }, 'dark', 1), 0)
    assert.equal(surface.veilAlpha({ settings: { dim: 0.2, autoVeil: false } }, 'dark', 1), 0.2)
    assert.equal(surface.veilAlpha({ settings: { dim: 0.2, autoVeil: false } }, 'light', 0), 0.2)
    assert.equal(surface.veilAlpha({ settings: { dim: 0.35, autoVeil: true } }, 'dark', 1), 0.763)
    assert.equal(surface.veilAlpha({ settings: { dim: 0, autoVeil: true } }, 'light', 1), 0)
  })

  it('builds CSS transforms for alignment modes', () => {
    assert.equal(surface.transformFor({ fit: 'cover' }), 'none')
    assert.equal(surface.transformFor({ fit: 'contain' }), 'none')
    assert.equal(surface.transformFor({ fit: 'stretch' }), 'none')
    assert.equal(surface.transformFor({ fit: 'zoom', zoom: 1.5 }), 'scale(1.5)')
    assert.equal(
      surface.transformFor({ fit: 'position', zoom: 1.2, positionX: 60, positionY: 40 }),
      'translate(-10.00%, 10.00%) scale(1.2)',
    )
  })

  it('searches across title, description and tags, then sorts the results', () => {
    const items = [
      { id: '1', title: 'Beta scene', description: 'calm ocean', tags: ['Sea'], subscribedAt: 100 },
      { id: '2', title: 'Alpha video', description: 'night city', tags: ['Neon'], subscribedAt: 300 },
      { id: '3', title: 'Gamma scene', description: 'forest rain', tags: ['Green'], subscribedAt: null },
    ]
    assert.deepEqual(plain(surface.filterLibrary(items, '', 'name').map(item => item.id)), ['2', '1', '3'])
    assert.deepEqual(plain(surface.filterLibrary(items, '', 'recent').map(item => item.id)), ['2', '1', '3'])
    assert.deepEqual(plain(surface.filterLibrary(items, 'OCEAN', 'name').map(item => item.id)), ['1'])
    assert.deepEqual(plain(surface.filterLibrary(items, 'neon', 'name').map(item => item.id)), ['2'])
    assert.deepEqual(plain(surface.filterLibrary(items, 'scene', 'recent').map(item => item.id)), ['1', '3'])
    assert.deepEqual(plain(surface.filterLibrary(items, 'missing', 'name')), [])
    assert.deepEqual(plain(surface.filterLibrary(items, '', 'name')).map(item => item.id).sort(), ['1', '2', '3'])
  })

  it('keeps the accent visible on the page and rejects grays', () => {
    assert.equal(surface.adjustAccent('#808080', 'light'), null)
    assert.equal(surface.adjustAccent('#000000', 'dark'), null)
    assert.equal(surface.adjustAccent('nope', 'light'), null)
    const light = surface.adjustAccent('#00ffff', 'light')
    const dark = surface.adjustAccent('#00ffff', 'dark')
    assert.match(light, /^#[0-9a-f]{6}$/)
    assert.match(dark, /^#[0-9a-f]{6}$/)
    assert.notEqual(light, dark)
  })

  it('fits sampled accents to contrast-checked palette tokens', () => {
    const light = surface.fitAccentColor('#2478d8', 'light')
    const dark = surface.fitAccentColor('#2478d8', 'dark')
    assert.ok(light && dark)
    assert.ok(surface.contrastRatio(light.rgb, [255, 255, 255]) >= 4.5)
    assert.ok(surface.contrastRatio(dark.rgb, [53, 54, 56]) >= 4.5)
    assert.ok(surface.contrastRatio(dark.rgb, [21, 21, 23]) >= 4.5)
    const tokens = surface.accentTokensFor('#2478d8')
    assert.ok(tokens['--dsw-alias-brand-primary'])
    assert.ok(tokens['--dsw-alias-link'])
    assert.ok(tokens['--dsw-alias-state-business-primary'])
    assert.equal(tokens['--dsw-alias-link'].light, tokens['--dsw-alias-brand-primary'].light)
    assert.equal(surface.accentTokensFor('#777777'), null)
    assert.equal(surface.accentTokensFor('not-a-color'), null)
  })

  it('extracts a dominant chromatic accent from pixels and ignores grayscale', () => {
    const pixels = new Uint8ClampedArray(16 * 4)
    for (let i = 0; i < 16; i++) { pixels.set([22, 86, 215, 255], i * 4) }
    const accent = surface.extractAccentFromPixels(pixels)
    assert.match(accent, /^#[0-9a-f]{6}$/)
    const gray = new Uint8ClampedArray(16 * 4).fill(128)
    assert.equal(surface.extractAccentFromPixels(gray), null)
    assert.equal(surface.extractAccentFromPixels(new Uint8ClampedArray(0)), null)
  })

  it('converts colors, luminance and Wallpaper Engine color values', () => {
    assert.equal(surface.relativeLuminance(0, 0, 0), 0)
    assert.ok(Math.abs(surface.relativeLuminance(255, 255, 255) - 1) < 1e-6)
    assert.equal(surface.hexToWeColor('#ff8000'), '1.0000 0.5020 0.0000')
    assert.equal(surface.hexToWeColor('nope'), null)
  })

  it('converts rotation intervals', () => {
    assert.deepEqual(plain(surface.splitInterval(1800)), { amount: 30, unit: 'minutes' })
    assert.deepEqual(plain(surface.splitInterval(7200)), { amount: 2, unit: 'hours' })
    assert.deepEqual(plain(surface.splitInterval(45)), { amount: 45, unit: 'seconds' })
    assert.equal(surface.toSeconds(2, 'hours'), 7200)
    assert.equal(surface.toSeconds(30, 'minutes'), 1800)
    assert.equal(surface.toSeconds(45, 'seconds'), 45)
    assert.equal(surface.toSeconds('x', 'seconds'), 0)
  })

  it('derives four region fills from transparency values', () => {
    const opaque = surface.regionFills({ topbar: 0, sidebar: 0, composer: 0, base: 0 })
    assert.equal(opaque.topbar.dark, 'rgba(27,27,28,1)')
    assert.equal(opaque.sidebar.light, 'rgba(249,250,251,1)')
    assert.equal(opaque.composer.dark, 'rgba(44,44,46,1)')
    assert.equal(opaque.base.light, 'rgba(255,255,255,1)')
    const clear = surface.regionFills({ topbar: 1, sidebar: 1, composer: 1, base: 1 })
    assert.equal(clear.topbar.dark, 'rgba(27,27,28,0)')
    assert.equal(clear.composer.light, 'rgba(255,255,255,0)')
    const defaults = surface.regionFills()
    assert.equal(defaults.base.dark, 'rgba(21,21,23,0.53)')
    assert.equal(defaults.sidebar.dark, 'rgba(27,27,28,0.73)')
    assert.equal(defaults.composer.dark, 'rgba(44,44,46,1)')
    const css = surface.regionCssText({ settings: { transparency: { topbar: 1, sidebar: 0, composer: 0.5, base: 0 } } }, 'light')
    assert.ok(css.includes('--dshw-fill-topbar:rgba(249,250,251,0)'))
    assert.ok(css.includes('--dshw-fill-sidebar:rgba(249,250,251,1)'))
    assert.ok(css.includes('[data-composer-card]{background:var(--dshw-fill-composer)!important;'))
    assert.ok(css.includes('--dsw-alias-bg-layer-2:rgba(255,255,255,0.5);'))
    assert.ok(css.includes('[data-dshw-readable-surface]:not(.dshw-root){'))
    assert.ok(css.includes('--dsw-alias-bg-layer-2:rgba(255,255,255,1);'))
    assert.ok(css.includes('[data-dshw-readable-solid]:not(.dshw-root){background:rgba(255,255,255,1)!important}'))
    assert.equal(css.includes('[role="dialog"]'), false)
    assert.ok(css.includes('--dsw-alias-bg-layer-2:rgba(255,255,255,1);'))
    assert.ok(css.includes('--dsw-alias-settings-card-fill:rgba(255,255,255,1);'))
    assert.ok(css.includes('[data-dshw-dialog-mask]{inset:0!important}'))
    assert.equal(css.includes('--dsw-specific-menu:'), false)
    assert.equal(css.includes('--dsw-alias-tooltip-bg:'), false)
  })

  it('covers inner surface tokens and keeps floating-UI protection always on', () => {
    const opaque = surface.surfaceColor('--dsw-alias-bg-layer-2', 'dark', 0)
    assert.equal(opaque, 'rgba(44,44,46,1)')
    const clear = surface.surfaceColor('--dsw-alias-bg-layer-2', 'dark', 1)
    assert.equal(clear, 'rgba(44,44,46,0)')
    const scoped = surface.scopedSurfaceTokens(0.5, 'light')
    assert.ok(scoped.includes('--dsw-alias-button-elevated-fill:rgba(255,255,255,0.5);'))
    assert.ok(scoped.includes('--dsw-specific-selector:rgba(245,246,247,0.5);'))
    assert.equal(scoped.includes('--dsw-specific-menu:'), false)
    assert.equal(scoped.includes('--dsw-alias-tooltip-bg:'), false)
    // A legacy readabilityFloor:false in status cannot disable floating-UI protection.
    const legacy = surface.regionCssText({ settings: { transparency: { base: 1 }, readabilityFloor: false } }, 'dark')
    assert.ok(legacy.includes('[data-dshw-readable-surface]:not(.dshw-root){'))
    assert.ok(legacy.includes('--dsw-alias-bg-layer-2:rgba(44,44,46,1);'))
    assert.ok(legacy.includes('[data-dshw-readable-solid]:not(.dshw-root){background:rgba(44,44,46,1)!important}'))
    assert.equal(legacy.includes('[data-dshw-dialog-panel]'), false)
  })

  it('never fades floating overlay tokens with main-page transparency', () => {
    const tokens = surface.tokenOverridesFor({
      settings: {
        transparency: { topbar: 1, sidebar: 1, composer: 1, base: 1 },
        accentFromWallpaper: false,
      },
    })
    for (const name of [
      '--dsw-alias-bg-overlay', '--dsw-specific-menu', '--dsw-menu-surface-fill',
      '--dsw-alias-menu-group-header-fill', '--dsw-alias-hovercard-bg',
      '--dsw-alias-toast-bg', '--dsw-alias-tooltip-bg',
    ]) assert.equal(name in tokens, false, name)
    assert.equal(tokens['--dsw-alias-bg-base'].dark, 'rgba(21,21,23,0)')
    assert.equal(tokens['--dsw-alias-bg-layer-2'].dark, 'rgba(44,44,46,0)')
    assert.equal(tokens['--dsw-specific-sidebar-fill'].dark, 'rgba(27,27,28,0)')
  })

  it('keeps the top-bar fill plain while retaining top-bar transparency', () => {
    const status = {
      settings: { transparency: { topbar: 0.42 }, wallpapers: { 1: { color: '#e53935' } } },
      current: { id: '1', schemeColor: '#00aaff' },
    }
    assert.ok(surface.regionCssText(status, 'dark').includes('--dshw-fill-topbar:rgba(27,27,28,0.58)'))
    assert.ok(surface.regionCssText(status, 'light').includes('--dshw-fill-topbar:rgba(249,250,251,0.58)'))
    assert.equal('setting.titlebarTint' in surface.dictionaries.en, false)
    assert.equal('setting.titlebarTint' in surface.dictionaries.zh, false)
    assert.equal(surface.dictionaries.en['library.select'], 'Select')
    assert.equal(surface.dictionaries.zh['library.select'], '选择')
    assert.equal('setting.readabilityFloor' in surface.dictionaries.en, false)
    assert.equal('setting.readabilityFloor' in surface.dictionaries.zh, false)
    assert.equal(source.includes('readabilityFloor'), false)
  })

  it('sizes the floating library window and caps the grid at six columns', () => {
    const geometry = surface.defaultWindowGeometry(1920, 1080, 40)
    assert.deepEqual(plain(geometry), { x: 480, y: 220, w: 960, h: 680 })
    assert.equal(surface.gridColumnsForWidth(1200), 6)
    assert.equal(surface.gridColumnsForWidth(1920), 6)
    assert.equal(surface.gridColumnsForWidth(950), 6)
    assert.equal(surface.gridColumnsForWidth(949), 5)
    assert.equal(surface.gridColumnsForWidth(780), 5)
    assert.equal(surface.gridColumnsForWidth(620), 4)
    assert.equal(surface.gridColumnsForWidth(480), 3)
    assert.equal(surface.gridColumnsForWidth(479), 2)
    assert.equal(surface.gridColumnsForWidth(300), 1)
    assert.deepEqual(plain(surface.clampWindowGeometry({ x: -500, y: -500, w: 9999, h: 9999 }, 1280, 800, 40)), { x: -500, y: 24, w: 1264, h: 744 })
    assert.deepEqual(plain(surface.clampWindowGeometry({ x: 1200, y: 700, w: 1200, h: 800 }, 1280, 800, 40)), { x: 1184, y: 700, w: 1200, h: 744 })
    assert.deepEqual(plain(surface.clampWindowGeometry({ x: -5000, y: 5000, w: 960, h: 680 }, 1280, 800, 40)), { x: -864, y: 756, w: 960, h: 680 })
  })

  it('ships the same keys in both dictionaries', () => {
    assert.deepEqual(plain(Object.keys(surface.dictionaries.en).sort()), plain(Object.keys(surface.dictionaries.zh).sort()))
    assert.ok(Object.keys(surface.dictionaries.en).length > 80)
  })

  it('fits dedicated white-ink fills for buttons and keeps them distinct from bright accents', () => {
    const rgbOf = hex => [0, 2, 4].map(offset => parseInt(hex.slice(1 + offset, 3 + offset), 16))
    for (const source of ['#2478d8', '#00ffff', '#e53935', '#4d6bfe', '#f5c542', '#7c3aed']) {
      const tokens = surface.accentTokensFor(source)
      assert.ok(tokens, source)
      const fill = tokens['--dsw-alias-button-info-fill']
      const hover = tokens['--dsw-alias-button-info-hover']
      assert.ok(fill && hover, source)
      for (const scheme of ['light', 'dark']) {
        assert.ok(surface.contrastRatio(rgbOf(fill[scheme]), [255, 255, 255]) >= 4.5, `${source} ${scheme} fill`)
        assert.ok(surface.contrastRatio(rgbOf(hover[scheme]), [255, 255, 255]) >= 4.5, `${source} ${scheme} hover`)
      }
      assert.notEqual(fill.dark, tokens['--dsw-alias-brand-primary'].dark)
    }
    const darkFill = surface.fitFillColor('#2478d8', 'dark')
    assert.ok(surface.contrastRatio(darkFill.rgb, [255, 255, 255]) >= 4.5)
  })

  it('tags only true modal panels and never the image lightbox or non-modal popovers', () => {
    const box = makeSandbox()
    const api = box.sandbox.__DSH_WALLPAPER_TEST__.surface
    const element = (attrs = {}, children = []) => ({
      className: '',
      children,
      attrs,
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null },
    })
    const mask = element({ 'aria-hidden': 'true' })
    mask.className = 'Modal_mask__x'
    const panel = element({ role: 'dialog', 'aria-modal': 'true' })
    const overlay = element({ role: 'presentation' }, [mask, panel])
    panel.parentElement = overlay
    assert.equal(api.modalMaskFor(panel, overlay), mask)
    const settingsPanel = element({ role: 'dialog', 'aria-modal': 'true' })
    const settingsOverlay = element({ role: 'presentation' }, [mask, settingsPanel])
    settingsPanel.parentElement = settingsOverlay
    assert.equal(api.modalMaskFor(settingsPanel, settingsOverlay), mask)
    const nonModal = element({ role: 'dialog' })
    const popoverParent = element({}, [mask, nonModal])
    assert.equal(api.modalMaskFor(nonModal, popoverParent), null)
    const lightbox = element({ role: 'dialog', 'aria-modal': 'true' })
    assert.equal(api.modalMaskFor(lightbox, box.body), null)
    const badSibling = element({ 'aria-hidden': 'true' })
    badSibling.className = 'title-row'
    const wrong = element({ role: 'presentation' }, [badSibling, panel])
    assert.equal(api.modalMaskFor(panel, wrong), null)
  })

  it('resolves per-wallpaper veil overrides and explicit trust keys independently', () => {
    const status = {
      settings: {
        autoVeil: true,
        dim: 0.2,
        wallpapers: {
          101: { veilMode: 'custom', autoVeil: false, dim: 0.4 },
          102: { veilMode: 'inherit', autoVeil: false, dim: 0.9 },
        },
      },
      current: { id: '101', type: 'scene' },
      trust: {
        entries: {
          101: { scripts: 'active', network: 'none' },
          102: { scripts: 'stale', network: 'none' },
          103: { scripts: 'active', network: 'active' },
        },
      },
    }
    assert.deepEqual(plain(surface.veilSettingsFor(status, '101')), { autoVeil: false, dim: 0.4 })
    assert.deepEqual(plain(surface.veilSettingsFor(status, '102')), { autoVeil: true, dim: 0.2 })
    assert.equal(surface.veilAlpha(status, 'dark', 1), 0.4)
    assert.equal(surface.veilAlpha({ ...status, current: { id: '102', type: 'scene' } }, 'dark', 1), surface.solveVeilAlpha('dark', 1, 0.2))
    assert.equal(surface.buildModeKey(status, status.current), 'scripts')
    assert.equal(surface.buildModeKey(status, { id: '102', type: 'scene' }), 'static')
    assert.equal(surface.buildModeKey(status, { id: '103', type: 'web' }), 'web-scripts-net')
    assert.equal(surface.buildModeKey(status, { id: '104', type: 'web' }), 'web-preview')
  })
})
