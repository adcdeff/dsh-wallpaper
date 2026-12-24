import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { WallpaperService } from '../index.js'
import { createRoutes, cspInsertionIndex, injectLocalOnlyCsp } from '../lib/routes.js'
import { computeFolderVersion } from '../lib/library.js'
import { StateStore } from '../lib/state.js'
import { finished, makeCtx, makeLibrary, makeReq, makeRes, writeFile } from './helpers.js'

function makeService(lib, extra = {}) {
  const { ctx } = makeCtx()
  return new WallpaperService({
    ctx, store: new StateStore(lib.stateFile),
    regQuery: async key => (String(key).includes('Valve') ? lib.steam : null),
    driveLetters: '', ...extra,
  })
}

async function makeWeb(lib, id = '101') {
  const folder = path.join(lib.workshop, id)
  await writeFile(path.join(folder, 'project.json'), JSON.stringify({
    type: 'web', file: 'index.html', preview: 'preview.jpg', title: 'Web test', contentrating: 'Everyone', tags: [],
  }))
  await writeFile(path.join(folder, 'index.html'), '<!doctype html><html><head></head><body>ok</body></html>')
  await writeFile(path.join(folder, 'preview.jpg'), 'jpeg-preview')
  return folder
}

describe('v0.12 hardened CSP and bounded Web fingerprint', () => {
  it('places CSP before every author-controlled context, including noscript/template decoys', () => {
    for (const decoy of [
      '<!doctype html><html><noscript><head></head></noscript><head><title>x</title></head></html>',
      '<!doctype html><html><template><head></head></template><head><title>x</title></head></html>',
      '<!doctype html><html><script>var s="<head></head>"</script><head></head></html>',
    ]) {
      const out = injectLocalOnlyCsp(decoy, 'http://127.0.0.1:4192')
      const metaAt = out.indexOf('<meta http-equiv="Content-Security-Policy"')
      assert.ok(metaAt > out.indexOf('<!doctype html>'))
      assert.ok(metaAt < out.indexOf('<html>'))
      assert.equal(cspInsertionIndex(decoy).hasHead, false)
    }
    const withProlog = '\uFEFF<!--lead-->\n<!DOCTYPE html PUBLIC "x"><html><noscript><head></head></noscript></html>'
    const out = injectLocalOnlyCsp(withProlog, 'http://127.0.0.1:1')
    assert.ok(out.startsWith('\uFEFF<!--lead-->\n<!DOCTYPE html PUBLIC "x"><meta http-equiv="Content-Security-Policy"'))
    assert.ok(out.indexOf('Content-Security-Policy') < out.indexOf('<html>'))
    assert.equal(injectLocalOnlyCsp('', 'http://127.0.0.1:1').startsWith('<meta http-equiv="Content-Security-Policy"'), true)
  })

  it('rejects an oversized code file before reading bytes and hashes wasm content', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dshw-v012-big-'))
    try {
      const big = path.join(root, 'big.js')
      const handle = await fs.open(big, 'w')
      await handle.truncate(20 * 1024 * 1024)
      await handle.close()
      let bytesRead = 0
      const tracked = new Proxy(fs, {
        get(target, property) {
          const value = target[property]
          if (property === 'open') {
            return async (...args) => {
              const opened = await value.apply(target, args)
              return new Proxy(opened, {
                get(inner, key) {
                  const method = inner[key]
                  if (key === 'read') return async (...readArgs) => { const result = await method.apply(inner, readArgs); bytesRead += result.bytesRead; return result }
                  return typeof method === 'function' ? method.bind(inner) : method
                },
              })
            }
          }
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
      await assert.rejects(() => computeFolderVersion(tracked, root), error => error.code === 'web-executable-too-large')
      assert.equal(bytesRead, 0, 'an oversized code file must not be read at all')
      await fs.rm(big)
      const wasm = path.join(root, 'module.wasm')
      await writeFile(wasm, 'AAAA')
      const before = await computeFolderVersion(fs, root)
      const stat = await fs.stat(wasm)
      await writeFile(wasm, 'BBBB')
      await fs.utimes(wasm, stat.atime, stat.mtime)
      const after = await computeFolderVersion(fs, root)
      assert.match(before, /^w3:/)
      assert.notEqual(after, before, 'wasm bytes must participate in the content fingerprint')
    } finally { await fs.rm(root, { recursive: true, force: true }) }
  })

  it('fails closed on too many entries and excessive nesting', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dshw-v012-tree-'))
    try {
      await writeFile(path.join(root, 'a', 'b', 'c', 'data.txt'), 'x')
      await assert.rejects(() => computeFolderVersion(fs, root, { maxEntries: 2 }), error => error.code === 'web-entries-limit')
      await assert.rejects(() => computeFolderVersion(fs, root, { maxDepth: 1 }), error => error.code === 'web-depth-limit')
      assert.match(await computeFolderVersion(fs, root, { maxEntries: 10, maxDepth: 5 }), /^w3:/)
    } finally { await fs.rm(root, { recursive: true, force: true }) }
  })
})

describe('v0.12 trust, path and readiness hardening', () => {
  it('requires the confirmed revision, refuses to auto-bind changed content, and blocks untrusted Web documents', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    try {
      await svc.library()
      const sceneRev = svc.items.get('101').contentVersion
      await assert.rejects(() => svc.updateTrust('101', 'scripts', true),
        error => error.status === 400 && error.code === 'expected-rev-required')
      await assert.rejects(() => svc.updateTrust('101', 'scripts', true, 'w3:wrong-revision'), error => error.status === 409 && error.code === 'content-changed')
      assert.equal(svc.status().trust.grants.length, 0)
      await svc.updateTrust('101', 'scripts', true, sceneRev)
      assert.equal(svc.status().trust.entries['101'].scripts, 'active')
      await svc.updateTrust('101', 'scripts', false)
      await fs.appendFile(path.join(lib.workshop, '101', 'scene.pkg'), '-changed')
      await assert.rejects(() => svc.updateTrust('101', 'scripts', true, sceneRev), error => error.status === 409 && error.code === 'content-changed')
      assert.equal(svc.status().trust.grants.length, 0, 'changed content must never be auto-bound by the same grant request')

      await fs.rm(path.join(lib.workshop, '101'), { recursive: true, force: true })
      await makeWeb(lib)
      svc.invalidateScans()
      const data = await svc.library()
      const web = data.items.find(item => item.id === '101')
      assert.equal(web.trustRev, svc.contentRevision(svc.items.get('101')))
      assert.equal(svc.webDocumentPolicy('101', 'index.html', svc.items.get('101').media.path), 'blocked')
      await svc.updateTrust('101', 'scripts', true, web.trustRev)
      assert.equal(svc.webDocumentPolicy('101', 'index.html'), 'html')
      await svc.updateTrust('101', 'network', true, web.trustRev)
      assert.equal(svc.webDocumentPolicy('101', 'index.html'), false)
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('rechecks the wallpaper folder identity before streaming previews or backgrounds', async () => {
    const lib = await makeLibrary()
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'dshw-v012-outside-'))
    const svc = makeService(lib)
    try {
      const folder = path.join(lib.workshop, '101')
      await writeFile(path.join(folder, 'project.json'), JSON.stringify({ type: 'image', file: 'wall.png', preview: 'preview.jpg', title: 'Image', contentrating: 'Everyone', tags: [] }))
      await writeFile(path.join(folder, 'wall.png'), 'WALL')
      await writeFile(path.join(folder, 'preview.jpg'), 'PREVIEW')
      svc.invalidateScans()
      await svc.library()
      await svc.select('101')
      const item = svc.items.get('101')
      const preview = { ...item.preview }
      const background = { ...item.background }
      assert.ok(await svc.resolvePreviewImage('101', preview))
      assert.ok(await svc.resolveCurrentImage(background))
      const routes = createRoutes(svc)
      const previewRoute = routes.find(route => route.path === '/dsh-wallpaper/preview')
      const imageRoute = routes.find(route => route.path === '/dsh-wallpaper/image')
      const previewUrl = `/dsh-wallpaper/preview/101?rev=${encodeURIComponent(preview.rev)}`
      const imageUrl = `/dsh-wallpaper/image?rev=${encodeURIComponent(background.rev)}`
      let res = makeRes()
      await previewRoute.handler(makeReq({ url: previewUrl }), res, new URL(previewUrl, 'http://localhost'))
      await finished(res)
      assert.equal(res.statusCode, 200)
      assert.equal(res.body(), 'PREVIEW')
      res = makeRes()
      await imageRoute.handler(makeReq({ url: imageUrl }), res, new URL(imageUrl, 'http://localhost'))
      await finished(res)
      assert.equal(res.statusCode, 200)
      assert.equal(res.body(), 'WALL')
      await fs.rename(folder, path.join(lib.root, 'original-101'))
      await writeFile(path.join(outside, 'preview.jpg'), 'OUTSIDE-PREVIEW')
      await writeFile(path.join(outside, 'wall.png'), 'OUTSIDE-WALL')
      await fs.symlink(outside, folder, 'junction')
      assert.equal(await svc.resolvePreviewImage('101', preview), null)
      assert.equal(await svc.resolveCurrentImage(background), null)
      assert.equal(await svc.resolveAsset('101', 'preview.jpg'), null)
      for (const [route, url] of [
        [previewRoute, previewUrl],
        [imageRoute, imageUrl],
      ]) {
        let denied = null
        try {
          await route.handler(makeReq({ url }), makeRes(), new URL(url, 'http://localhost'))
        } catch (error) { denied = error }
        assert.equal(denied?.status, 404)
        assert.equal(denied?.code, 'not-found')
      }
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }); await fs.rm(outside, { recursive: true, force: true }) }
  })

  it('uses canonical paths to verify requests made through an 8.3-style alias', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    const folder = await makeWeb(lib)
    const json = path.join(folder, 'longfilename.json')
    await writeFile(json, '{"a":1}')
    const canonicalizeAlias = p => path.basename(String(p)).toUpperCase() === 'LONGFI~1.JSO'
      ? path.join(path.dirname(String(p)), 'longfilename.json')
      : p
    const trackedFs = new Proxy(fs, {
      get(target, property) {
        const value = target[property]
        if (property === 'realpath') return async (...args) => value.call(target, canonicalizeAlias(args[0]), ...args.slice(1))
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    svc.fs = trackedFs
    try {
      svc.invalidateScans()
      await svc.library()
      await svc.updateTrust('101', 'scripts', true, svc.items.get('101').contentVersion)
      assert.ok(await svc.resolveAsset('101', 'LONGFI~1.JSO'), 'canonical code file is servable before change')
      const stat = await fs.stat(json)
      await writeFile(json, '{"a":2}')
      await fs.utimes(json, stat.atime, stat.mtime)
      assert.equal(await svc.resolveAsset('101', 'LONGFI~1.JSO'), null, 'short alias must not bypass full fingerprint verification')
      assert.equal(svc.status().trust.entries['101'].scripts, 'stale')
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('reports sanitized health and retries only transient state read failures', async () => {
    const { ctx } = makeCtx()
    let failCode = 'EBUSY'
    let loads = 0
    const store = {
      loadError: null, quarantined: null, loaded: false,
      settings: { enabled: false, currentId: null, rotation: { enabled: false, ids: [], intervalSeconds: 1800, order: 'random' }, rotateOnStartup: false },
      rotation: { cursor: 0, lastPickedAt: null, nextAt: null }, trust: {}, items: [],
      async load() { loads += 1; this.loadError = failCode || null; this.loaded = true },
      async saveSnapshot() {},
    }
    const svc = new WallpaperService({ ctx, store, regQuery: async () => null, driveLetters: '' })
    svc.stop()
    let health = await svc.health()
    assert.equal(health.ready, false)
    assert.equal(health.storage.loadError, 'EBUSY')
    assert.equal(health.storage.retryable, true)
    failCode = null
    health = await svc.retryStorage()
    assert.equal(health.ready, true)
    assert.equal(health.storage.loadError, null)
    assert.equal(loads, 2)

    failCode = 'newer-state-version'
    const unsupported = new WallpaperService({ ctx, store: { ...store, loadError: null, async load() { loads += 1; this.loadError = 'newer-state-version' } }, regQuery: async () => null, driveLetters: '' })
    const before = loads
    health = await unsupported.health()
    assert.equal(health.storage.loadError, 'newer-state-version')
    assert.equal(health.storage.retryable, false)
    await unsupported.retryStorage()
    assert.equal(loads, before + 1, 'non-transient errors are never retried into a write')
  })
})
