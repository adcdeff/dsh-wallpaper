import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { WallpaperService } from '../index.js'
import { registerRoutes, MAX_JSON_BYTES, HttpError } from '../lib/routes.js'
import {
  MAX_STATE_BYTES, MAX_WALLPAPER_OVERRIDES, StateStore, normalizeSettings, normalizeState, normalizeTrust, normalizeWallpaperOptions,
} from '../lib/state.js'
import { makeCtx, makeLibrary, writeFile } from './helpers.js'

const roots = []
after(async () => {
  for (const root of roots) await fs.rm(root, { recursive: true, force: true })
})

async function tempRoot() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wallpaper-v080-'))
  roots.push(root)
  return root
}

function serviceFor(library, overrides = {}) {
  const { ctx, timers } = makeCtx()
  const store = new StateStore(library.stateFile)
  const service = new WallpaperService({
    ctx, store, regQuery: async key => (key.includes('Valve') ? library.steam : null), driveLetters: '', ...overrides,
  })
  return { service, timers, store }
}

describe('v0.8 state and persistence', () => {
  it('validates explicit grants, binds them to revisions, and drops hidden wallpapers', () => {
    assert.deepEqual(normalizeTrust({
      a: { scripts: { rev: 'm1', grantedAt: 5 }, network: { rev: 'm1', grantedAt: 6 } },
      b: { scripts: { rev: 'm2', grantedAt: 7 } },
      c: { scripts: { rev: '', grantedAt: 8 } },
      '../x': { scripts: { rev: 'm1' } },
      d: { network: { rev: 'm1' } },
    }), {
      a: { scripts: { rev: 'm1', grantedAt: 5 }, network: { rev: 'm1', grantedAt: 6 } },
      b: { scripts: { rev: 'm2', grantedAt: 7 }, network: null },
    })
    const state = normalizeState({
      version: 8,
      settings: { enabled: true, currentId: 'a', hiddenIds: ['b'] },
      trust: {
        a: { scripts: { rev: 'm1', grantedAt: 5 }, network: null },
        b: { scripts: { rev: 'm1', grantedAt: 5 }, network: null },
      },
    })
    assert.deepEqual(Object.keys(state.trust), ['a'])
    assert.throws(() => normalizeState({ version: 10, settings: {} }), error => error.code === 'unsupported-state-version')
  })

  it('never writes over a newer-version state file', async () => {
    const root = await tempRoot()
    const file = path.join(root, 'state.json')
    const original = JSON.stringify({ version: 99, future: true, settings: { enabled: true } })
    await fs.writeFile(file, original, 'utf8')
    const store = new StateStore(file)
    await store.load()
    assert.equal(store.loadError, 'newer-state-version')
    assert.equal(store.quarantined, null)
    await assert.rejects(() => store.save(), error => error.code === 'state-load-error')
    assert.equal(await fs.readFile(file, 'utf8'), original)
    assert.deepEqual(await fs.readdir(root), ['state.json'])
  })

  it('does not quarantine transient read errors or allow overwriting the unread file', async () => {
    const root = await tempRoot()
    const file = path.join(root, 'state.json')
    const original = '{"version":8,"settings":{"enabled":true}}'
    await fs.writeFile(file, original, 'utf8')
    const realFs = await import('node:fs/promises')
    const fakeFs = { ...realFs, open: async () => { const error = new Error('locked'); error.code = 'EBUSY'; throw error } }
    const store = new StateStore(file, fakeFs)
    await store.load()
    assert.equal(store.loadError, 'EBUSY')
    assert.equal(store.quarantined, null)
    await assert.rejects(() => store.save(), error => error.code === 'state-load-error')
    assert.equal(await fs.readFile(file, 'utf8'), original)
    assert.deepEqual(await fs.readdir(root), ['state.json'])
  })

  it('cleans up its temporary file and preserves the old file when a save fails', async () => {
    const root = await tempRoot()
    const file = path.join(root, 'state.json')
    const store = new StateStore(file)
    await store.load()
    await store.saveSnapshot({ settings: normalizeSettings({ dim: 0.2 }), rotation: store.rotation, trust: {} })
    const before = await fs.readFile(file, 'utf8')
    const realFs = await import('node:fs/promises')
    const fakeFs = { ...realFs, rename: async () => { const error = new Error('disk failure'); error.code = 'EIO'; throw error } }
    const failing = new StateStore(file, fakeFs)
    await failing.load()
    await assert.rejects(() => failing.saveSnapshot({ settings: normalizeSettings({ dim: 0.8 }), rotation: failing.rotation, trust: {} }), /disk failure/)
    assert.equal(await fs.readFile(file, 'utf8'), before)
    assert.deepEqual(await fs.readdir(root), ['state.json'])
  })

  it('fits the full documented capacity inside the state budget and round-trips it', async () => {
    const root = await tempRoot()
    const file = path.join(root, 'state.json')
    const ids = Array.from({ length: 6500 }, (_, i) => String(1000000000 + i))
    const rotationIds = ids.slice(0, 2000)
    const hiddenIds = ids.slice(2000, 4000)
    const wallpapers = {}
    for (let i = 0; i < MAX_WALLPAPER_OVERRIDES; i++) wallpapers[ids[4000 + i]] = { color: '#aabbcc', blur: 4, fit: 'position', zoom: 1.2, positionX: 30, positionY: 70, paused: true, veilMode: 'custom', autoVeil: true, dim: 0.4 }
    const trust = {}
    for (const id of ids.slice(4500, 6500)) trust[id] = { scripts: { rev: 'rev-1234567890abcdef', grantedAt: 1700000000000 }, network: { rev: 'rev-1234567890abcdef', grantedAt: 1700000000001 } }
    const settings = normalizeSettings({ enabled: true, rotation: { enabled: false, ids: rotationIds }, hiddenIds, wallpapers })
    const store = new StateStore(file)
    await store.load()
    await store.saveSnapshot({ settings, rotation: store.rotation, trust })
    const size = (await fs.stat(file)).size
    assert.ok(size < MAX_STATE_BYTES, `snapshot ${size} must fit ${MAX_STATE_BYTES}`)
    const loaded = new StateStore(file)
    await loaded.load()
    assert.equal(loaded.settings.rotation.ids.length, 2000)
    assert.equal(loaded.settings.hiddenIds.length, 2000)
    assert.equal(Object.keys(loaded.settings.wallpapers).length, MAX_WALLPAPER_OVERRIDES)
    assert.equal(Object.keys(loaded.trust).length, 2000)
  })
})

