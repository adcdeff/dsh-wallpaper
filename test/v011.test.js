import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import { WallpaperService } from '../index.js'
import {
  computeFolderVersion, isCodeBearingWebPath, MAX_WEB_EXECUTABLE_BYTES, MAX_WEB_FILES,
} from '../lib/library.js'
import { StateStore } from '../lib/state.js'
import { makeCtx, makeLibrary, writeFile } from './helpers.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientSource = await fs.readFile(path.join(here, '..', 'client.js'), 'utf8')
const [hostSource, routesSource] = await Promise.all([
  fs.readFile(path.join(here, '..', 'index.js'), 'utf8'),
  fs.readFile(path.join(here, '..', 'lib', 'routes.js'), 'utf8'),
])

const ReactStub = {
  createElement: () => null,
  Fragment: 'Fragment',
  useCallback: fn => fn,
  useEffect() {},
  useMemo: fn => fn(),
  useRef: () => ({ current: null }),
  useState: value => [value, () => {}],
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}

function makeClientSurface() {
  const style = () => ({
    colorScheme: '',
    getPropertyValue: () => '',
    getPropertyPriority: () => '',
    setProperty() {},
    removeProperty() {},
  })
  const element = tag => ({
    tagName: String(tag).toUpperCase(), style: style(), dataset: {}, children: [], textContent: '', removed: false,
    setAttribute() {}, getAttribute: () => null, hasAttribute: () => false, removeAttribute() {},
    append(...nodes) { this.children.push(...nodes) }, remove() { this.removed = true },
  })
  const body = { style: style(), dataset: {}, children: [], append(child) { this.children.push(child) }, insertBefore() {} }
  const document = {
    head: { append() {} }, body, documentElement: { style: style() }, visibilityState: 'visible',
    addEventListener() {}, removeEventListener() {}, createElement: element,
  }
  const sandbox = {
    __DSH_WALLPAPER_TEST__: {}, console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, AbortController, document,
    MutationObserver: class { observe() {} disconnect() {} },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
    location: { origin: 'http://localhost' },
  }
  sandbox.window = {
    __ModuleLoader__: { load: definition => sandbox.__registered.push(definition) },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }),
  }
  sandbox.__registered = []
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(clientSource, sandbox, { filename: 'client.js' })
  const plugin = sandbox.__registered[0].factory(() => ReactStub)
  return sandbox.__DSH_WALLPAPER_TEST__.surface
}

