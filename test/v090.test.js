import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { WallpaperService } from '../index.js'
import { StateStore } from '../lib/state.js'
import { MAX_STATE_BYTES } from '../lib/state.js'
import { injectLocalOnlyCsp, cspInsertionIndex } from '../lib/routes.js'
import { makeCtx, makeLibrary, writeFile } from './helpers.js'

function makeService(lib, store = new StateStore(lib.stateFile)) {
  const { ctx } = makeCtx()
  return new WallpaperService({
    ctx, store,
    regQuery: async key => (String(key).includes('Valve') ? lib.steam : null),
    driveLetters: '',
  })
}

async function makeWeb(lib, id = '101') {
  const folder = path.join(lib.workshop, id)
  await writeFile(path.join(folder, 'project.json'), JSON.stringify({
    type: 'web', file: 'index.html', preview: 'preview.jpg', title: 'Web test', contentrating: 'Everyone', tags: [],
  }))
  await writeFile(path.join(folder, 'index.html'), '<!doctype html><html><head><title>w</title></head><body><script src="app.js"></script></body></html>')
  await writeFile(path.join(folder, 'app.js'), 'console.log("v1")')
  await writeFile(path.join(folder, 'other.html'), '<script>fetch("https://example.invalid")</script>')
  await writeFile(path.join(folder, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("https://example.invalid")</script></svg>')
}

describe('v0.9 security and state hardening', () => {
  it('injects CSP before any author-controlled markup, preserving only leading comments and doctype', () => {
    const decoy = '<!doctype html><html><!-- <head> --><script>var decoy="<head>";</script><head><title>x</title></head><body>ok</body></html>'
    const out = injectLocalOnlyCsp(decoy, 'http://127.0.0.1:4192')
    const metaAt = out.indexOf('<meta http-equiv="Content-Security-Policy"')
    assert.ok(metaAt > out.indexOf('<!doctype html>'), 'meta follows a leading doctype')
    assert.ok(metaAt < out.indexOf('<!-- <head> -->'), 'meta precedes comments and decoys that could hide it')
    assert.ok(metaAt < out.indexOf('<script>'), 'meta precedes script/raw-text contexts')
    assert.ok(out.includes('var decoy="<head>";'))
    // A decoy in a style raw-text element cannot capture the policy.
    const style = '<html><style>/*<head>*/</style><head></head></html>'
    assert.equal(cspInsertionIndex(style).index, 0)
    // No <head>: the insertion lands after the html tag / doctype rather than before it.
    const bare = '<!doctype html><html><body>x</body></html>'
    assert.match(injectLocalOnlyCsp(bare, 'http://127.0.0.1:1'), /^<!doctype html><meta http-equiv="Content-Security-Policy"/)
  })

  it('applies restricted local-only policy to every executable Web document, not just the entry', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    try {
      await makeWeb(lib)
      // Trust must be granted after the web fixture exists and the scan sees it.
      svc.invalidateScans()
      await svc.ensureScan(true)
      const webRev = svc.items.get('101').contentVersion
      await svc.updateTrust('101', 'scripts', true, webRev)
      assert.equal(svc.webDocumentPolicy('101', 'other.html'), 'html')
      assert.equal(svc.webDocumentPolicy('101', 'nested/child.xhtml'), 'html')
      assert.equal(svc.webDocumentPolicy('101', 'icon.svg'), 'svg')
      assert.equal(svc.webDocumentPolicy('101', 'app.js'), false)
      await svc.updateTrust('101', 'network', true, webRev)
      assert.equal(svc.webDocumentPolicy('101', 'other.html'), false)
      await svc.updateTrust('101', 'network', false)
      assert.equal(svc.webDocumentPolicy('101', 'other.html'), 'html')
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('invalidates trust immediately when executable content changes (Web and Scene)', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    try {
      await makeWeb(lib)
      svc.invalidateScans()
      await svc.ensureScan(true)
      await svc.updateTrust('101', 'scripts', true, svc.items.get('101').contentVersion)
      assert.equal(svc.status().trust.entries['101'].scripts, 'active')
      // Even a non-entry script change must invalidate the folder-scoped grant.
      await writeFile(path.join(lib.workshop, '101', 'app.js'), 'console.log("v2 changed")')
      assert.equal(await svc.resolveAsset('101', 'index.html'), null)
      assert.equal(svc.status().trust.entries['101'].scripts, 'stale')
      // Scene package replacement behaves the same way.
      await svc.ensureScan(true)
      await svc.updateTrust('102', 'scripts', true, svc.items.get('102').contentVersion)
      assert.equal(svc.status().trust.entries['102'].scripts, 'active')
      await writeFile(path.join(lib.workshop, '102', 'scene.pkg'), 'scene-pkg-102-changed')
      assert.equal(await svc.resolveAsset('102', 'project.json'), null)
      assert.equal(svc.status().trust.entries['102'].scripts, 'stale')
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('allows revoking missing grants and rejects scripts for video/image', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    try {
      await svc.library()
      await svc.updateTrust('101', 'scripts', true, svc.items.get('101').contentVersion)
      await fs.rm(path.join(lib.workshop, '101'), { recursive: true, force: true })
      await svc.rescan()
      assert.equal(svc.status().trust.grants.find(g => g.id === '101')?.missing, true)
      const revoked = await svc.updateTrust('101', 'scripts', false)
      assert.equal(revoked.trust.grants.some(g => g.id === '101'), false)
      // An image wallpaper cannot receive a meaningless scripts grant.
      await writeFile(path.join(lib.workshop, '103', 'project.json'), JSON.stringify({
        type: 'image', file: 'wall.png', preview: 'preview.jpg', title: 'Image', contentrating: 'Everyone', tags: [],
      }))
      await writeFile(path.join(lib.workshop, '103', 'wall.png'), 'not-a-real-png-but-a-file')
      await svc.rescan()
      await assert.rejects(() => svc.updateTrust('103', 'scripts', true), error => error.status === 400)
      await assert.rejects(() => svc.updateTrust('999999', 'scripts', true), error => error.status === 404)
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('rejects rotation lists over the limit instead of silently truncating', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    try {
      const ids = Array.from({ length: 2001 }, (_, i) => String(800000 + i))
      await assert.rejects(() => svc.updateSettings({ rotation: { enabled: true, ids } }), error => error.status === 409 && error.code === 'rotation-limit')
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('a fired timer callback that loses the race with disabling rotation does not rotate', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    try {
      await svc.library()
      await svc.select('101')
      await svc.updateSettings({ rotation: { enabled: true, ids: ['101', '102', '103'], order: 'sequential' } })
      let releaseSave
      const saveGate = new Promise(resolve => { releaseSave = resolve })
      const originalSave = svc.store.saveSnapshot.bind(svc.store)
      let gateNext = true
      svc.store.saveSnapshot = async snapshot => {
        if (gateNext) { gateNext = false; await saveGate }
        return originalSave(snapshot)
      }
      const disable = svc.updateSettings({ rotation: { enabled: false } })
      while (svc.queueDepth === 0) await new Promise(resolve => setImmediate(resolve))
      // The timer callback already passed its pre-enqueue check and is now
      // queued behind the still-saving disable operation.
      const tick = svc.enqueue(() => svc._rotateLocked({ fromTimer: true }))
      releaseSave()
      const [, result] = await Promise.all([disable, tick])
      assert.equal(result.ok, false)
      assert.equal(svc.store.settings.currentId, '101')
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('clears both rotation triggers when no valid ids remain, including rotateOnStartup only', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    try {
      await svc.library()
      await svc.updateSettings({ rotation: { enabled: false, ids: ['101', '102'] }, rotateOnStartup: true })
      await fs.rm(path.join(lib.workshop, '101'), { recursive: true, force: true })
      await fs.rm(path.join(lib.workshop, '102'), { recursive: true, force: true })
      await svc.rescan()
      assert.equal(svc.store.settings.rotateOnStartup, false)
      assert.equal(svc.store.settings.rotation.enabled, false)
      // If periodic rotation is on while only invalid ids remain, remove hides
      // the last valid id and must also clear both triggers.
      await fs.mkdir(path.join(lib.workshop, '101'), { recursive: true })
      await writeFile(path.join(lib.workshop, '101', 'project.json'), JSON.stringify({ type: 'scene', file: 'scene.json', preview: 'preview.jpg', title: 'A', contentrating: 'Everyone', tags: [] }))
      await writeFile(path.join(lib.workshop, '101', 'preview.jpg'), 'a')
      await writeFile(path.join(lib.workshop, '101', 'scene.pkg'), 'a')
      await svc.rescan()
      await svc.updateSettings({ rotation: { enabled: true, ids: ['101', '102'] }, rotateOnStartup: true })
      await svc.removeWallpapers('101')
      assert.equal(svc.store.settings.rotation.enabled, false)
      assert.equal(svc.store.settings.rotateOnStartup, false)
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('waits for state load before applying mutations, preserving persisted settings', async () => {
    const lib = await makeLibrary()
    const first = makeService(lib)
    try {
      await first.library()
      await first.select('102')
      await first.updateSettings({ dim: 0.4, rotation: { enabled: false } })
    } finally { first.stop() }
    const store = new StateStore(lib.stateFile)
    let release
    const gate = new Promise(resolve => { release = resolve })
    const originalLoad = store.load.bind(store)
    store.load = async () => { await gate; return originalLoad() }
    const svc = makeService(lib, store)
    try {
      const started = svc.start()
      const update = svc.updateSettings({ dim: 0.2 })
      let settled = false
      update.then(() => { settled = true })
      await new Promise(resolve => setTimeout(resolve, 20))
      assert.equal(settled, false, 'mutation must wait for store.load()')
      release()
      await started
      await update
      assert.equal(svc.store.settings.currentId, '102')
      assert.equal(svc.store.settings.dim, 0.2)
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('serializes scan reconciliation with user updates so neither overwrites the other', async () => {
    const lib = await makeLibrary()
    const svc = makeService(lib)
    try {
      await svc.library()
      await svc.select('101')
      await svc.updateSettings({ rotation: { enabled: true, ids: ['101', '102'], order: 'sequential' } })
      await fs.rm(path.join(lib.workshop, '101'), { recursive: true, force: true })
      svc.scannedAt = 0
      let releaseSave
      const saveGate = new Promise(resolve => { releaseSave = resolve })
      let beganSave
      const saveBegun = new Promise(resolve => { beganSave = resolve })
      const originalSave = svc.store.saveSnapshot.bind(svc.store)
      let blocked = true
      svc.store.saveSnapshot = async snapshot => {
        if (blocked) { blocked = false; beganSave(); await saveGate }
        return originalSave(snapshot)
      }
      const libraryCall = svc.library()
      await saveBegun
      let updateSettled = false
      const update = svc.updateSettings({ dim: 0.55 })
      update.then(() => { updateSettled = true })
      await new Promise(resolve => setTimeout(resolve, 30))
      assert.equal(updateSettled, false, 'user update must wait behind reconcile')
      releaseSave()
      await Promise.all([libraryCall, update])
      assert.equal(svc.store.settings.currentId, '102')
      assert.equal(svc.store.settings.dim, 0.55)
      const reloaded = JSON.parse(await fs.readFile(lib.stateFile, 'utf8'))
      assert.equal(reloaded.settings.currentId, '102')
      assert.equal(reloaded.settings.dim, 0.55)
    } finally { svc.stop(); await fs.rm(lib.root, { recursive: true, force: true }) }
  })

  it('refuses to overwrite a corrupt state file when quarantine rename fails', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wallpaper-quarantine-'))
    const file = path.join(root, 'state.json')
    try {
      await fs.writeFile(file, '{ definitely broken json')
      const real = await fs.open(file, 'r')
      try {
        // Use the real fs for everything except the quarantine rename.
        const actual = await import('node:fs/promises')
        const failRename = async () => { const error = new Error('locked'); error.code = 'EPERM'; throw error }
        const wrapped = new Proxy(actual, { get(target, prop) { return prop === 'rename' ? failRename : target[prop] } })
        const store = new StateStore(file, wrapped)
        await store.load()
        assert.equal(store.loadError, 'quarantine-failed')
        await assert.rejects(() => store.saveSnapshot({}), error => error.code === 'state-load-error')
        assert.equal(await fs.readFile(file, 'utf8'), '{ definitely broken json')
      } finally { await real.close() }
    } finally { await fs.rm(root, { recursive: true, force: true }) }
  })

  it('accepts a fully populated worst-case normalized state within the raised file budget', async () => {
    assert.ok(MAX_STATE_BYTES >= 2 * 1024 * 1024)
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wallpaper-budget-'))
    try {
      const store = new StateStore(path.join(root, 'state.json'))
      const settings = {}
      const ids = Array.from({ length: 2000 }, (_, i) => `x${String(i).padStart(64 - 4, '0')}`.slice(0, 64))
      settings.rotation = { enabled: false, ids }
      settings.hiddenIds = Array.from({ length: 2000 }, (_, i) => `y${String(i).padStart(64 - 4, '0')}`.slice(0, 64))
      const rev = 'r'.repeat(160)
      const trust = {}
      for (const id of ids) trust[id] = { scripts: { rev, grantedAt: 1 }, network: { rev, grantedAt: 1 } }
      const { normalizeSettings, normalizeTrust } = await import('../lib/state.js')
      await store.saveSnapshot({ settings: normalizeSettings(settings), rotation: { cursor: 0, lastPickedAt: null, nextAt: null }, trust: normalizeTrust(trust) })
      assert.ok((await fs.stat(store.filePath)).size <= MAX_STATE_BYTES)
    } finally { await fs.rm(root, { recursive: true, force: true }) }
  })
})