describe('v0.8 service invariants', () => {
  it('allows repairing settings when the selected wallpaper is missing', async () => {
    const library = await makeLibrary()
    const { service } = serviceFor(library)
    await service.select('101')
    await fs.rm(path.join(library.workshop, '101'), { recursive: true, force: true })
    await service.rescan()
    assert.deepEqual(service.status().current, { id: '101', missing: true })
    const off = await service.updateSettings({ enabled: false })
    assert.equal(off.settings.enabled, false)
    const dim = await service.updateSettings({ dim: 0.25 })
    assert.equal(dim.settings.dim, 0.25)
    const ambient = await service.updateSettings({ autoVeil: true, transparency: { base: 0.5 } })
    assert.equal(ambient.settings.autoVeil, true)
    await assert.rejects(() => service.updateSettings({ currentId: '999' }), error => error instanceof HttpError && error.status === 400)
    const cleared = await service.updateSettings({ currentId: null })
    assert.equal(cleared.settings.currentId, null)
    assert.equal(cleared.current, null)
    service.stop()
  })

  it('closes rotation and startup rotation with the background and cancels timers', async () => {
    const library = await makeLibrary()
    const { service, timers } = serviceFor(library)
    await service.select('101')
    const on = await service.updateSettings({ rotation: { enabled: true, ids: ['101', '102', '103'] }, rotateOnStartup: true })
    assert.equal(on.rotation.active, true)
    assert.equal(timers.length, 1)
    const off = await service.updateSettings({ enabled: false })
    assert.equal(off.settings.enabled, false)
    assert.equal(off.settings.rotation.enabled, false)
    assert.equal(off.settings.rotateOnStartup, false)
    assert.equal(off.rotation.active, false)
    assert.equal(off.rotation.nextAt, null)
    assert.equal(timers.every(timer => timer.cancelled), true)
    const again = await service.updateSettings({ rotation: { enabled: true } })
    assert.equal(again.settings.enabled, true)
    assert.equal(again.rotation.active, true)
    assert.deepEqual(again.settings.rotation.ids, ['101', '102', '103'])
    assert.equal(timers.some(timer => !timer.cancelled), true)
    service.stop()
  })

  it('removing the current wallpaper stops rotation but keeps surviving list entries', async () => {
    const library = await makeLibrary()
    const { service, timers } = serviceFor(library)
    await service.select('101')
    await service.updateSettings({ rotation: { enabled: true, ids: ['101', '102'] }, rotateOnStartup: true })
    const status = await service.removeWallpaper('101')
    assert.equal(status.current, null)
    assert.equal(status.settings.currentId, null)
    assert.equal(status.settings.enabled, false)
    assert.equal(status.settings.rotation.enabled, false)
    assert.equal(status.settings.rotateOnStartup, false)
    assert.equal(status.rotation.active, false)
    assert.deepEqual(status.settings.rotation.ids, ['102'])
    assert.equal(timers.every(timer => timer.cancelled), true)
    service.stop()
  })

  it('does not accept hiddenIds through generic settings and filters hidden rotation ids', async () => {
    const library = await makeLibrary()
    const { service } = serviceFor(library)
    await service.select('101')
    await service.updateSettings({ rotation: { enabled: true, ids: ['101', '102'] } })
    await service.removeWallpaper('102')
    const status = await service.updateSettings({ hiddenIds: [], rotation: { ids: ['102', '103'] } })
    assert.deepEqual(status.settings.hiddenIds, ['102'])
    assert.deepEqual(status.settings.rotation.ids.filter(id => id !== '102'), status.settings.rotation.ids)
    await assert.rejects(() => service.select('102'), error => error instanceof HttpError && error.status === 404)
    await assert.rejects(() => service.updateTrust('102', 'scripts', true), error => error instanceof HttpError && error.status === 404)
    const rescan = await service.rescan()
    assert.equal(rescan.hiddenCount, 0)
    assert.equal(rescan.items.some(item => item.id === '101'), true)
    service.stop()
  })

  it('rolls back the in-memory state when persistence fails', async () => {
    const library = await makeLibrary()
    const { service, store } = serviceFor(library)
    await service.select('101')
    const realSave = store.saveSnapshot.bind(store)
    store.saveSnapshot = async () => { const error = new Error('EIO'); error.code = 'EIO'; throw error }
    await assert.rejects(() => service.updateSettings({ dim: 0.75 }), /EIO/)
    assert.equal(service.status().settings.dim, 0)
    assert.equal(service.status().settings.enabled, true)
    store.saveSnapshot = realSave
    const reloaded = new StateStore(library.stateFile)
    await reloaded.load()
    assert.equal(reloaded.settings.dim, 0)
    service.stop()
  })

  it('discards an obsolete in-flight scan after a path change and uses the new path immediately', async () => {
    const oldLibrary = await makeLibrary()
    const newLibrary = await makeLibrary()
    roots.push(oldLibrary.root, newLibrary.root)
    await fs.rm(path.join(oldLibrary.workshop, '103'), { recursive: true, force: true })
    let releaseOld
    let calls = 0
    const discover = async () => {
      calls += 1
      if (calls === 1) {
        await new Promise(resolve => { releaseOld = resolve })
        return { supported: true, sources: [{ kind: 'workshop', path: oldLibrary.workshop }], subscription: null, notes: [] }
      }
      return { supported: true, sources: [{ kind: 'workshop', path: newLibrary.workshop }], subscription: null, notes: [] }
    }
    const { service } = serviceFor(oldLibrary, { discover })
    const first = service.library()
    while (calls < 1) await new Promise(resolve => setTimeout(resolve, 2))
    const updated = await service.updateSettings({ steamPath: newLibrary.steam })
    assert.equal(calls, 2)
    assert.equal(updated.library.count, 3)
    assert.equal(updated.library.sources.length, 1)
    assert.equal(service.items.size, 3)
    const scannedAt = service.scannedAt
    releaseOld()
    await first
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(service.items.size, 3)
    assert.equal(service.scannedAt, scannedAt)
    assert.equal(service.items.has('103'), true)
    service.stop()
  })

  it('binds explicit trust to content, requires scripts before network, and revokes on removal', async () => {
    const library = await makeLibrary()
    roots.push(library.root)
    const webFile = path.join(library.workshop, '103', 'index.html')
    await writeFile(path.join(library.workshop, '103', 'project.json'), JSON.stringify({
      type: 'web', file: 'index.html', preview: 'preview.jpg', title: 'Wallpaper 103', contentrating: 'Everyone',
    }))
    await writeFile(webFile, '<html><head></head><body>First version</body></html>')
    const { service } = serviceFor(library)
    await service.library()
    const firstRev = service.items.get('103').contentVersion
    assert.equal(service.webEntryCsp('103', 'index.html'), false)
    await assert.rejects(() => service.updateTrust('103', 'network', true, firstRev), error => error.code === 'scripts-required')
    let status = await service.updateTrust('103', 'scripts', true, firstRev)
    assert.equal(status.trust.entries['103'].scripts, 'active')
    assert.equal(service.webEntryCsp('103', 'index.html'), true)
    status = await service.updateTrust('103', 'network', true, firstRev)
    assert.equal(status.trust.entries['103'].network, 'active')
    assert.equal(service.webEntryCsp('103', 'index.html'), false)
    status = await service.updateTrust('103', 'network', false)
    assert.equal(status.trust.entries['103'].network, 'none')
    assert.equal(service.webEntryCsp('103', 'index.html'), true)
    // A changed entry revision makes the old authorization stale until re-confirmed.
    await writeFile(webFile, '<html><head></head><body>Second version with different length</body></html>')
    await service.rescan()
    assert.equal(service.status().trust.entries['103'].scripts, 'stale')
    assert.equal(service.webEntryCsp('103', 'index.html'), false)
    const secondRev = service.items.get('103').contentVersion
    assert.notEqual(secondRev, firstRev)
    status = await service.updateTrust('103', 'scripts', true, secondRev)
    assert.equal(status.trust.entries['103'].scripts, 'active')
    await assert.rejects(() => service.updateTrust('101', 'network', true), error => error.code === 'bad-request')
    status = await service.removeWallpaper('103')
    assert.equal(status.trust.entries['103'], undefined)
    await service.rescan()
    assert.equal(service.trustStateFor(service.items.get('103')).scripts, 'none')
    service.stop()
  })
})