async function makeWeb(lib, id = '101') {
  const folder = path.join(lib.workshop, id)
  await writeFile(path.join(folder, 'project.json'), JSON.stringify({
    type: 'web', file: 'index.html', preview: 'preview.jpg', title: 'Web test', contentrating: 'Everyone', tags: [],
  }))
  await writeFile(path.join(folder, 'index.html'), '<!doctype html><html><head></head><body><script src="app.js"></script></body></html>')
  await writeFile(path.join(folder, 'app.js'), 'console.log("v1")')
  await writeFile(path.join(folder, 'other.html'), '<p>other</p>')
  await writeFile(path.join(folder, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  await writeFile(path.join(folder, 'poster.png'), 'png-binary')
  await writeFile(path.join(folder, 'preview.jpg'), 'jpeg-preview')
  return folder
}

function makeService(lib, extra = {}) {
  const { ctx } = makeCtx()
  return new WallpaperService({
    ctx, store: new StateStore(lib.stateFile),
    regQuery: async key => (String(key).includes('Valve') ? lib.steam : null),
    driveLetters: '', ...extra,
  })
}

describe('v0.11 Web fingerprint and verification coordination', () => {
  it('hashes code content even when size and mtime are preserved, and rejects partial fingerprints', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dshw-v011-web-'))
    try {
      const html = path.join(root, 'index.html')
      await writeFile(html, '<script>1</script>')
      await writeFile(path.join(root, 'poster.png'), 'non-code')
      const before = await computeFolderVersion(fs, root)
      const stat = await fs.stat(html)
      await writeFile(html, '<script>2</script>')
      await fs.utimes(html, stat.atime, stat.mtime)
      const after = await computeFolderVersion(fs, root)
      assert.match(before, /^w3:[0-9a-f]{32}$/)
      assert.notEqual(after, before, 'code content hash must catch same-size, same-mtime changes')
      assert.equal(isCodeBearingWebPath('index.html'), true)
      assert.equal(isCodeBearingWebPath('app.js'), true)
      assert.equal(isCodeBearingWebPath('poster.png'), false)
      assert.equal(MAX_WEB_FILES, 5000)
      assert.equal(MAX_WEB_EXECUTABLE_BYTES, 16 * 1024 * 1024)
      assert.equal(isCodeBearingWebPath('module.wasm'), true)

      await assert.rejects(() => computeFolderVersion(fs, root, { maxFiles: 1 }),
        error => error instanceof Error && error.code === 'web-files-limit')
      await assert.rejects(() => computeFolderVersion(fs, root, { maxCodeBytes: 4 }),
        error => error instanceof Error && error.code === 'web-executable-too-large')

      const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'dshw-v011-linked-'))
      try {
        await fs.symlink(outside, path.join(root, 'linked'), 'junction')
        await assert.rejects(() => computeFolderVersion(fs, root),
          error => error instanceof Error && error.code === 'web-layout-unsupported')
      } finally { await fs.rm(outside, { recursive: true, force: true }) }
    } finally { await fs.rm(root, { recursive: true, force: true }) }
  })

  it('fails closed on a linked Web folder while retaining preview/project access and refusing script grants', async () => {
    const lib = await makeLibrary()
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'dshw-v011-link-target-'))
    const svc = makeService(lib)
    try {
      const folder = await makeWeb(lib)
      await fs.symlink(outside, path.join(folder, 'linked'), 'junction')
      svc.invalidateScans()
      const library = await svc.library()
      const item = library.items.find(entry => entry.id === '101')
      assert.equal(item.webIssue, 'web-layout-unsupported')
      assert.equal(item.media.kind, 'web')
      await assert.rejects(() => svc.updateTrust('101', 'scripts', true, 'w3:any'),
        error => error.status === 409 && error.code === 'web-layout-unsupported')
      assert.equal(svc.status().trust.grants.length, 0)
      assert.ok(await svc.resolveAsset('101', 'project.json'), 'untouched preview metadata remains readable')
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }); await fs.rm(outside, { recursive: true, force: true }) }
  })

  it('coalesces concurrent executable checks, skips folder scans for binary assets, and invalidates on change', async () => {
    const lib = await makeLibrary()
    const counts = { opendir: 0, open: 0, readdir: 0, readFile: 0 }
    const trackedFs = new Proxy(fs, {
      get(target, property) {
        const value = target[property]
        if (Object.hasOwn(counts, property)) {
          return (...args) => { counts[property] += 1; return value.apply(target, args) }
        }
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const svc = makeService(lib, { fs: trackedFs })
    try {
      const folder = await makeWeb(lib)
      await svc.library()
      await svc.updateTrust('101', 'scripts', true, svc.items.get('101').contentVersion)
      assert.equal(svc.status().trust.entries['101'].scripts, 'active')
      for (const key of Object.keys(counts)) counts[key] = 0

      const assets = await Promise.all(['index.html', 'app.js', 'other.html', 'icon.svg', 'project.json']
        .map(relative => svc.resolveAsset('101', relative)))
      assert.ok(assets.every(Boolean))
      assert.equal(counts.opendir, 1, 'parallel executable requests share one folder enumeration')
      assert.ok(counts.open >= 5, 'code-bearing files are content-hashed')

      for (const key of Object.keys(counts)) counts[key] = 0
      assert.ok(await svc.resolveAsset('101', 'poster.png'))
      for (const key of Object.keys(counts)) assert.equal(counts[key], 0)

      const app = path.join(folder, 'app.js')
      const stat = await fs.stat(app)
      await writeFile(app, 'console.log("v2")')
      await fs.utimes(app, stat.atime, stat.mtime)
      assert.equal(await svc.resolveAsset('101', 'app.js'), null)
      assert.equal(svc.status().trust.entries['101'].scripts, 'stale')
      assert.equal(await svc.resolveAsset('101', 'poster.png'), null, 'a known stale grant refuses every asset')
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })
})

describe('v0.11 client pending drafts', () => {
  it('overlays newest transparency and per-wallpaper options over an older server response', () => {
    const surface = makeClientSurface()
    const settings = {
      transparency: { topbar: 0.1, sidebar: 0.2, composer: 0.3, base: 0.4 },
      wallpapers: { 101: { blur: 1, zoom: 1, color: null }, 102: { blur: 3 } },
    }
    const pendingOptions = new Map([['101', { patch: { blur: 12, zoom: 2.25, positionX: 37 }, seq: 9 }]])
    const merged = surface.mergePendingSettings(settings, { base: 0.85, composer: 0.65 }, pendingOptions)
    assert.deepEqual(JSON.parse(JSON.stringify(merged.transparency)), { topbar: 0.1, sidebar: 0.2, composer: 0.65, base: 0.85 })
    assert.deepEqual(JSON.parse(JSON.stringify(merged.wallpapers[101])), { blur: 12, zoom: 2.25, color: null, positionX: 37 })
    assert.deepEqual(JSON.parse(JSON.stringify(merged.wallpapers[102])), { blur: 3 })
    assert.equal(settings.wallpapers[101].blur, 1, 'server snapshot is not mutated')

    // Once the matching save settles both drafts are cleared, exposing the
    // authoritative response with no leftover optimistic values.
    assert.equal(surface.mergePendingSettings(settings, null, new Map()), settings)
    // Dictionaries expose localized reasons for all public Web validation issues.
    for (const locale of ['en', 'zh']) {
      for (const issue of ['web-files-limit', 'web-executable-too-large', 'web-layout-unsupported', 'web-entries-limit', 'web-depth-limit', 'web-unreadable']) {
        assert.equal(typeof surface.dictionaries[locale][`webIssue.${issue}`], 'string')
      }
    }
  })

  it('keeps interval drafts valid, navigates cards by grid arrows, and localizes diagnostics/errors', () => {
    const surface = makeClientSurface()
    assert.deepEqual(JSON.parse(JSON.stringify(surface.intervalDraft('1800', 'seconds'))), { valid: true, seconds: 1800 })
    assert.deepEqual(JSON.parse(JSON.stringify(surface.intervalDraft('1.5', 'minutes'))), { valid: true, seconds: 90 })
    assert.equal(surface.intervalDraft('18', 'seconds').valid, false)
    assert.equal(surface.intervalDraft('18', 'seconds').seconds, null)
    assert.equal(surface.intervalDraft('24', 'hours').valid, true)
    assert.equal(surface.intervalDraft('25', 'hours').valid, false)
    assert.equal(surface.intervalDraft('', 'seconds').valid, false)

    assert.equal(surface.nextRovingIndex(6, 0, 'ArrowDown', 6), 0)
    assert.equal(surface.nextRovingIndex(13, 0, 'ArrowDown', 6), 6)
    assert.equal(surface.nextRovingIndex(13, 7, 'ArrowDown', 6), 7)
    assert.equal(surface.nextRovingIndex(13, 7, 'ArrowUp', 6), 1)
    assert.equal(surface.nextRovingIndex(13, 1, 'ArrowUp', 6), 1)
    assert.equal(surface.nextRovingIndex(6, 5, 'ArrowRight', 6), 0)
    assert.equal(surface.nextRovingIndex(6, 0, 'ArrowLeft', 6), 5)
    assert.equal(surface.nextRovingIndex(13, 9, 'ArrowUp', 6), 3)
    assert.equal(surface.nextRovingIndex(6, 3, 'Home', 6), 0)
    assert.equal(surface.nextRovingIndex(6, 3, 'End', 6), 5)
    assert.equal(surface.nextRovingIndex(0, 0, 'ArrowRight', 6), -1)

    const en = surface.dictionaries.en
    const zh = surface.dictionaries.zh
    const t = (key, vars) => {
      let text = en[key] ?? key
      for (const [name, value] of Object.entries(vars || {})) text = text.replaceAll(`{${name}}`, String(value))
      return text
    }
    const diagnostics = surface.libraryDiagnostics(t, {
      notes: ['extra-folder-missing', 'extra-folder-missing'],
      sources: [{ kind: 'extra', error: 'unreadable' }],
      path: 'C:/private/secret',
    })
    assert.equal(diagnostics.length, 2)
    assert.ok(diagnostics.every(line => !line.includes('C:/private/secret') && !line.includes('C:/')))
    assert.ok(diagnostics.some(line => line.includes('Extra folder')))
    assert.ok(diagnostics.some(line => line.includes('extra-folder-missing') === false))
    assert.equal(surface.localizedError({ code: 'content-changed', message: 'raw' }, t), en['error.content-changed'])
    assert.equal(surface.localizedError({ code: 'unknown-code', message: 'raw detail' }, t), 'raw detail')

    // Every HTTP error code the Host or routes can emit must have its own
    // translation, so a Chinese UI never falls back to the Host's English text.
    const hostCodes = new Set()
    for (const match of hostSource.matchAll(/new HttpError\(\s*\d+\s*,\s*'([a-z0-9-]+)'/g)) hostCodes.add(match[1])
    const issueBlock = /const WEB_ISSUE_MESSAGES = Object\.freeze\(\{([\s\S]*?)\n\}\)/.exec(hostSource)?.[1] ?? ''
    for (const match of issueBlock.matchAll(/'([a-z0-9-]+)':\s*'/g)) hostCodes.add(match[1])
    for (const match of routesSource.matchAll(/new HttpError\(\s*\d+\s*,\s*'([a-z0-9-]+)'/g)) hostCodes.add(match[1])
    for (const match of routesSource.matchAll(/sendError\(res,\s*\d+,\s*'([a-z0-9-]+)'/g)) hostCodes.add(match[1])
    for (const code of ['unknown-wallpaper', 'empty-rotation-list', 'scripts-not-authorized', 'asset-too-large', 'web-files-limit', 'state-unavailable']) {
      assert.ok(hostCodes.has(code), `HTTP error extraction must include ${code}`)
    }
    assert.ok(hostCodes.size >= 24, 'HTTP error extraction must cover the Host and route error families')
    const tzh = (key, vars) => {
      let text = zh[key] ?? key
      for (const [name, value] of Object.entries(vars || {})) text = text.replaceAll(`{${name}}`, String(value))
      return text
    }
    for (const code of hostCodes) {
      assert.equal(typeof en[`error.${code}`], 'string', `missing English translation for ${code}`)
      assert.equal(typeof zh[`error.${code}`], 'string', `missing Chinese translation for ${code}`)
      assert.equal(surface.localizedError({ code, message: 'Host-only English detail' }, t), en[`error.${code}`], code)
      assert.equal(surface.localizedError({ code, message: 'Host-only English detail' }, tzh), zh[`error.${code}`], code)
      assert.notEqual(surface.localizedError({ code, message: 'Host-only English detail' }, tzh), 'Host-only English detail', code)
    }
    assert.equal(surface.localizedError({}, t), en['error.unknown'])
    assert.equal(surface.localizedError({}, tzh), zh['error.unknown'])
    assert.equal(surface.localizedError(null, tzh), zh['error.unknown'])
    assert.equal(surface.localizedError(new Error(''), tzh), zh['error.unknown'])
    assert.equal(surface.localizedError('raw detail', tzh), 'raw detail')
  })
})
