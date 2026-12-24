import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import path from 'node:path'
import { after, beforeEach, describe, it } from 'node:test'
import { WallpaperService } from '../index.js'
import { HttpError } from '../lib/routes.js'
import { StateStore } from '../lib/state.js'
import { makeCtx, makeLibrary } from './helpers.js'

const libraries = []

after(async () => {
  for (const library of libraries) await fs.rm(library.root, { recursive: true, force: true })
})

let library
beforeEach(async () => {
  library = await makeLibrary()
  libraries.push(library)
})

function makeService(overrides = {}) {
  const { ctx, timers } = makeCtx()
  const service = new WallpaperService({
    ctx,
    store: new StateStore(library.stateFile),
    regQuery: async key => (key.includes('Valve') ? library.steam : null),
    driveLetters: '',
    ...overrides,
  })
  return { service, ctx, timers }
}

describe('WallpaperService', () => {
  it('does not scan anything on a fresh install', async () => {
    const { service, timers } = makeService()
    await service.start()
    const status = service.status()
    assert.equal(status.supported, true)
    assert.equal(status.settings.enabled, false)
    assert.equal(status.current, null)
    assert.equal(status.rotation.active, false)
    assert.equal(status.library.count, 0)
    assert.equal(status.library.scannedAt, 0)
    assert.equal(timers.length, 0)
    service.stop()
  })

  it('lists the subscribed wallpapers when the picker asks', async () => {
    const { service } = makeService()
    const payload = await service.library()
    assert.deepEqual(payload.items.map(item => item.id), library.ids)
    assert.equal(payload.subscription, 'vdf')
    assert.equal(payload.sources.length, 1)
    assert.equal(payload.sources[0].found, 3)
    assert.equal('preview' in payload.items[0], false)
    assert.equal(typeof payload.items[0].previewRev, 'string')
  })

  it('selects a wallpaper, turns the background on, and serves it by revision', async () => {
    const { service } = makeService()
    const status = await service.select('102')
    assert.equal(status.settings.enabled, true)
    assert.equal(status.settings.currentId, '102')
    assert.equal(status.current.id, '102')
    assert.equal(status.current.title, 'Wallpaper 102')
    assert.equal(status.current.missing, undefined)
    assert.equal(status.current.media.kind, 'scene')
    assert.equal(status.current.media.file, 'scene.json')
    assert.equal(status.current.media.bytes, Buffer.byteLength('scene-pkg-102'))

    const image = service.currentImage(status.current.rev)
    assert.equal(image.path, `${library.workshop}\\102\\preview.jpg`)
    assert.equal(service.currentImage('nope'), null)
    assert.equal(service.currentImage(null), null)
    assert.equal(service.previewImage('102', status.current.rev).path, image.path)
    assert.equal(service.previewImage('102', 'nope'), null)
    assert.equal(service.previewImage('999', status.current.rev), null)
  })

  it('refuses unknown wallpapers', async () => {
    const { service } = makeService()
    await assert.rejects(() => service.select('999'), error => error instanceof HttpError && error.status === 404)
    await assert.rejects(() => service.select(''), error => error instanceof HttpError && error.status === 400)
    await service.library()
    await assert.rejects(() => service.updateSettings({ currentId: '999' }), error => error instanceof HttpError && error.status === 400)
  })

  it('marks a wallpaper that is no longer in the library as missing', async () => {
    const { service } = makeService()
    await service.select('101')
    await fs.rm(`${library.workshop}\\101`, { recursive: true, force: true })
    const payload = await service.rescan()
    assert.deepEqual(payload.items.map(item => item.id), ['102', '103'])
    assert.deepEqual(service.status().current, { id: '101', missing: true })
    assert.equal(service.currentImage('anything'), null)
  })

  it('turning rotation on enables the background and schedules a tick', async () => {
    const { service, timers } = makeService()
    const status = await service.updateSettings({ rotation: { enabled: true, ids: ['101', '103', '101', 'gone'] } })
    assert.equal(status.settings.enabled, true)
    assert.deepEqual(status.settings.rotation.ids, ['101', '103'])
    assert.equal(status.rotation.active, true)
    assert.equal(status.rotation.reason, null)
    assert.equal(status.rotation.count, 2)
    assert.ok(['101', '103'].includes(status.settings.currentId))
    assert.equal(typeof status.rotation.nextAt, 'number')
    assert.equal(timers.length, 1)
    assert.equal(timers[0].delay, 1_800_000)
    service.stop()
    assert.equal(timers[0].cancelled, true)
  })

  it('rotates through the list in sequential order', async () => {
    const { service } = makeService()
    await service.updateSettings({ rotation: { enabled: true, order: 'sequential', ids: ['101', '102', '103'] } })
    await service.select('101')
    assert.equal((await service.rotateNow()).id, '102')
    assert.equal((await service.rotateNow()).id, '103')
    assert.equal((await service.rotateNow()).id, '101')
    const status = service.status()
    assert.equal(status.settings.currentId, '101')
    assert.equal(typeof status.rotation.lastPickedAt, 'number')
  })

  it('never repeats the current wallpaper in random order', async () => {
    const { service } = makeService()
    await service.updateSettings({ rotation: { enabled: true, order: 'random', ids: ['101', '102'] } })
    await service.select('101')
    let previous = '101'
    for (let i = 0; i < 30; i++) {
      const result = await service.rotateNow()
      assert.equal(result.ok, true)
      assert.notEqual(result.id, previous)
      assert.ok(['101', '102'].includes(result.id))
      previous = result.id
    }
  })

  it('reports an empty rotation list instead of switching', async () => {
    const { service } = makeService()
    const result = await service.rotateNow()
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'empty-list')
    assert.equal(result.status.settings.currentId, null)
  })

  it('a scheduled tick switches the wallpaper and schedules the next one', async () => {
    const { service, timers } = makeService()
    await service.updateSettings({ rotation: { enabled: true, order: 'sequential', intervalSeconds: 60, ids: ['101', '102'] } })
    await service.select('101')
    const before = timers.length
    await timers[timers.length - 1].callback()
    const started = Date.now()
    while ((service.status().settings.currentId !== '102' || timers.length < before + 1) && Date.now() - started < 2000) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(service.status().settings.currentId, '102')
    assert.equal(timers.length, before + 1)
    assert.equal(timers[timers.length - 1].delay, 60_000)
    service.stop()
  })

  it('rotates once on startup only when asked to', async () => {
    const quiet = makeService()
    await quiet.service.start()
    assert.equal(quiet.service.status().settings.currentId, null)
    assert.equal(quiet.service.scannedAt, 0)
    quiet.service.stop()

    const store = new StateStore(library.stateFile)
    await store.load()
    store.settings = { ...store.settings, enabled: true, rotateOnStartup: true, rotation: { ...store.settings.rotation, ids: ['101', '102', '103'] } }
    await store.save()

    const rotating = makeService()
    await rotating.service.start()
    const status = rotating.service.status()
    assert.ok(library.ids.includes(status.settings.currentId))
    assert.equal(status.settings.enabled, true)
    assert.equal(status.rotation.active, false)
    assert.equal(rotating.timers.length, 0)
    rotating.service.stop()
  })

  it('keeps settings across restarts and rescans after a path change', async () => {
    const first = makeService()
    await first.service.select('103')
    first.service.stop()

    const second = makeService()
    await second.service.start()
    assert.equal(second.service.status().settings.currentId, '103')
    await second.service.library()
    assert.ok(second.service.scannedAt > 0)
    const status = await second.service.updateSettings({ steamPath: library.steam })
    assert.ok(status.library.scannedAt > 0)
    assert.equal(status.library.count, 3)
    const payload = await second.service.library()
    assert.equal(payload.items.length, 3)
    second.service.stop()
  })

  it('restores the selected background on startup without waiting for the picker', async () => {
    const first = makeService()
    await first.service.select('102')
    first.service.stop()

    const second = makeService()
    await second.service.start()
    const status = second.service.status()
    assert.equal(status.settings.enabled, true)
    assert.ok(status.library.scannedAt > 0)
    assert.equal(status.current.id, '102')
    assert.equal(status.current.missing, undefined)
    assert.match(status.current.rev, /^[0-9a-f]{16}$/)
    assert.equal(second.service.currentImage(status.current.rev).path, `${library.workshop}\\102\\preview.jpg`)
    assert.equal(second.timers.length, 0)
    second.service.stop()
  })

  it('a background re-enabled after restart still resolves its wallpaper', async () => {
    const first = makeService()
    await first.service.select('102')
    first.service.stop()

    const second = makeService()
    await second.service.start()
    await second.service.updateSettings({ enabled: false })
    const off = second.service.status()
    assert.equal(off.settings.enabled, false)
    assert.equal(off.current.missing, undefined)
    const on = await second.service.updateSettings({ enabled: true })
    assert.equal(on.current.id, '102')
    assert.equal(on.current.missing, undefined)
    assert.ok(second.service.currentImage(on.current.rev))
    second.service.stop()
  })

  it('validates, persists and resets per-wallpaper look overrides', async () => {
    const { service } = makeService()
    await service.select('102')
    const beforeRevision = service.status().revision
    const status = await service.updateWallpaperOptions('102', {
      color: '#AABBCC', blur: 10, fit: 'position', zoom: 1.5, positionX: 70, positionY: 40, paused: true, allowScripts: true, veilMode: 'custom', autoVeil: true, dim: 0.3, unknown: true,
    })
    assert.ok(status.revision > beforeRevision)
    assert.deepEqual(status.settings.wallpapers['102'], {
      color: '#aabbcc', blur: 10, fit: 'position', zoom: 1.5, positionX: 70, positionY: 40, paused: true, veilMode: 'custom', autoVeil: true, dim: 0.3,
    })
    assert.equal(status.trust.entries['102'], undefined)

    const store = new StateStore(library.stateFile)
    await store.load()
    assert.deepEqual(store.settings.wallpapers['102'], status.settings.wallpapers['102'])

    const badColor = await service.updateWallpaperOptions('102', { color: 'not-a-color' })
    assert.equal(badColor.settings.wallpapers['102'].color, '#aabbcc')
    const reset = await service.updateWallpaperOptions('102', { color: null, blur: -5, fit: 'spiral', zoom: 99 })
    assert.deepEqual(reset.settings.wallpapers['102'], {
      color: null, blur: 0, fit: 'position', zoom: 4, positionX: 70, positionY: 40, paused: true, veilMode: 'custom', autoVeil: true, dim: 0.3,
    })
    assert.equal('paused' in reset.settings, false)

    const independent = await service.updateWallpaperOptions('101', { paused: true })
    assert.equal(independent.settings.wallpapers['101'].paused, true)
    assert.equal(independent.settings.wallpapers['102'].paused, true)
    const resumed = await service.updateWallpaperOptions('102', { paused: false })
    assert.equal(resumed.settings.wallpapers['102'].paused, false)
    assert.equal(resumed.settings.wallpapers['101'].paused, true)
    assert.equal('allowScripts' in resumed.settings.wallpapers['102'], false)

    await assert.rejects(() => service.updateWallpaperOptions('999', { blur: 1 }), error => error instanceof HttpError && error.status === 404)
    await assert.rejects(() => service.updateWallpaperOptions('102', 5), error => error instanceof HttpError && error.status === 400)
    await assert.rejects(() => service.updateWallpaperOptions(null, {}), error => error instanceof HttpError && error.status === 400)
  })

  it('removes a current wallpaper locally without touching the files or rotation survivors', async () => {
    const { service, timers } = makeService()
    await service.select('101')
    await service.updateWallpaperOptions('101', { blur: 9 })
    await service.updateSettings({ rotation: { enabled: true, ids: ['101', '102'] }, rotateOnStartup: true })
    const beforeFiles = await fs.readdir(`${library.workshop}\\101`)
    const previewRev = (await service.library()).items.find(item => item.id === '101').previewRev

    const status = await service.removeWallpaper('101')
    assert.equal(status.settings.currentId, null)
    assert.equal(status.settings.enabled, false)
    assert.deepEqual(status.settings.hiddenIds, ['101'])
    assert.deepEqual(status.settings.rotation.ids, ['102'])
    assert.equal(status.settings.rotation.enabled, false)
    assert.equal(status.settings.rotateOnStartup, false)
    assert.equal(status.rotation.active, false)
    assert.equal(status.rotation.nextAt, null)
    assert.equal(timers.every(timer => timer.cancelled), true)
    assert.equal(status.current, null)
    assert.equal(status.library.count, 2)
    assert.equal(status.library.hiddenCount, 1)
    assert.equal('101' in status.settings.wallpapers, false)

    const payload = await service.library()
    assert.deepEqual(payload.items.map(item => item.id), ['102', '103'])
    assert.equal(payload.hiddenCount, 1)
    assert.deepEqual(await fs.readdir(`${library.workshop}\\101`), beforeFiles)
    assert.equal(service.previewImage('101', previewRev), null)
    await assert.rejects(() => service.select('101'), error => error instanceof HttpError && error.status === 404)
    await assert.rejects(() => service.updateWallpaperOptions('101', { blur: 1 }), error => error instanceof HttpError && error.status === 404)

    const rescan = await service.rescan()
    assert.deepEqual(rescan.items.map(item => item.id), ['101', '102', '103'])
    assert.equal(rescan.hiddenCount, 0)
    assert.deepEqual(service.status().settings.hiddenIds, [])
    assert.equal(service.status().library.count, 3)
    await service.select('101')
    assert.equal(service.status().current.id, '101')
  })

  it('keeps the current wallpaper when another one is removed and clears an emptied rotation', async () => {
    const { service } = makeService()
    await service.select('102')
    await service.updateSettings({ rotateOnStartup: true, rotation: { enabled: true, ids: ['101'] } })
    const status = await service.removeWallpaper('101')
    assert.equal(status.settings.currentId, '102')
    assert.equal(status.settings.enabled, true)
    assert.equal(status.settings.rotation.enabled, false)
    assert.deepEqual(status.settings.rotation.ids, [])
    assert.equal(status.settings.rotateOnStartup, false)
    assert.equal(status.current.id, '102')

    const store = new StateStore(library.stateFile)
    await store.load()
    assert.deepEqual(store.settings.hiddenIds, ['101'])
    assert.equal(JSON.parse(await fs.readFile(library.stateFile, 'utf8')).version, 9)
    await assert.rejects(() => service.removeWallpaper('999'), error => error instanceof HttpError && error.status === 404)
    await assert.rejects(() => service.removeWallpaper(''), error => error instanceof HttpError && error.status === 400)
  })

  it('removes several wallpapers atomically, clears their overrides and keeps untouched files', async () => {
    const { service } = makeService()
    await service.select('101')
    await service.updateWallpaperOptions('101', { blur: 8 })
    await service.updateSettings({ rotation: { enabled: true, ids: ['101', '102', '103'] }, rotateOnStartup: true })
    const beforeFiles = await fs.readdir(`${library.workshop}\\103`)
    await assert.rejects(() => service.removeWallpapers(['102', '999']), error => error instanceof HttpError && error.status === 404)
    assert.equal(service.status().settings.hiddenIds.includes('102'), false)
    await assert.rejects(() => service.removeWallpapers([]), error => error instanceof HttpError && error.status === 400)
    await assert.rejects(() => service.removeWallpapers(['102', '']), error => error instanceof HttpError && error.status === 400)

    const status = await service.removeWallpapers(['101', '103'])
    assert.equal(status.settings.currentId, null)
    assert.equal(status.settings.enabled, false)
    assert.deepEqual(status.settings.rotation.ids, ['102'])
    assert.equal(status.settings.rotation.enabled, false)
    assert.equal(status.settings.rotateOnStartup, false)
    assert.equal(status.rotation.active, false)
    assert.deepEqual(status.settings.hiddenIds, ['101', '103'])
    assert.equal('101' in status.settings.wallpapers, false)
    assert.equal('103' in status.settings.wallpapers, false)
    assert.equal(status.library.count, 1)
    assert.equal(status.library.hiddenCount, 2)
    assert.deepEqual(await fs.readdir(`${library.workshop}\\103`), beforeFiles)

    const rescan = await service.rescan()
    assert.deepEqual(rescan.items.map(item => item.id), ['101', '102', '103'])
    assert.equal(rescan.hiddenCount, 0)
    assert.deepEqual(service.status().settings.hiddenIds, [])
  })

  it('serves only assets inside a scanned wallpaper folder and resolves the vendored renderer', async () => {
    const { service } = makeService()
    const pkg = await fs.realpath(path.join(library.workshop, '101', 'scene.pkg'))
    assert.equal(await service.resolveAsset('101', 'scene.pkg'), pkg)
    assert.equal(await service.resolveAsset('101', 'project.json'), await fs.realpath(path.join(library.workshop, '101', 'project.json')))
    assert.equal(await service.resolveAsset('101', '../102/preview.jpg'), null)
    assert.equal(await service.resolveAsset('101', 'missing.png'), null)
    assert.equal(await service.resolveAsset('999', 'scene.pkg'), null)
    assert.equal(await service.resolveAsset('101', 'C:\\Windows\\win.ini'), null)

    const vendor = service.vendorScript()
    assert.equal(vendor.endsWith(`${path.sep}vendor${path.sep}webwallgl.global.min.js`), true)
    assert.ok((await fs.stat(vendor)).size > 100_000)
  })
})
