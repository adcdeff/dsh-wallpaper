/**
 * Regression tests for the v0.2 background controller.
 *
 * These run the real browser bundle in a VM with a minimal DOM, a fake
 * WebWallGL renderer and a fake same-origin API. They cover the rendering
 * pipeline, theme/token handling, playback control, preview fallback and
 * resource cleanup without changing the real DSH window.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = await readFile(path.join(here, '..', 'client.js'), 'utf8')

const ReactStub = {
  createElement: () => null,
  Fragment: 'Fragment',
  useCallback: fn => fn,
  useEffect() {},
  useId: () => 'id',
  useMemo: fn => fn(),
  useRef: () => ({ current: null }),
  useState: value => [value, () => {}],
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}

const wait = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms))

async function waitFor(predicate, message = 'condition', timeoutMs = 1000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return
    await wait(5)
  }
  throw new Error(`Timed out waiting for ${message}`)
}

function makeStatus(overrides = {}, settingOverrides = {}, currentOverrides = {}, trustOverrides = {}) {
  return {
    revision: 1,
    supported: true,
    settings: {
      enabled: true,
      steamPath: '',
      extraFolders: [],
      currentId: '101',
      rotation: { enabled: false, intervalSeconds: 1800, order: 'random', ids: [] },
      rotateOnStartup: false,
      dim: 0,
      autoVeil: false,
      accentFromWallpaper: false,
      wallpapers: {},
      ...settingOverrides,
    },
    current: {
      id: '101',
      title: 'Wallpaper 101',
      type: 'scene',
      rating: 'Everyone',
      schemeColor: '#00ffff',
      previewRev: 'p-rev-101',
      rev: 'rev-101',
      bytes: 1000,
      source: 'workshop',
      media: { kind: 'scene', file: 'scene.json', bytes: 6, rev: 'm1' },
      ...currentOverrides,
    },
    rotation: { active: false, reason: null, count: 0, nextAt: null, lastPickedAt: null },
    trust: { entries: {}, grants: [], ...trustOverrides },
    library: { scannedAt: 1, count: 3, sources: [], weInstall: null, subscription: 'vdf', notes: [] },
    error: null,
    ...overrides,
  }
}

function makeStyle() {
  const values = new Map()
  const priorities = new Map()
  return {
    colorScheme: 'dark',
    getPropertyValue(name) { return values.get(name) ?? '' },
    getPropertyPriority(name) { return priorities.get(name) ?? '' },
    setProperty(name, value, priority = '') { values.set(name, String(value)); priorities.set(name, priority) },
    removeProperty(name) { values.delete(name); priorities.delete(name) },
  }
}

function makeElement(tag, harness) {
  const attributes = new Map()
  const listeners = new Map()
  const element = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    removed: false,
    width: 0,
    height: 0,
    setAttribute(name, value) { attributes.set(name, String(value)) },
    getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null },
    hasAttribute(name) { return attributes.has(name) },
    removeAttribute(name) { attributes.delete(name) },
    addEventListener(name, listener) {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name).add(listener)
    },
    removeEventListener(name, listener) { listeners.get(name)?.delete(listener) },
    dispatch(name, event = {}) {
      for (const listener of [...(listeners.get(name) ?? [])]) {
        listener({ currentTarget: element, target: element, preventDefault() {}, stopPropagation() {}, ...event })
      }
    },
    append(...nodes) {
      for (const node of nodes) {
        if (node.parentNode) node.parentNode.removeChild?.(node)
        element.children.push(node)
        node.parentNode = element
      }
    },
    insertBefore(node, reference) {
      if (node.parentNode) node.parentNode.removeChild?.(node)
      const index = element.children.indexOf(reference)
      if (index >= 0) element.children.splice(index, 0, node)
      else element.children.push(node)
      node.parentNode = element
    },
    removeChild(node) {
      const index = element.children.indexOf(node)
      if (index >= 0) element.children.splice(index, 1)
      node.parentNode = null
    },
    remove() {
      element.removed = true
      if (element.parentNode) element.parentNode.removeChild?.(element)
    },
    querySelector(selector) {
      const match = selector.startsWith('img.') ? { tag: 'IMG', cls: selector.slice(4) } : { tag: selector.toUpperCase(), cls: null }
      const visit = parent => {
        for (const child of parent.children) {
          const classHit = match.cls === null || String(child.className).split(/\s+/).includes(match.cls)
          if (child.tagName === match.tag && classHit) return child
          const nested = visit(child)
          if (nested) return nested
        }
        return null
      }
      return visit(element)
    },
  }
  Object.defineProperty(element, 'firstElementChild', { get: () => element.children[0] ?? null })
  if (element.tagName === 'VIDEO') {
    element.muted = false
    element.loop = false
    element.preload = ''
    element.src = ''
    element.playCalls = 0
    element.pauseCalls = 0
    element.loadCalls = 0
    element.paused = true
    element.play = () => {
      element.playCalls += 1
      element.paused = false
      return Promise.resolve()
    }
    element.pause = () => {
      element.pauseCalls += 1
      element.paused = true
    }
    element.load = () => { element.loadCalls += 1 }
  }
  if (element.tagName === 'CANVAS') {
    element.getContext = () => ({
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'low',
      filter: 'none',
      drawImage() {},
      getImageData(x, y, width, height) {
        if (harness?.canvasPixels) return { data: harness.canvasPixels }
        return { data: new Uint8ClampedArray(width * height * 4).fill(128) }
      },
    })
  }
  if (element.tagName === 'IMG') element.decoding = ''
  if (harness) harness.elements.push(element)
  return element
}

function makeHarness(initialStatus = makeStatus()) {
  const harness = {
    status: initialStatus,
    errors: [],
    fetchLog: [],
    mountCalls: [],
    players: [],
    sources: [],
    styles: [],
    observers: [],
    imageRequests: [],
    documentListeners: new Map(),
    windowListeners: new Map(),
    elements: [],
    scheme: 'dark',
    visibility: 'visible',
    scenePkg: [1, 2, 3, 4, 5, 6],
    maxChunk: 2,
    project: { type: 'scene', title: 'Wallpaper 101', schemecolor: '#00ffff' },
    pkgError: false,
    mountError: null,
    deferMount: false,
    pendingMounts: [],
    capture: null,
    canvasPixels: null,
    deferMutations: false,
    pendingMutations: [],
  }

  const listenersFor = (map, name) => {
    if (!map.has(name)) map.set(name, new Set())
    return map.get(name)
  }
  const documentElementStyle = makeStyle()
  documentElementStyle.colorScheme = harness.scheme
  const documentElement = {
    style: documentElementStyle,
    hasAttribute: name => name === 'data-dsh-skin' && harness.skin === true,
  }
  const body = {
    style: makeStyle(),
    dataset: {},
    children: [],
    hasAttribute: name => name === 'data-we-wallpaper' && harness.otherWallpaper === true,
    append(element) {
      this.children.push(element)
      element.parentNode = this
    },
    insertBefore(element, reference) {
      const index = this.children.indexOf(reference)
      if (index >= 0) this.children.splice(index, 0, element)
      else this.children.push(element)
      element.parentNode = this
    },
    removeChild(element) {
      const index = this.children.indexOf(element)
      if (index >= 0) this.children.splice(index, 1)
      element.parentNode = null
    },
  }
  harness.body = body
  harness.documentElement = documentElement

  const document = {
    head: { append(element) { harness.styles.push(element) } },
    documentElement,
    body,
    addEventListener(name, listener) { listenersFor(harness.documentListeners, name).add(listener) },
    removeEventListener(name, listener) { harness.documentListeners.get(name)?.delete(listener) },
    createElement(tag) {
      const element = makeElement(tag, harness)
      if (element.tagName === 'STYLE') harness.styles.push(element)
      return element
    },
  }
  Object.defineProperty(document, 'visibilityState', { get: () => harness.visibility })
  Object.defineProperty(document, 'hidden', { get: () => harness.visibility === 'hidden' })

  const FakeImage = function FakeImage() {
    this.decoding = ''
    this.onload = null
    this.onerror = null
    let src = ''
    Object.defineProperty(this, 'src', {
      get: () => src,
      set: value => {
        src = value
        harness.imageRequests.push(value)
        setTimeout(() => { if (typeof this.onload === 'function') this.onload() }, 0)
      },
    })
  }

  const webwall = {
    bytesSource(buffer, project, key) {
      const record = { kind: 'bytes', bytes: Array.from(new Uint8Array(buffer)), project, key }
      harness.sources.push(record)
      return { __source: record }
    },
    httpSource(base) {
      const record = { kind: 'http', base }
      harness.sources.push(record)
      return { __source: record }
    },
    async mount(stage, options) {
      const call = { stage, options }
      harness.mountCalls.push(call)
      if (harness.mountError) throw harness.mountError
      if (harness.deferMount) {
        await new Promise((resolve, reject) => harness.pendingMounts.push({ resolve, reject, call }))
      }
      const canvas = document.createElement('canvas')
      stage.append(canvas)
      const player = {
        fits: [],
        properties: [],
        paused: false,
        destroyed: false,
        pauseCalls: 0,
        resumeCalls: 0,
        renderDprs: [],
        setFit(fit) { this.fits.push(fit) },
        setProperties(properties) { this.properties.push(JSON.parse(JSON.stringify(properties))) },
        setRenderDpr(dpr) { this.renderDprs.push(dpr) },
        pause() { this.paused = true; this.pauseCalls += 1 },
        resume() { this.paused = false; this.resumeCalls += 1 },
        async captureAsync() { return harness.capture },
        destroy(options) { this.destroyed = true; this.destroyOptions = options },
      }
      harness.players.push(player)
      return player
    },
  }

  const jsonResponse = bodyValue => ({
    ok: true,
    status: 200,
    json: async () => JSON.parse(JSON.stringify(bodyValue)),
  })
  const textOrNullResponse = (ok, status) => ({
    ok,
    status,
    headers: { get: () => null },
    arrayBuffer: async () => new ArrayBuffer(0),
    json: async () => ({ error: { message: 'Not found' } }),
  })

  harness.sandbox = {
    __DSH_WALLPAPER_TEST__: {},
    console: { log() {}, info() {}, warn() {}, error: (...args) => harness.errors.push(args) },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    AbortController,
    URL,
    location: { origin: 'http://localhost' },
    getComputedStyle: () => ({ colorScheme: harness.scheme }),
    MutationObserver: class {
      constructor(callback) { this.callback = callback; this.observed = false; this.disconnected = false; harness.observers.push(this) }
      observe() { this.observed = true }
      disconnect() { this.disconnected = true }
    },
    fetch: async (input, init = {}) => {
      const raw = typeof input === 'string' ? input : String(input?.url ?? input)
      const url = new URL(raw, 'http://localhost')
      harness.fetchLog.push({ path: url.pathname + url.search, method: init.method ?? 'GET', headers: init.headers ?? {} })
      if (url.pathname === '/dsh-wallpaper/status') return jsonResponse(harness.status)
      if ((url.pathname === '/dsh-wallpaper/settings' || url.pathname === '/dsh-wallpaper/wallpaper-options') && (init.method ?? 'GET') === 'POST') {
        const body = JSON.parse(init.body)
        const respond = () => {
          harness.status = JSON.parse(JSON.stringify(harness.status))
          harness.status.revision += 1
          if (url.pathname === '/dsh-wallpaper/settings') {
            const { settings } = harness.status
            if (body.transparency) settings.transparency = { ...(settings.transparency || {}), ...body.transparency }
            if (typeof body.dim === 'number') settings.dim = body.dim
          } else {
            const { settings } = harness.status
            settings.wallpapers = settings.wallpapers || {}
            settings.wallpapers[body.id] = { ...(settings.wallpapers[body.id] || {}), ...body.patch }
          }
          return jsonResponse(harness.status)
        }
        if (harness.deferMutations) {
          return new Promise((resolve, reject) => harness.pendingMutations.push({ path: url.pathname, body, resolve: () => resolve(respond()), reject }))
        }
        return respond()
      }
      const prefix = '/dsh-wallpaper/asset/'
      if (url.pathname.startsWith(prefix)) {
        const parts = url.pathname.slice(prefix.length).split('/')
        const id = decodeURIComponent(parts[0] ?? '')
        const relative = parts.slice(1).map(decodeURIComponent).join('/')
        if (id === '101' && relative === 'project.json') return jsonResponse(harness.project)
        if (id === '101' && relative === 'scene.pkg') {
          if (harness.pkgError) return textOrNullResponse(false, 404)
          const data = Uint8Array.from(harness.scenePkg)
          const rangeHeader = init.headers?.Range ?? init.headers?.range ?? ''
          const range = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader)
          let start = 0
          let end = data.length - 1
          if (range) {
            start = Number(range[1])
            end = range[2] === '' ? data.length - 1 : Math.min(data.length - 1, Number(range[2]))
            end = Math.min(end, start + harness.maxChunk - 1)
          }
          if (start > end || start >= data.length) {
            return { ok: false, status: 416, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) }
          }
          const chunk = data.slice(start, end + 1)
          return {
            ok: true,
            status: rangeHeader ? 206 : 200,
            headers: {
              get: name => (
                name.toLowerCase() === 'content-range' ? `bytes ${start}-${end}/${data.length}`
                  : name.toLowerCase() === 'content-length' ? String(chunk.length) : null
              ),
            },
            arrayBuffer: async () => chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength),
          }
        }
        return textOrNullResponse(false, 404)
      }
      return textOrNullResponse(false, 404)
    },
    document,
    Image: FakeImage,
  }
  harness.sandbox.window = {
    __ModuleLoader__: { load: definition => harness.sandbox.__registered.push(definition) },
    WebWallGL: webwall,
    addEventListener(name, listener) { listenersFor(harness.windowListeners, name).add(listener) },
    removeEventListener(name, listener) { harness.windowListeners.get(name)?.delete(listener) },
    matchMedia: query => ({
      matches: query.includes('prefers-reduced-motion')
        ? Boolean(harness.reducedMotion)
        : query.includes('prefers-reduced-transparency') ? Boolean(harness.reducedTransparency) : false,
    }),
    devicePixelRatio: 1.25,
  }
  harness.sandbox.__registered = []
  harness.sandbox.globalThis = harness.sandbox
  vm.createContext(harness.sandbox)
  vm.runInContext(source, harness.sandbox, { filename: 'client.js' })
  harness.plugin = harness.sandbox.__registered[0].factory(() => ReactStub)

  harness.entries = []
  harness.effects = []
  harness.intervals = []
  harness.overrides = new Map()
  harness.overrideCalls = []
  harness.disposedLayers = []
  const theme = {
    getTheme: () => ({ active: { colorScheme: harness.scheme } }),
    overrideTokens: (source, tokens) => {
      const copy = JSON.parse(JSON.stringify(tokens))
      harness.overrideCalls.push({ source, tokens: copy })
      const layer = { tokens: copy }
      harness.overrides.set(source, layer)
      harness.emitThemeChange()
      let active = true
      return () => {
        if (!active) return
        active = false
        if (harness.overrides.get(source) === layer) harness.overrides.delete(source)
        harness.disposedLayers.push(source)
        harness.emitThemeChange()
      }
    },
  }
  const services = {
    theme,
    timer: {
      interval: (callback, ms) => {
        const entry = { callback, ms, active: true }
        harness.intervals.push(entry)
        return () => { entry.active = false }
      },
    },
    uiWorkspace: { pickDirectory: async () => null },
  }
  harness.ctx = {
    theme,
    locale: { register: () => () => {}, bind: () => key => key },
    slots: { inject: (_key, callback) => callback(), register: () => () => {} },
    effect(fn) {
      const dispose = fn()
      harness.effects.push(dispose)
      return dispose
    },
    on(name, listener) {
      const entry = { name, listener }
      harness.entries.push(entry)
      return () => {
        const index = harness.entries.indexOf(entry)
        if (index >= 0) harness.entries.splice(index, 1)
      }
    },
    get: name => services[name],
  }
  harness.layer = () => body.children.find(element => element.id === 'dshw-bg-layer') ?? null
  harness.stage = () => harness.layer()?.children.find(element => element.className === 'dshw-bg-stage') ?? null
  harness.backgroundStyle = () => harness.styles.find(element => element.getAttribute('data-dsh-wallpaper') === 'background') ?? null
  harness.emitThemeChange = () => {
    for (const entry of [...harness.entries]) {
      if (entry.name === 'theme/change') entry.listener({ active: { colorScheme: harness.scheme } })
    }
  }
  harness.firePoll = async () => {
    const before = harness.fetchLog.filter(entry => entry.path === '/dsh-wallpaper/status').length
    const interval = harness.intervals.find(entry => entry.active)
    assert.ok(interval, 'status poll timer is active')
    interval.callback()
    await waitFor(() => harness.fetchLog.filter(entry => entry.path === '/dsh-wallpaper/status').length > before, 'status poll')
    await wait(10)
  }
  return harness
}

describe('background controller', () => {
  it('renders a scene from chunked local scene.pkg bytes', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')
    await wait(15)

    assert.equal(harness.errors.length, 0, JSON.stringify(harness.errors))
    assert.equal(harness.sources.length, 1)
    assert.equal(harness.sources[0].kind, 'bytes')
    assert.deepEqual(harness.sources[0].bytes, [1, 2, 3, 4, 5, 6])
    assert.equal(harness.sources[0].key, 'dshw:101:m1')
    assert.equal(harness.sources[0].project.type, 'scene')

    const sceneFetches = harness.fetchLog.filter(entry => entry.path === '/dsh-wallpaper/asset/101/scene.pkg')
    assert.equal(sceneFetches.length, 3)
    assert.deepEqual(sceneFetches.map(entry => entry.headers.Range), ['bytes=0-262143', 'bytes=2-5', 'bytes=4-5'])
    assert.ok(harness.fetchLog.some(entry => entry.path === '/dsh-wallpaper/asset/101/project.json'))

    const call = harness.mountCalls[0]
    assert.equal(call.options.source.__source.kind, 'bytes')
    assert.equal(call.options.scripts, false)
    assert.equal(call.options.fit, 'cover')
    assert.equal(call.options.fps, 60)
    assert.equal(call.options.volume, 0)
    assert.equal(call.options.localAssets, 'off')
    assert.equal(call.options.webSandbox, 'strict')
    assert.equal(call.options.mountTimeoutMs, 45000)
    assert.equal(call.options.renderDpr, 1.25)
    assert.equal(call.options.videoTexScale, 1)
    assert.equal(call.options.autoQuality, false)
    assert.deepEqual(JSON.parse(JSON.stringify(call.options.quality)), { antiAliasing: 'off', particles: 'high', postProcessing: 'high' })

    const layer = harness.layer()
    assert.ok(layer)
    assert.equal(layer.getAttribute('aria-hidden'), 'true')
    assert.equal(layer.children[0].className, 'dshw-bg-stage')
    assert.equal(layer.children[1].className, 'dshw-bg-veil')
    assert.equal(layer.children[0].children[0].tagName, 'CANVAS')
    assert.equal(harness.body.dataset.dshWallpaper, '1')
    assert.ok(harness.backgroundStyle().textContent.includes('html{background-color:#151517;}body{background-color:transparent!important;}'))
    assert.equal(harness.overrideCalls.length, 1)
    assert.equal(harness.overrideCalls[0].source, 'dsh-wallpaper')
    const tokens = harness.overrides.get('dsh-wallpaper').tokens
    assert.deepEqual(JSON.parse(JSON.stringify(tokens['--dsw-alias-bg-base'])), {
      light: 'rgba(255,255,255,0.53)', dark: 'rgba(21,21,23,0.53)',
    })
    assert.deepEqual(JSON.parse(JSON.stringify(tokens['--dsw-specific-sidebar-fill'])), {
      light: 'rgba(249,250,251,0.58)', dark: 'rgba(27,27,28,0.58)',
    })
    assert.equal(tokens['--dsw-alias-bg-layer-2'].dark, 'rgba(44,44,46,0.53)')
    assert.equal(tokens['--dsw-alias-button-elevated-fill'].dark, 'rgba(67,69,74,0.53)')
    assert.equal('--dsw-specific-menu' in tokens, false)
    assert.equal('--dsw-alias-tooltip-bg' in tokens, false)
    assert.equal(Object.keys(tokens).length, Object.keys(harness.sandbox.__DSH_WALLPAPER_TEST__.surface.constants.SURFACE_TOKENS).length - 7)
    const regionStyle = harness.styles.find(element => element.getAttribute('data-dsh-wallpaper') === 'regions')
    assert.ok(regionStyle.textContent.includes('--dshw-fill-topbar:rgba(27,27,28,0.58)'))
    assert.ok(regionStyle.textContent.includes('--dshw-fill-sidebar:rgba(27,27,28,0.73)'))
    assert.ok(regionStyle.textContent.includes('--dshw-fill-composer:rgba(44,44,46,1)'))
    assert.ok(regionStyle.textContent.includes('--dshw-fill-base:rgba(21,21,23,0.53)'))
    assert.ok(regionStyle.textContent.includes('[data-dshw-frame]::before{background:linear-gradient(to right,var(--dshw-fill-topbar) 0,var(--dshw-fill-topbar) calc(100% - 136px),rgba(0,0,0,0) calc(100% - 136px),rgba(0,0,0,0) 100%)!important}'))
    assert.ok(regionStyle.textContent.includes('[data-dshw-sidebar-col]{background:var(--dshw-fill-sidebar)!important;--dsw-specific-sidebar-fill:var(--dshw-fill-sidebar)!important;--dsw-alias-bg-base:transparent!important;'))
    assert.ok(regionStyle.textContent.includes('[data-dshw-center]{background:var(--dshw-fill-base)!important;border-radius:0!important;--dsw-alias-bg-base:transparent!important}'))
    assert.ok(regionStyle.textContent.includes('[data-dshw-sidebar-col] [class*="scrollFade"]{background:transparent!important}'))
    assert.ok(regionStyle.textContent.includes('--dsw-alias-bg-layer-2:rgba(44,44,46,0.73);'))
    assert.ok(regionStyle.textContent.includes('--dsw-alias-bg-layer-2:rgba(44,44,46,1);'))
    assert.ok(regionStyle.textContent.includes('[data-dshw-readable-surface]:not(.dshw-root){'))
    assert.ok(regionStyle.textContent.includes('--dsw-alias-bg-layer-2:rgba(44,44,46,1);'))
    assert.equal(regionStyle.textContent.includes('--dsw-specific-menu:'), false)
    assert.equal(regionStyle.textContent.includes('--dsw-alias-tooltip-bg:'), false)
    assert.equal(regionStyle.textContent.includes('[role="dialog"]'), false)
    assert.ok(regionStyle.textContent.includes('--dsw-alias-settings-card-fill:rgba(44,44,46,1);'))
    assert.equal(layer.children[1].style.display, 'none')
    assert.equal(layer.children[1].style.background, 'transparent')
    assert.equal(layer.children[0].style.filter, 'none')
    assert.equal(layer.children[0].style.transform, 'none')
    assert.equal(harness.players[0].fits[0], 'cover')
    assert.deepEqual(harness.players[0].properties[0], { schemecolor: '0.0000 1.0000 1.0000' })
    assert.equal(harness.players[0].paused, false)

    await harness.firePoll()
    assert.equal(harness.mountCalls.length, 1)
    assert.equal(harness.sources.length, 1)
    assert.equal(harness.overrideCalls.length, 1)
    assert.equal(harness.players[0].destroyed, false)
  })

  it('re-themes tokens and the veil without remounting the renderer', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')
    await wait(10)

    harness.scheme = 'light'
    harness.emitThemeChange()

    assert.equal(harness.mountCalls.length, 1)
    assert.equal(harness.overrideCalls.length, 1)
    assert.equal(harness.players[0].paused, false)
    assert.ok(harness.backgroundStyle().textContent.includes('html{background-color:#f9fafb;}'))
    assert.equal(harness.layer().children[1].style.display, 'none')
    assert.equal(harness.layer().children[1].style.background, 'transparent')
    assert.equal(harness.body.dataset.dshWallpaper, '1')
    const regionStyle = harness.styles.find(element => element.getAttribute('data-dsh-wallpaper') === 'regions')
    assert.ok(regionStyle.textContent.includes('--dshw-fill-topbar:rgba(249,250,251,0.58)'))
    assert.ok(regionStyle.textContent.includes('--dshw-fill-base:rgba(255,255,255,0.53)'))
  })

  it('updates the four region fills when transparency settings change', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')
    await wait(10)
    harness.status = makeStatus({ revision: 2 }, {
      transparency: { topbar: 1, sidebar: 0, composer: 0.5, base: 1 },
    })
    await harness.firePoll()
    assert.equal(harness.overrides.get('dsh-wallpaper').tokens['--dsw-alias-bg-base'].dark, 'rgba(21,21,23,0)')
    assert.equal(harness.overrides.get('dsh-wallpaper').tokens['--dsw-specific-sidebar-fill'].dark, 'rgba(27,27,28,0)')
    assert.equal(harness.overrides.get('dsh-wallpaper').tokens['--dsw-alias-bg-layer-2'].dark, 'rgba(44,44,46,0)')
    assert.equal('--dsw-specific-menu' in harness.overrides.get('dsh-wallpaper').tokens, false)
    assert.equal('--dsw-alias-tooltip-bg' in harness.overrides.get('dsh-wallpaper').tokens, false)
    const regionStyle = harness.styles.find(element => element.getAttribute('data-dsh-wallpaper') === 'regions')
    assert.ok(regionStyle.textContent.includes('--dshw-fill-topbar:rgba(27,27,28,0)'))
    assert.ok(regionStyle.textContent.includes('--dshw-fill-composer:rgba(44,44,46,0.5)'))
    assert.ok(regionStyle.textContent.includes('--dshw-fill-base:rgba(21,21,23,0)'))
    assert.ok(regionStyle.textContent.includes('[data-dshw-readable-surface]:not(.dshw-root){'))
    assert.ok(regionStyle.textContent.includes('--dsw-alias-bg-layer-2:rgba(44,44,46,1);'))

    // Legacy readabilityFloor:false is ignored; floating UI stays protected.
    harness.status = makeStatus({ revision: 3 }, {
      transparency: { topbar: 1, sidebar: 0, composer: 0.5, base: 1 },
      readabilityFloor: false,
    })
    await harness.firePoll()
    assert.equal('--dsw-specific-menu' in harness.overrides.get('dsh-wallpaper').tokens, false)
    assert.equal('--dsw-alias-tooltip-bg' in harness.overrides.get('dsh-wallpaper').tokens, false)
    assert.ok(regionStyle.textContent.includes('[data-dshw-readable-surface]:not(.dshw-root){'))
    assert.ok(regionStyle.textContent.includes('--dsw-alias-bg-layer-2:rgba(44,44,46,1);'))
    assert.ok(regionStyle.textContent.includes('[data-dshw-readable-solid]:not(.dshw-root){background:rgba(44,44,46,1)!important}'))
    assert.equal(regionStyle.textContent.includes('[data-dshw-dialog-panel]'), false)
  })

  it('only applies the luminance veil when autoVeil is turned on', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')

    harness.status = makeStatus({ revision: 2 }, { autoVeil: true })
    await harness.firePoll()
    let veil = harness.layer().children[1]
    assert.equal(veil.style.display, 'block')
    assert.match(veil.style.background, /^rgba\(21,21,23,0\.\d+\)$/)

    harness.scheme = 'light'
    harness.emitThemeChange()
    veil = harness.layer().children[1]
    assert.match(veil.style.background, /^rgba\(255,255,255,0\.\d+\)$/)

    harness.status = makeStatus({ revision: 3 }, { autoVeil: false, dim: 0.2 })
    await harness.firePoll()
    veil = harness.layer().children[1]
    assert.equal(veil.style.display, 'block')
    assert.equal(veil.style.background, 'rgba(255,255,255,0.2)')

    harness.status = makeStatus({ revision: 4 }, { autoVeil: false, dim: 0 })
    await harness.firePoll()
    veil = harness.layer().children[1]
    assert.equal(veil.style.display, 'none')
    assert.equal(veil.style.background, 'transparent')
  })

  it('tracks device pixel ratio changes on the live scene canvas', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')
    const player = harness.players[0]
    harness.sandbox.window.devicePixelRatio = 2
    for (const listener of [...(harness.windowListeners.get('resize') ?? [])]) listener({})
    assert.deepEqual(Array.from(player.renderDprs), [2])
  })

  it('adds an adjustable accent token and restores everything when disabled', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')
    await wait(10)

    harness.status = makeStatus({ revision: 2 }, { accentFromWallpaper: true })
    await harness.firePoll()
    assert.equal(harness.overrideCalls.length, 2)
    const accent = harness.overrides.get('dsh-wallpaper').tokens['--dsw-alias-brand-primary']
    assert.match(accent.light, /^#[0-9a-f]{6}$/)
    assert.match(accent.dark, /^#[0-9a-f]{6}$/)
    assert.notEqual(accent.light, accent.dark)
    assert.equal(harness.mountCalls.length, 1)

    harness.status = makeStatus({ revision: 3 }, { accentFromWallpaper: true, enabled: false })
    await harness.firePoll()
    await waitFor(() => harness.layer() === null, 'layer removal')

    assert.equal(harness.players[0].destroyed, true)
    assert.deepEqual(JSON.parse(JSON.stringify(harness.players[0].destroyOptions)), { releasePkgCache: true })
    assert.equal(harness.overrides.size, 0)
    assert.equal(harness.overrideCalls.length, 2)
    assert.ok(harness.disposedLayers.includes('dsh-wallpaper'))
    assert.equal(harness.body.dataset.dshWallpaper, undefined)
    assert.equal(harness.backgroundStyle().textContent, '')
  })

  it('samples dominant wallpaper pixels into contrast-checked accent tokens', async () => {
    const harness = makeHarness(makeStatus({}, { accentFromWallpaper: true }))
    const pixels = new Uint8ClampedArray(64 * 36 * 4)
    for (let i = 0; i < 64 * 36; i++) pixels.set([22, 86, 215, 255], i * 4)
    harness.canvasPixels = pixels
    harness.capture = 'data:image/png;base64,AAAA'
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')
    const surface = harness.sandbox.__DSH_WALLPAPER_TEST__.surface
    const sampled = surface.extractAccentFromPixels(pixels)
    await waitFor(() => {
      const tokens = harness.overrides.get('dsh-wallpaper')?.tokens
      return tokens?.['--dsw-alias-link']?.light === surface.adjustAccent(sampled, 'light')
        && tokens?.['--dsw-alias-link']?.dark === surface.adjustAccent(sampled, 'dark')
    }, 'sampled accent tokens')
    const tokens = harness.overrides.get('dsh-wallpaper').tokens
    assert.notEqual(sampled, '#00ffff')
    // Sampled pixels, not the wallpaper's declared schemecolor, must drive
    // the fitted accent tokens once the sample is adopted.
    assert.equal(tokens['--dsw-alias-link'].light, surface.adjustAccent(sampled, 'light'))
    assert.equal(tokens['--dsw-alias-link'].dark, surface.adjustAccent(sampled, 'dark'))
    assert.notEqual(tokens['--dsw-alias-link'].light, surface.adjustAccent('#00ffff', 'light'))
    assert.equal(tokens['--dsw-alias-button-info-fill'].dark, surface.fitFillColor(sampled, 'dark', 0).hex)
    for (const name of ['--dsw-alias-brand-primary', '--dsw-alias-link', '--dsw-alias-state-business-primary', '--dsw-alias-button-info-fill']) {
      assert.match(tokens[name].light, /^#[0-9a-f]{6}$/)
      assert.match(tokens[name].dark, /^#[0-9a-f]{6}$/)
    }
    const light = /^#(..)(..)(..)$/.exec(tokens['--dsw-alias-link'].light).slice(1).map(hex => parseInt(hex, 16))
    const dark = /^#(..)(..)(..)$/.exec(tokens['--dsw-alias-link'].dark).slice(1).map(hex => parseInt(hex, 16))
    assert.ok(surface.contrastRatio(light, [255, 255, 255]) >= 4.5)
    assert.ok(surface.contrastRatio(dark, [21, 21, 23]) >= 4.5)
    assert.equal(tokens['--dsw-specific-sidebar-fill'].dark, 'rgba(27,27,28,0.58)')
    assert.equal(harness.mountCalls.length, 1)
  })

  it('uses native media for videos and pauses with the setting or hidden page', async () => {
    const harness = makeHarness(makeStatus({}, {}, { media: { kind: 'video', file: 'clip.mp4', bytes: 12, rev: 'v1' } }))
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.stage()?.children.some(element => element.tagName === 'VIDEO'), 'video element')

    const video = harness.stage().children.find(element => element.tagName === 'VIDEO')
    assert.equal(video.src, '/dsh-wallpaper/asset/101/clip.mp4')
    assert.equal(video.muted, true)
    assert.equal(video.defaultMuted, true)
    assert.equal(video.loop, true)
    assert.equal(video.playsInline, true)
    assert.equal(video.getAttribute('playsinline'), '')
    assert.equal(video.preload, 'auto')
    assert.equal(video.loadCalls, 1)
    assert.equal(video.playCalls, 0)

    video.dispatch('loadeddata')
    await waitFor(() => video.playCalls === 1, 'initial video play')
    assert.equal(video.paused, false)

    harness.status = makeStatus({ revision: 2 }, { wallpapers: { 101: { paused: true } } }, { media: { kind: 'video', file: 'clip.mp4', bytes: 12, rev: 'v1' } })
    await harness.firePoll()
    await waitFor(() => video.pauseCalls === 1, 'pause from wallpaper option')
    assert.equal(video.paused, true)

    harness.status = makeStatus({ revision: 3 }, { wallpapers: { 101: { paused: false } } }, { media: { kind: 'video', file: 'clip.mp4', bytes: 12, rev: 'v1' } })
    await harness.firePoll()
    await waitFor(() => video.playCalls === 2, 'resume from wallpaper option')
    assert.equal(video.paused, false)

    harness.visibility = 'hidden'
    for (const listener of [...(harness.documentListeners.get('visibilitychange') ?? [])]) listener({})
    await waitFor(() => video.pauseCalls === 2, 'pause when hidden')
    assert.equal(video.paused, true)

    harness.visibility = 'visible'
    for (const listener of [...(harness.documentListeners.get('visibilitychange') ?? [])]) listener({})
    await waitFor(() => video.playCalls === 3, 'resume when visible')
    assert.equal(video.paused, false)
    assert.equal(harness.mountCalls.length, 0)
  })

  it('remembers the pause switch independently for each scene wallpaper', async () => {
    const paused101 = { wallpapers: { 101: { paused: true } } }
    const harness = makeHarness(makeStatus({}, paused101))
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'first scene mount')
    await wait(10)
    assert.equal(harness.players[0].paused, true)
    assert.equal(harness.players[0].resumeCalls, 0)

    harness.status = makeStatus({ revision: 2 }, paused101, {
      id: '102', title: 'Wallpaper 102', previewRev: 'p-rev-102', rev: 'rev-102',
      media: { kind: 'scene', file: 'scene.json', bytes: 6, rev: 'm2' },
    })
    await harness.firePoll()
    await waitFor(() => harness.mountCalls.length === 2, 'second scene mount')
    await wait(10)
    assert.equal(harness.players[0].destroyed, true)
    assert.equal(harness.players[1].paused, false)

    harness.status = makeStatus({ revision: 3 }, paused101)
    await harness.firePoll()
    await waitFor(() => harness.mountCalls.length === 3, 'third scene mount')
    await wait(10)
    assert.equal(harness.players[1].destroyed, true)
    assert.equal(harness.players[2].paused, true)
  })

  it('enables scene scripts only for the opted-in wallpaper and keeps pause/hidden semantics', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'initial scene mount')
    assert.equal(harness.mountCalls[0].options.scripts, false)

    harness.status = makeStatus({ revision: 2 }, {}, {}, { entries: { 101: { scripts: 'active', network: 'none' } } })
    await harness.firePoll()
    await waitFor(() => harness.mountCalls.length === 2, 'script-enabled mount')
    assert.equal(harness.players[0].destroyed, true)
    assert.equal(harness.mountCalls[1].options.scripts, true)
    await wait(10)
    assert.equal(harness.players[1].paused, false)

    harness.status = makeStatus({ revision: 3 }, { wallpapers: { 101: { paused: true } } }, {}, { entries: { 101: { scripts: 'active', network: 'none' } } })
    await harness.firePoll()
    await waitFor(() => harness.players[1].paused === true, 'pause with scripts enabled')
    assert.equal(harness.mountCalls.length, 2)
    const pausesAfterPause = harness.players[1].pauseCalls
    const resumesAfterPause = harness.players[1].resumeCalls

    harness.visibility = 'visible'
    for (const listener of [...(harness.documentListeners.get('visibilitychange') ?? [])]) listener({})
    await wait(20)
    assert.equal(harness.players[1].resumeCalls, resumesAfterPause)
    assert.equal(harness.players[1].paused, true)

    harness.status = makeStatus({ revision: 4 }, { wallpapers: { 101: { paused: false } } }, {}, { entries: { 101: { scripts: 'active', network: 'none' } } })
    await harness.firePoll()
    await waitFor(() => harness.players[1].resumeCalls > resumesAfterPause, 'resume after unpause')
    assert.equal(harness.players[1].paused, false)
    assert.ok(harness.players[1].pauseCalls >= pausesAfterPause)
  })

  it('falls back to the preview image when live rendering fails', async () => {
    const harness = makeHarness()
    harness.mountError = new Error('simulated mount failure')
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media'), 'preview fallback')
    const image = harness.stage().querySelector('img.dshw-bg-media')
    assert.equal(image.src, '/dsh-wallpaper/preview/101?rev=p-rev-101')
    assert.equal(image.decoding, 'async')
    assert.equal(harness.players.length, 0)
    assert.equal(harness.errors.length, 0, JSON.stringify(harness.errors))
  })

  it('falls back to WebWallGL httpSource when scene.pkg cannot be read', async () => {
    const harness = makeHarness()
    harness.pkgError = true
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount with http source')
    assert.equal(harness.sources.length, 1)
    assert.equal(harness.sources[0].kind, 'http')
    assert.equal(harness.sources[0].base, 'http://localhost/dsh-wallpaper/asset/101')
    assert.equal(harness.mountCalls[0].options.source.__source.kind, 'http')
  })

  it('releases renderer, video, styles, timers and listeners on unload', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')
    await wait(10)
    assert.ok(harness.layer())

    for (const dispose of [...harness.effects].reverse()) if (typeof dispose === 'function') dispose()

    assert.equal(harness.players[0].destroyed, true)
    assert.deepEqual(JSON.parse(JSON.stringify(harness.players[0].destroyOptions)), { releasePkgCache: true })
    assert.equal(harness.layer(), null)
    assert.equal(harness.body.dataset.dshWallpaper, undefined)
    assert.equal(harness.overrides.size, 0)
    assert.ok(harness.disposedLayers.includes('dsh-wallpaper'))
    assert.equal(harness.intervals.every(entry => entry.active === false), true)
    assert.equal(harness.entries.length, 0)
    assert.equal((harness.documentListeners.get('visibilitychange')?.size ?? 0), 0)
    assert.equal((harness.windowListeners.get('focus')?.size ?? 0), 0)
    assert.equal((harness.windowListeners.get('resize')?.size ?? 0), 0)
    assert.ok(harness.styles.every(style => style.removed === true))
  })

  it('shows nothing when the disabled status is returned', async () => {
    const harness = makeHarness(makeStatus({}, { enabled: false }))
    harness.plugin.apply(harness.ctx)
    await wait(30)
    assert.equal(harness.layer(), null)
    assert.equal(harness.mountCalls.length, 0)
    assert.equal(harness.body.dataset.dshWallpaper, undefined)
    assert.equal(harness.overrideCalls.length, 0)
    assert.equal(harness.overrides.size, 0)
  })

  it('does not render while a skin or other wallpaper plugin blocks it', async () => {
    const harness = makeHarness()
    harness.skin = true
    harness.plugin.apply(harness.ctx)
    await wait(30)
    assert.equal(harness.mountCalls.length, 0)
    assert.equal(harness.layer(), null)
    assert.equal(harness.overrideCalls.length, 0)
  })

  it('keeps Web wallpapers as static previews until scripts are explicitly authorized', async () => {
    const webCurrent = { type: 'web', media: { kind: 'web', file: 'index.html', bytes: 100, rev: 'w1' } }
    const harness = makeHarness(makeStatus({}, {}, webCurrent))
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media'), 'static web preview')
    assert.equal(harness.mountCalls.length, 0)
    assert.equal(harness.fetchLog.some(entry => entry.path.includes('/asset/101/index.html')), false)
    assert.equal(harness.stage().querySelector('img.dshw-bg-media').src, '/dsh-wallpaper/preview/101?rev=p-rev-101')

    harness.status = makeStatus({ revision: 2 }, {}, webCurrent, { entries: { 101: { scripts: 'active', network: 'none' } } })
    await harness.firePoll()
    await waitFor(() => harness.mountCalls.length === 1, 'authorized web mount')
    assert.equal(harness.mountCalls[0].options.scripts, true)
    assert.equal(harness.mountCalls[0].options.webSandbox, 'strict')
    assert.equal(harness.mountCalls[0].options.localAssets, 'off')
    assert.equal(harness.sources[0].kind, 'http')

    harness.status = makeStatus({ revision: 3 }, {}, webCurrent, { entries: { 101: { scripts: 'stale', network: 'none' } } })
    await harness.firePoll()
    await waitFor(() => harness.players[0].destroyed === true, 'stale authorization unmount')
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media'), 'preview after stale authorization')
    assert.equal(harness.mountCalls.length, 1)
  })

  it('honours per-wallpaper veil settings over the global defaults without remounting', async () => {
    const status = makeStatus({}, { autoVeil: false, dim: 0.1, wallpapers: { 101: { veilMode: 'custom', autoVeil: true, dim: 0.05 } } })
    const harness = makeHarness(status)
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'WebWallGL mount')
    let veil = harness.layer().children[1]
    assert.equal(veil.style.display, 'block')
    assert.notEqual(veil.style.background, 'rgba(21,21,23,0.1)')
    assert.match(veil.style.background, /^rgba\(21,21,23,0\.\d+\)$/)

    harness.status = makeStatus({ revision: 2 }, { autoVeil: false, dim: 0.1, wallpapers: { 101: { veilMode: 'custom', autoVeil: false, dim: 0.3 } } })
    await harness.firePoll()
    veil = harness.layer().children[1]
    assert.equal(veil.style.background, 'rgba(21,21,23,0.3)')
    assert.equal(harness.mountCalls.length, 1)

    harness.status = makeStatus({ revision: 3 }, { autoVeil: false, dim: 0.1, wallpapers: { 101: { veilMode: 'inherit', autoVeil: true, dim: 0.8 } } })
    await harness.firePoll()
    veil = harness.layer().children[1]
    assert.equal(veil.style.background, 'rgba(21,21,23,0.1)')
    assert.equal(harness.mountCalls.length, 1)
  })

  it('remounts the Web iframe when network permission is granted or revoked alone', async () => {
    const webCurrent = { type: 'web', media: { kind: 'web', file: 'index.html', bytes: 100, rev: 'w1' } }
    const harness = makeHarness(makeStatus({}, {}, webCurrent, { entries: { 101: { scripts: 'active', network: 'none' } } }))
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'initial local-only Web mount')
    harness.status = makeStatus({ revision: 2 }, {}, webCurrent, { entries: { 101: { scripts: 'active', network: 'active' } } })
    await harness.firePoll()
    await waitFor(() => harness.mountCalls.length === 2, 'network granted remount')
    assert.equal(harness.players[0].destroyed, true)
    harness.status = makeStatus({ revision: 3 }, {}, webCurrent, { entries: { 101: { scripts: 'active', network: 'none' } } })
    await harness.firePoll()
    await waitFor(() => harness.mountCalls.length === 3, 'network revoked remount')
    assert.equal(harness.players[1].destroyed, true)
    assert.equal(harness.players[2].destroyed, false)
  })

  it('reacts to another skin appearing and disappearing without a reload', async () => {
    const harness = makeHarness()
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.mountCalls.length === 1, 'initial mount')
    const notifyObservers = () => { for (const observer of harness.observers) if (observer.observed && !observer.disconnected) observer.callback([]) }
    harness.skin = true
    notifyObservers()
    await waitFor(() => harness.layer() === null, 'background yielded to another skin')
    assert.equal(harness.overrides.size, 0)
    harness.skin = false
    notifyObservers()
    await waitFor(() => harness.mountCalls.length === 2, 'background resumed when the other skin is gone')
    assert.ok(harness.layer())
  })

  it('falls back to the preview when a video fails after its first frame', async () => {
    const harness = makeHarness(makeStatus({}, {}, { media: { kind: 'video', file: 'clip.mp4', bytes: 12, rev: 'v1' } }))
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.stage()?.children.some(element => element.tagName === 'VIDEO'), 'video element')
    const video = harness.stage().children.find(element => element.tagName === 'VIDEO')
    video.dispatch('loadeddata')
    await wait(15)
    assert.equal(harness.stage().querySelector('img.dshw-bg-media'), null)
    video.dispatch('error')
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media'), 'preview after mid-playback error')
    const image = harness.stage().querySelector('img.dshw-bg-media')
    assert.equal(image.src, '/dsh-wallpaper/preview/101?rev=p-rev-101')
  })

  it('keeps at most one WebWallGL mount in flight and starts only the newest target', async () => {
    const harness = makeHarness()
    harness.deferMount = true
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.pendingMounts.length === 1, 'first deferred scene mount')
    assert.equal(harness.mountCalls.length, 1)

    // Two more switches arrive while the first mount is still pending. The
    // first is superseded by the second; neither starts another mount yet.
    harness.status = makeStatus({ revision: 2 }, { currentId: '102' }, {
      id: '102', title: 'Wallpaper 102', previewRev: 'p-rev-102', rev: 'rev-102', media: { kind: 'scene', rev: 'm2' },
    })
    await harness.firePoll()
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media')?.src.includes('/preview/102'), 'first queued preview')
    harness.status = makeStatus({ revision: 3 }, { currentId: '103' }, {
      id: '103', title: 'Wallpaper 103', previewRev: 'p-rev-103', rev: 'rev-103', media: { kind: 'scene', rev: 'm3' },
    })
    await harness.firePoll()
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media')?.src.includes('/preview/103'), 'latest queued preview')
    assert.equal(harness.mountCalls.length, 1, 'no second concurrent mount while the first is pending')

    // Settling the superseded mount destroys its late player and only now
    // starts the newest requested wallpaper. The skipped 102 is never mounted.
    const first = harness.pendingMounts.shift()
    first.resolve()
    await waitFor(() => harness.pendingMounts.length === 1, 'latest mount after first settles')
    assert.equal(harness.mountCalls.length, 2)
    assert.equal(harness.players[0].destroyed, true)
    assert.equal(harness.mountCalls[1].stage.parentNode === harness.layer(), true)
    assert.equal(harness.fetchLog.some(entry => entry.path.startsWith('/dsh-wallpaper/asset/102/')), false)

    const second = harness.pendingMounts.shift()
    second.resolve()
    await waitFor(() => harness.players.length === 2, 'latest player settled')
    await wait(10)
    assert.equal(harness.players[1].destroyed, false)
    assert.equal(harness.mountCalls.length, 2)
    assert.equal(harness.errors.length, 0, JSON.stringify(harness.errors))
  })

  it('starts the newest queued mount after a pending mount rejects, and destroys late mounts after teardown', async () => {
    const harness = makeHarness()
    harness.deferMount = true
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.pendingMounts.length === 1, 'first deferred mount')
    harness.status = makeStatus({ revision: 2 }, { currentId: '102' }, {
      id: '102', title: 'Wallpaper 102', previewRev: 'p-rev-102', rev: 'rev-102', media: { kind: 'scene', rev: 'm2' },
    })
    await harness.firePoll()
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media')?.src.includes('/preview/102'), 'queued preview')
    harness.pendingMounts.shift().reject(new Error('simulated renderer timeout'))
    await waitFor(() => harness.pendingMounts.length === 1, 'queued mount starts after rejection')
    assert.equal(harness.mountCalls.length, 2)
    assert.equal(harness.mountCalls[1].options.source.__source.kind, 'http')
    assert.equal(harness.errors.length, 0, JSON.stringify(harness.errors))

    // Unload with the last mount still pending. Its eventual resolution must
    // not resurrect the background or leave an undestroyed player.
    for (const dispose of [...harness.effects].reverse()) if (typeof dispose === 'function') dispose()
    harness.pendingMounts.shift().resolve()
    await waitFor(() => harness.players.length === 1, 'late player returned after teardown')
    await wait(10)
    assert.equal(harness.players[0].destroyed, true)
    assert.equal(harness.layer(), null)
    assert.equal(harness.mountCalls.length, 2)
    assert.equal(harness.errors.length, 0, JSON.stringify(harness.errors))
  })

  it('remounts A when the user returns to an in-flight A after briefly choosing B', async () => {
    const harness = makeHarness()
    harness.deferMount = true
    harness.plugin.apply(harness.ctx)
    await waitFor(() => harness.pendingMounts.length === 1, 'first pending A mount')
    harness.status = makeStatus({ revision: 2 }, { currentId: '102' }, {
      id: '102', title: 'Wallpaper 102', previewRev: 'p-rev-102', rev: 'rev-102', media: { kind: 'scene', rev: 'm2' },
    })
    await harness.firePoll()
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media')?.src.includes('/preview/102'), 'preview B')
    harness.status = makeStatus({ revision: 3 })
    await harness.firePoll()
    await waitFor(() => harness.stage()?.querySelector('img.dshw-bg-media')?.src.includes('/preview/101'), 'returned A preview')
    assert.equal(harness.mountCalls.length, 1, 'returning to A does not start a concurrent mount')

    harness.pendingMounts.shift().resolve()
    await waitFor(() => harness.pendingMounts.length === 1, 'fresh mount for returned A')
    assert.equal(harness.mountCalls.length, 2)
    assert.equal(harness.players[0].destroyed, true)
    assert.equal(harness.players.length, 1)
    harness.pendingMounts.shift().resolve()
    await waitFor(() => harness.players.length === 2, 'final A player settled')
    await wait(10)
    assert.equal(harness.players[1].destroyed, false, 'returned A is actually mounted')
    assert.equal(harness.mountCalls.length, 2)
    assert.equal(harness.errors.length, 0, JSON.stringify(harness.errors))
  })

  it('keeps transparency drafts across delayed saves and stale polls without losing newer edits', async () => {
    const harness = makeHarness()
    harness.deferMutations = true
    harness.plugin.apply(harness.ctx)
    const surface = harness.sandbox.__DSH_WALLPAPER_TEST__.surface
    await waitFor(() => Boolean(surface.draft.status()?.settings), 'initial status')

    surface.draft.previewTransparency({ base: 0.8 })
    assert.equal(surface.draft.status().settings.transparency.base, 0.8)
    await waitFor(() => harness.pendingMutations.length === 1, 'first transparency POST')
    assert.equal(harness.pendingMutations[0].body.transparency.base, 0.8)
    await harness.firePoll()
    assert.equal(surface.draft.status().settings.transparency.base, 0.8, 'stale poll keeps pending transparency')

    surface.draft.previewTransparency({ topbar: 0.7 })
    await wait(180)
    assert.equal(harness.pendingMutations.length, 1, 'second save waits behind first mutation')
    harness.pendingMutations.shift().resolve()
    await waitFor(() => harness.pendingMutations.length === 1 && harness.pendingMutations[0].body.transparency.topbar === 0.7, 'second transparency POST')
    assert.equal(surface.draft.status().settings.transparency.topbar, 0.7, 'first response does not erase newer edit')
    assert.equal(surface.draft.status().settings.transparency.base, 0.8)
    harness.pendingMutations.shift().resolve()
    await waitFor(() => surface.draft.status().revision === 3, 'second transparency response')
    assert.equal(surface.draft.status().settings.transparency.topbar, 0.7)
    assert.equal(surface.draft.status().settings.transparency.base, 0.8)
  })

  it('rolls back a failed global veil draft and lets reset operations supersede queued slider drafts', async () => {
    const harness = makeHarness()
    harness.deferMutations = true
    harness.plugin.apply(harness.ctx)
    const surface = harness.sandbox.__DSH_WALLPAPER_TEST__.surface
    await waitFor(() => Boolean(surface.draft.status()?.settings), 'initial status')

    surface.draft.previewGlobalDim(0.45)
    await waitFor(() => harness.pendingMutations.length === 1, 'dim POST')
    assert.equal(surface.draft.status().settings.dim, 0.45)
    harness.pendingMutations.shift().reject(new Error('simulated save failure'))
    await waitFor(() => surface.draft.status()?.settings?.dim === 0, 'dim rollback after failed POST')

    surface.draft.queueWallpaperOptions('101', { blur: 20 })
    await waitFor(() => harness.pendingMutations.length === 1, 'blur POST')
    assert.equal(surface.draft.status().settings.wallpapers['101'].blur, 20)
    surface.draft.queueWallpaperOptions('101', { blur: 5 })
    surface.draft.queueWallpaperOptions('101', { blur: 0, zoom: 1, positionX: 50, positionY: 50 })
    await wait(180)
    assert.equal(surface.draft.status().settings.wallpapers['101'].blur, 0, 'optimistic reset wins immediately')
    harness.pendingMutations.shift().resolve()
    await waitFor(() => harness.pendingMutations.length === 1 && harness.pendingMutations[0].body.patch.blur === 0, 'queued reset POST')
    assert.equal(surface.draft.status().settings.wallpapers['101'].blur, 0, 'older save response cannot restore stale blur')
    harness.pendingMutations.shift().resolve()
    await waitFor(() => surface.draft.status().revision >= 3, 'reset response')
    assert.equal(surface.draft.status().settings.wallpapers['101'].blur, 0)
    assert.equal(surface.draft.status().settings.wallpapers['101'].zoom, 1)
  })
})
