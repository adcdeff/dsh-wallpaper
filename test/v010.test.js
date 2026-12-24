import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { describe, it } from 'node:test'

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

const DEFAULT_STYLE = {
  position: 'static',
  backgroundColor: 'rgba(0, 0, 0, 0)',
  backgroundImage: 'none',
  boxShadow: 'none',
  borderRadius: '0px',
}

function makeSelectorMatcher() {
  const matchesList = (node, selector) => selector.split(',').some(part => matchesCompound(node, part.trim()))
  const matchesCompound = (node, compound) => {
    let rest = compound
    const negated = []
    rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => { negated.push(inner.trim()); return '' })
    if (negated.some(inner => matchesList(node, inner))) return false
    const tag = /^[a-zA-Z][\w-]*/.exec(rest)
    if (tag) {
      if (node.tagName !== tag[0].toUpperCase()) return false
      rest = rest.slice(tag[0].length)
    }
    for (const match of rest.matchAll(/\.([\w-]+)/g)) {
      if (!String(node.className).split(/\s+/).includes(match[1])) return false
    }
    for (const match of rest.matchAll(/#([\w-]+)/g)) {
      if (node.id !== match[1]) return false
    }
    for (const match of rest.matchAll(/\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g)) {
      const name = match[1]
      if (!node.hasAttribute(name)) return false
      const expected = match[2] ?? match[3] ?? match[4]
      if (expected !== undefined && node.getAttribute(name) !== expected) return false
    }
    const leftover = rest.replace(/\.[\w-]+|#[\w-]+|\[[^\]]*\]/g, '').trim()
    if (leftover !== '') throw new Error(`unsupported selector: ${compound}`)
    return true
  }
  return matchesList
}

function makeDom() {
  const matches = makeSelectorMatcher()
  const makeNode = (tag, attrs = {}, options = {}) => {
    const initialAttrs = { ...attrs }
    const className = options.className ?? initialAttrs.className ?? initialAttrs.class ?? ''
    delete initialAttrs.className
    delete initialAttrs.class
    const node = {
      tagName: String(tag).toUpperCase(),
      id: options.id ?? initialAttrs.id ?? '',
      className,
      attrs: new Map(),
      children: [],
      parentElement: null,
      textContent: '',
      rect: options.rect ?? { width: 100, height: 100 },
      style: { ...DEFAULT_STYLE, ...(options.style ?? {}) },
      setAttribute(name, value) { this.attrs.set(name, String(value)) },
      getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null },
      hasAttribute(name) { return this.attrs.has(name) },
      removeAttribute(name) { this.attrs.delete(name) },
      append(...nodes) {
        for (const child of nodes) {
          if (child.parentElement) child.parentElement.removeChild(child)
          child.parentElement = this
          this.children.push(child)
        }
      },
      removeChild(child) {
        const index = this.children.indexOf(child)
        if (index >= 0) { this.children.splice(index, 1); child.parentElement = null }
      },
      remove() { if (this.parentElement) this.parentElement.removeChild(this) },
      getBoundingClientRect() {
        return { width: this.rect.width, height: this.rect.height, top: 0, left: 0, right: this.rect.width, bottom: this.rect.height }
      },
      matches(selector) { return matches(this, selector) },
      closest(selector) {
        for (let current = this; current; current = current.parentElement) {
          if (matches(current, selector)) return current
        }
        return null
      },
      querySelectorAll(selector) {
        const found = []
        const visit = parent => {
          for (const child of parent.children) {
            if (matches(child, selector)) found.push(child)
            visit(child)
          }
        }
        visit(this)
        return found
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null },
      contains(other) {
        for (let current = other; current; current = current.parentElement) {
          if (current === this) return true
        }
        return false
      },
    }
    for (const [name, value] of Object.entries(initialAttrs)) node.setAttribute(name, value)
    return node
  }

  const body = makeNode('body')
  const appRoot = makeNode('div', { id: 'root' })
  const frame = makeNode('div', { className: 'frame' })
  const sidebarCol = makeNode('div', { className: 'sidebarCol' })
  const sidebarRoot = makeNode('div', { className: 'sidebarRoot' })
  const sidebarToggle = makeNode('button', { 'data-sidebar-toggle': 'true' })
  const scrollport = makeNode('div', { 'data-sidebar-scrollport': '' })
  sidebarRoot.append(sidebarToggle, scrollport)
  sidebarCol.append(sidebarRoot)
  const centerCol = makeNode('div', { className: 'centerCol' })
  const mainPanel = makeNode('div', { className: 'mainPanel' })
  const content = makeNode('div', { className: 'content' })
  const composerSeat = makeNode('div', { className: 'composerSeat' })
  const composerCard = makeNode('div', { 'data-composer-card': 'true' })
  const composerDock = makeNode('div', { 'data-composer-dock': 'true' })
  composerSeat.append(composerCard)
  content.append(composerSeat, composerDock)
  mainPanel.append(content)
  centerCol.append(mainPanel)
  const shellOverlay = makeNode('div', { 'data-shell-overlay': 'true' })
  frame.append(sidebarCol, centerCol, shellOverlay)
  appRoot.append(frame)
  const bgLayer = makeNode('div', { id: 'dshw-bg-layer' })
  const modalRoot = makeNode('div', { className: 'Modal_root', role: 'presentation' })
  const modalMask = makeNode('div', { className: 'Modal_mask_abc', 'aria-hidden': 'true' })
  const dialog = makeNode('div', {
    className: 'Modal_dialog Modal_warning RiskConfirmation_confirmation',
    role: 'dialog', 'aria-modal': 'true',
  }, { rect: { width: 440, height: 244 }, style: { backgroundColor: 'rgba(44, 44, 46, 1)' } })
  modalRoot.append(modalMask, dialog)
  body.append(appRoot, bgLayer, modalRoot)

  const document = {
    body,
    documentElement: body,
    querySelector: selector => body.querySelector(selector),
    querySelectorAll: selector => body.querySelectorAll(selector),
  }
  return {
    document, body, frame, sidebarCol, sidebarRoot, sidebarToggle, scrollport,
    centerCol, mainPanel, content, composerSeat, composerCard, composerDock,
    shellOverlay, bgLayer, modalRoot, modalMask, dialog,
  }
}