describe('v0.8 HTTP enforcement', () => {
  it('returns a real 413 response instead of resetting the socket for oversized JSON', async () => {
    const server = http.createServer()
    const registered = []
    let received = null
    const ctx = {
      webServer: { register(route) { registered.push(route); return () => {} } },
      effect(fn) { return fn() },
    }
    registerRoutes(ctx, {
      status: () => ({ ok: true }),
      updateSettings: async patch => { received = patch; return { ok: true } },
      recordError: () => {},
    })
    server.on('request', async (req, res) => {
      const route = registered.find(entry => entry.path === '/dsh-wallpaper/settings')
      await route.handler(req, res, { principal: { kind: 'owner' } })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = server.address().port
    try {
      const post = body => new Promise((resolve, reject) => {
        const req = http.request({ hostname: '127.0.0.1', port, path: '/dsh-wallpaper/settings', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
          const chunks = []
          res.on('data', chunk => chunks.push(chunk))
          res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }))
        })
        req.on('error', reject)
        req.end(body)
      })
      const small = await post(JSON.stringify({ dim: 0.1 }))
      assert.equal(small.status, 200)
      assert.equal(received.dim, 0.1)
      const huge = await post(JSON.stringify({ data: 'x'.repeat(MAX_JSON_BYTES + 1024) }))
      assert.equal(huge.status, 413)
      assert.equal(JSON.parse(huge.body).error.code, 'payload-too-large')
      const after = await post(JSON.stringify({ dim: 0.2 }))
      assert.equal(after.status, 200)
      assert.equal(received.dim, 0.2)
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  })
})