function makeSurface(dom) {
  const sandbox = {
    __DSH_WALLPAPER_TEST__: {},
    __registered: [],
    console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    AbortController,
    URL,
    location: { origin: 'http://localhost' },
    document: dom.document,
    getComputedStyle: node => node.style,
  }
  sandbox.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    __ModuleLoader__: { load: definition => sandbox.__registered.push(definition) },
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: 'client.js' })
  sandbox.__registered[0].factory(() => ReactStub)
  return sandbox.__DSH_WALLPAPER_TEST__.surface
}

describe('v0.10 fixed floating-UI readability', () => {
  it('keeps dialog and mask markers when layout refreshes take the slow path', () => {
    const dom = makeDom()
    const surface = makeSurface(dom)

    assert.equal(surface.markRegions(), true)
    assert.equal(dom.frame.hasAttribute('data-dshw-frame'), true)
    assert.equal(dom.sidebarCol.hasAttribute('data-dshw-sidebar-col'), true)
    assert.equal(dom.scrollport.hasAttribute('data-dshw-sidebar-part'), true)
    assert.equal(dom.centerCol.hasAttribute('data-dshw-center'), true)
    assert.equal(dom.composerSeat.hasAttribute('data-dshw-center-part'), true)
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-surface'), true)
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-solid-candidate'), true)
    assert.equal(dom.modalMask.hasAttribute('data-dshw-dialog-mask'), true)

    // Removing the normal sidebar anchors forces the non-fast layout path.
    // It must rebuild layout markers without clearing readable/mask markers.
    dom.scrollport.remove()
    dom.sidebarToggle.remove()
    assert.equal(surface.markRegions(), true)
    assert.equal(dom.sidebarCol.hasAttribute('data-dshw-sidebar-col'), false)
    assert.equal(dom.sidebarRoot.hasAttribute('data-dshw-sidebar-part'), false)
    assert.equal(dom.centerCol.hasAttribute('data-dshw-center'), true)
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-surface'), true)
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-solid-candidate'), true)
    assert.equal(dom.modalMask.hasAttribute('data-dshw-dialog-mask'), true)

    // Removing the composer anchor updates the center marker, still without
    // touching floating-UI markers.
    dom.composerSeat.remove()
    dom.composerDock.remove()
    assert.equal(surface.markRegions(), true)
    assert.equal(dom.centerCol.hasAttribute('data-dshw-center'), false)
    assert.equal(dom.mainPanel.hasAttribute('data-dshw-center-part'), false)
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-surface'), true)
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-solid-candidate'), true)
    assert.equal(dom.modalMask.hasAttribute('data-dshw-dialog-mask'), true)
  })

  it('clears layout and readability markers independently', () => {
    const dom = makeDom()
    const surface = makeSurface(dom)
    surface.markRegions()

    surface.clearRegionMarkers()
    assert.equal(dom.frame.hasAttribute('data-dshw-frame'), false)
    assert.equal(dom.sidebarCol.hasAttribute('data-dshw-sidebar-col'), false)
    assert.equal(dom.centerCol.hasAttribute('data-dshw-center'), false)
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-surface'), true)
    assert.equal(dom.modalMask.hasAttribute('data-dshw-dialog-mask'), true)

    surface.clearReadableSurfaces()
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-surface'), false)
    assert.equal(dom.dialog.hasAttribute('data-dshw-readable-solid-candidate'), false)
    assert.equal(dom.modalMask.hasAttribute('data-dshw-dialog-mask'), false)
  })

  it('always renders overlay protection CSS without any readabilityFloor field', () => {
    const dom = makeDom()
    const surface = makeSurface(dom)
    const css = surface.regionCssText({ settings: { transparency: { topbar: 1, sidebar: 1, composer: 1, base: 1 } } }, 'dark')
    assert.ok(css.includes('[data-dshw-readable-surface]:not(.dshw-root){'))
    assert.ok(css.includes('--dsw-alias-bg-layer-2:rgba(44,44,46,1);'))
    assert.ok(css.includes('[data-dshw-readable-solid]:not(.dshw-root){background:rgba(44,44,46,1)!important}'))
    assert.equal('setting.readabilityFloor' in surface.dictionaries.en, false)
    assert.equal('setting.readabilityFloor' in surface.dictionaries.zh, false)
  })
})
