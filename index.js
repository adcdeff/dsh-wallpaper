/**
 * dsh-wallpaper — Host half.
 *
 * The Host owns the wallpaper library: it finds where this user's subscribed
 * Wallpaper Engine wallpapers are stored, reads their `project.json` and
 * preview images, keeps the user's settings, and decides which wallpaper is the
 * current background (manual choice, rotation, rotate-once-on-startup).
 *
 * It is a connector, not a wallpaper manager:
 *  - it never downloads wallpapers itself and accepts no remote assets;
 *  - it never writes into Steam or Wallpaper Engine directories;
 *  - it never launches or commands Wallpaper Engine;
 *  - it knows nothing about the wallpaper the desktop is currently showing.
 *
 * The Client half reads the state through same-origin routes and loads the
 * images by id and revision. Runtime scripts are governed by explicit grants
 * stored separately from appearance options; nothing in this file silently
 * converts an old allowScripts option into a grant.
 */
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as nodeFs from 'node:fs/promises'
import path from 'node:path'
import {
  computeFolderVersion, discoverSources, isCodeBearingWebPath, resolveProjectAsset, revisionOf, scanLibrary, toPublicItem,
} from './lib/library.js'
import { clampIntervalSeconds, pickNext, validRotationIds } from './lib/rotation.js'
import { HttpError, registerRoutes } from './lib/routes.js'
import {
  DEFAULT_WALLPAPER_OPTIONS, MAX_ROTATION_IDS, MAX_TRUST_ENTRIES, MAX_WALLPAPER_OVERRIDES, StateStore, normalizeSettings, normalizeWallpaperOptions, resolveStatePath,
} from './lib/state.js'

/** Cordis plugin name. */
export const name = 'dsh-wallpaper'
/** The browser carrier and the authenticated Peer the routes are admitted for. */
export const inject = ['webServer', 'connection']

const SCAN_TTL_MS = 60_000
const REGISTRY_TIMEOUT_MS = 5000
const REGISTRY_MAX_BUFFER = 256 * 1024
const TRANSIENT_LOAD_ERRORS = new Set(['EBUSY', 'EACCES', 'EPERM', 'EMFILE', 'ENFILE', 'read-failed'])
const SAFE_LOAD_ERRORS = new Set([...TRANSIENT_LOAD_ERRORS, 'newer-state-version', 'invalid-state', 'quarantine-failed', 'state-load-error'])

function safeLoadCode(value) {
  const code = String(value ?? '')
  return SAFE_LOAD_ERRORS.has(code) ? code : 'read-failed'
}

/**
 * Read one string value from the current user's registry with `reg.exe`.
 */
export function registryExecutable() {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  return path.win32.join(root, 'System32', 'reg.exe')
}
export function queryRegistry(key, value) {
  return new Promise(resolve => {
    let settled = false
    const finish = result => {
      if (settled) return
      settled = true
      resolve(result)
    }
    try {
      execFile(
        registryExecutable(),
        ['query', key, '/v', value],
        { windowsHide: true, timeout: REGISTRY_TIMEOUT_MS, maxBuffer: REGISTRY_MAX_BUFFER },
        (error, stdout) => {
          if (error || typeof stdout !== 'string') { finish(null); return }
          const line = stdout.split(/\r?\n/).find(candidate => candidate.toLowerCase().includes(value.toLowerCase()))
          const match = line ? /REG_(?:SZ|EXPAND_SZ)\s+(.+)$/i.exec(line.trim()) : null
          finish(match ? match[1].trim() : null)
        },
      )
    } catch { finish(null) }
  })
}

function hasOwn(object, key) {
  return object !== null && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key)
}

function cloneTrust(trust) {
  const copy = {}
  for (const [id, entry] of Object.entries(trust ?? {})) {
    copy[id] = {
      scripts: entry.scripts ? { ...entry.scripts } : null,
      network: entry.network ? { ...entry.network } : null,
    }
  }
  return copy
}

const WEB_ISSUE_MESSAGES = Object.freeze({
  'web-files-limit': 'This Web wallpaper has too many files to validate safely; scripts are unavailable and a preview remains usable',
  'web-executable-too-large': 'This Web wallpaper has too much code to validate safely; scripts are unavailable and a preview remains usable',
  'web-layout-unsupported': 'This Web wallpaper uses linked or unsupported entries; scripts are unavailable and a preview remains usable',
  'web-entries-limit': 'This Web wallpaper has too many folders or entries to validate safely; scripts are unavailable and a preview remains usable',
  'web-depth-limit': 'This Web wallpaper is nested too deeply to validate safely; scripts are unavailable and a preview remains usable',
  'web-unreadable': 'This Web wallpaper could not be validated safely; scripts are unavailable and a preview remains usable',
})

function webIssueError(issue) {
  const code = hasOwn(WEB_ISSUE_MESSAGES, issue) ? issue : 'web-unreadable'
  return new HttpError(409, code, WEB_ISSUE_MESSAGES[code])
}

/** The Host-side state machine behind the routes. */
export class WallpaperService {
  constructor({ ctx, store, regQuery = queryRegistry, driveLetters, discover = discoverSources, scan = scanLibrary, fs = nodeFs }) {
    this.ctx = ctx
    this.store = store
    this.regQuery = regQuery
    this.driveLetters = driveLetters
    this.discover = discover
    this.scan = scan
    this.fs = fs
    this.verifications = new Map()
    this.revision = 0
    this.scannedAt = 0
    this.items = new Map()
    this.discovery = null
    this.sourceReports = []
    this.scanPromise = null
    this.scanGeneration = 0
    this.rotationTimer = null
    this.stopped = false
    this.lastError = null
    this.deferReconcilePick = false
    this.loadPromise = null
    this.storageRetry = null
    this.queueDepth = 0
    /** Serialize every state mutation so an older save can never overwrite a newer one. */
    this.mutationQueue = Promise.resolve()
  }

  enqueue(task) {
    const wrapped = async () => {
      this.queueDepth += 1
      try { return await task() } finally { this.queueDepth -= 1 }
    }
    const run = this.mutationQueue.then(wrapped, wrapped)
    this.mutationQueue = run.then(() => {}, () => {})
    return run
  }

  /** Load persisted state once; every route/mutation awaits this before touching it. */
  async ensureReady() {
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        await this.store.load()
        if (this.store.loadError) {
          this.lastError = `state unavailable (${this.store.loadError}); existing file left untouched`
        } else if (this.store.quarantined) {
          this.lastError = 'the unreadable state file was quarantined; defaults are active'
        }
      })()
    }
    await this.loadPromise
    if (this.store.loadError) throw new HttpError(503, 'state-unavailable', 'Wallpaper state is unavailable; existing state was left untouched')
  }

  /** Sanitized readiness information that does not require readable state. */
  async health() {
    try { await this.ensureReady() } catch { /* reported below without paths */ }
    return {
      ready: !this.store.loadError,
      supported: process.platform === 'win32',
      storage: {
        loadError: this.store.loadError ? safeLoadCode(this.store.loadError) : null,
        quarantined: this.store.quarantined ? path.basename(this.store.quarantined) : null,
        retryable: Boolean(this.store.loadError && TRANSIENT_LOAD_ERRORS.has(this.store.loadError)),
      },
      scannedAt: this.scannedAt,
    }
  }

  /**
   * User-triggered retry for transient read failures only. Unsupported or
   * corrupt files are never retried into an overwrite; loading is read-only.
   */
  async retryStorage() {
    if (this.storageRetry) return this.storageRetry
    this.storageRetry = (async () => {
      try { await this.ensureReady() } catch { /* inspect below */ }
      const code = this.store.loadError
      if (!code) return this.health()
      if (!TRANSIENT_LOAD_ERRORS.has(code)) return this.health()
      await this.store.load()
      if (!this.store.loadError) {
        this.loadPromise = Promise.resolve()
        this.lastError = null
        if (!this.stopped) {
          void this.start().catch(error => this.recordError(error))
        }
      } else {
        this.lastError = `state unavailable (${this.store.loadError}); existing file left untouched`
      }
      return this.health()
    })().finally(() => { this.storageRetry = null })
    return this.storageRetry
  }

  /** Load settings and apply the options that act on startup. */
  async start() {
    try { await this.ensureReady() } catch { return }
    if (this.stopped) return
    const settings = this.store.settings
    const needsLibrary = settings.rotateOnStartup || settings.rotation.enabled
      || (settings.enabled && settings.currentId !== null)
    if (!needsLibrary) return
    this.deferReconcilePick = Boolean(settings.rotateOnStartup)
    await this.ensureScan(true)
    if (this.stopped) return
    if (settings.rotateOnStartup) {
      try { await this.rotateNow() } catch (error) { this.recordError(error) } finally { this.deferReconcilePick = false }
    }
    this.scheduleRotation()
  }

  stop() {
    this.stopped = true
    this.cancelRotation()
  }

  recordError(error) {
    this.lastError = String(error?.message ?? error).slice(0, 300)
    console.error('[dsh-wallpaper]', error)
  }

  bump() { this.revision += 1 }

  /** Test whether a current id can actually be shown from the scanned library. */
  usableCurrent(settings) {
    const id = settings.currentId
    return typeof id === 'string' && this.items.has(id) && !settings.hiddenIds.includes(id)
  }

  /** Valid rotation ids exclude both missing items and locally hidden wallpapers. */
  validRotationIdsFor(settings) {
    return validRotationIds(settings.rotation.ids, this.items, settings.hiddenIds)
  }

  /**
   * Persist a complete candidate snapshot first, then commit it to memory.
   * On any error the stored object remains exactly the previous state.
   */
  async commit(next, { bump = true } = {}) {
    await this.store.saveSnapshot({
      settings: next.settings,
      rotation: next.rotation ?? this.store.rotation,
      trust: next.trust ?? this.store.trust,
    })
    this.store.settings = next.settings
    if (next.rotation) this.store.rotation = next.rotation
    if (next.trust) this.store.trust = next.trust
    if (bump) this.bump()
  }

  /**
   * Scan the library when it has never been scanned, is stale, or a fresh scan
   * is forced. Concurrent callers share one scan for the same generation; a
   * path change advances the generation and discards any older in-flight scan.
   */
  async ensureScan(force = false) {
    if (!force && this.scannedAt > 0 && Date.now() - this.scannedAt < SCAN_TTL_MS) return
    if (this.scanPromise) return this.scanPromise
    const generation = this.scanGeneration
    const promise = (async () => {
      try {
        const discovery = await this.discover({
          settings: this.store.settings,
          regQuery: this.regQuery,
          driveLetters: this.driveLetters,
        })
        const { items, sourceReports } = await this.scan({ discovery })
        if (generation !== this.scanGeneration || this.stopped) return
        this.discovery = discovery
        this.items = new Map(items.map(item => [item.id, item]))
        this.sourceReports = sourceReports
        this.scannedAt = Date.now()
        this.lastError = null
        this.bump()
        // Reconcile persists state, so it must run inside the same mutation
        // queue as user writes. When the scan was requested from inside a
        // queued mutation we already own the queue and run it directly.
        if (this.queueDepth > 0) {
          if (generation === this.scanGeneration) await this.reconcileAfterScan(generation)
        } else {
          await this.enqueue(() => this.reconcileAfterScan(generation))
        }
      } catch (error) {
        if (generation === this.scanGeneration) this.recordError(error)
      } finally {
        if (this.scanPromise === promise) this.scanPromise = null
      }
    })()
    this.scanPromise = promise
    return promise
  }

  /**
   * After a scan: rotation never stays enabled over an empty effective list,
   * and an enabled rotation fills a missing current wallpaper immediately.
   * Path changes after the scan started make the result irrelevant.
   */
  async reconcileAfterScan(generation) {
    if (generation !== this.scanGeneration || this.stopped) { this.scheduleRotation(); return }
    const before = this.store.settings
    const valid = this.validRotationIdsFor(before)
    let next = before
    let rotation = this.store.rotation
    if ((before.rotation.enabled || before.rotateOnStartup) && valid.length === 0) {
      next = normalizeSettings({ rotation: { enabled: false }, rotateOnStartup: false }, before)
    } else if (!this.deferReconcilePick && before.enabled && before.rotation.enabled && !this.usableCurrent(before) && valid.length > 0) {
      const pick = pickNext({ ids: valid, order: before.rotation.order, cursor: this.store.rotation.cursor, currentId: before.currentId })
      next = normalizeSettings({ currentId: pick.id }, next)
      rotation = { ...rotation, cursor: pick.cursor, lastPickedAt: Date.now() }
    }
    if (next !== before) {
      try {
        const trust = cloneTrust(this.store.trust)
        await this.commit({ settings: next, rotation, trust })
      } catch (error) {
        this.recordError(error)
      }
    }
    this.scheduleRotation()
  }

  /** Mark older scans stale and allow a new generation to start. */
  invalidateScans() {
    this.scanGeneration += 1
    this.scanPromise = null
    this.scannedAt = 0
    this.verifications.clear()
  }

  /** Describe the current background wallpaper, or why there is none. */
  currentDescriptor() {
    const id = this.store.settings.currentId
    if (id === null) return null
    if (this.store.settings.hiddenIds.includes(id)) return null
    const item = this.items.get(id)
    if (!item) return { id, missing: true }
    return {
      id,
      title: item.title,
      type: item.type,
      rating: item.rating,
      schemeColor: item.schemeColor,
      previewRev: item.preview.rev,
      rev: item.background.rev,
      bytes: item.background.bytes,
      source: item.source,
      media: item.media ? { kind: item.media.kind, file: item.media.file, bytes: item.media.bytes, rev: item.media.rev } : null,
    }
  }

  librarySummary() {
    const hidden = new Set(this.store.settings.hiddenIds)
    return {
      scannedAt: this.scannedAt,
      count: [...this.items.keys()].filter(id => !hidden.has(id)).length,
      hiddenCount: this.store.settings.hiddenIds.length,
      // Public reports intentionally contain no filesystem paths.
      sources: this.sourceReports.map(report => ({
        kind: report.kind, found: report.found, skipped: report.skipped, error: report.error,
      })),
      weInstall: this.discovery?.weInstall ? { version: this.discovery.weInstall.version ?? null } : null,
      subscription: this.discovery ? (this.discovery.subscription ? 'vdf' : 'folders') : null,
      notes: this.discovery?.notes ?? [],
    }
  }

  contentRevision(item) {
    return item?.contentVersion || null
  }

  /**
   * Compare the granted/scanned content with what is on disk now. Called
   * before serving executable assets and before binding a new grant; a change
   * immediately marks the item stale (the next scan records the new version).
   */
  /**
   * Concurrent asset requests for the same scanned item share one filesystem
   * pass. The entry is removed as soon as it settles; there is no time-based
   * validation cache, so a later request always checks disk again.
   */
  verifyItemContent(item) {
    if (!item) return Promise.resolve(false)
    if (item.contentChanged) return Promise.resolve(true)
    const existing = this.verifications.get(item.id)
    if (existing && existing.item === item) return existing.promise
    const promise = this.checkItemContent(item).finally(() => {
      const entry = this.verifications.get(item.id)
      if (entry && entry.promise === promise) this.verifications.delete(item.id)
    })
    this.verifications.set(item.id, { item, promise })
    return promise
  }

  async checkItemContent(item) {
    try {
      let changed = false
      if (item.type === 'scene' && item.media?.kind === 'scene') {
        const pkg = path.join(item.realFolder, 'scene.pkg')
        const stat = await this.fs.stat(pkg)
        changed = revisionOf(pkg, stat) !== item.media.rev
      } else if (item.type === 'web') {
        if (typeof item.contentVersion !== 'string') changed = true
        else {
          const current = await computeFolderVersion(this.fs, item.realFolder)
          changed = current !== item.contentVersion
        }
      }
      if (changed && this.items.get(item.id) === item) { item.contentChanged = true; this.bump() }
      return changed
    } catch {
      if (this.items.get(item.id) === item) { item.contentChanged = true; this.bump() }
      return true
    }
  }

  /** Resolve effective trust for one scanned item at its current content revision. */
  trustStateFor(item, trust = this.store.trust) {
    const grant = trust?.[item.id]
    const currentRev = this.contentRevision(item)
    if (!grant?.scripts) return { scripts: 'none', network: 'none', currentRev, rev: null, networkGranted: false }
    const fresh = item?.contentChanged !== true && currentRev !== null && grant.scripts.rev === currentRev
    return {
      scripts: fresh ? 'active' : 'stale',
      network: fresh && grant.network?.rev === currentRev ? 'active' : 'none',
      currentRev,
      rev: grant.scripts.rev,
      networkGranted: Boolean(grant.network),
    }
  }

  trustStatus() {
    const hidden = new Set(this.store.settings.hiddenIds)
    const entries = {}
    const grants = []
    for (const [id, grant] of Object.entries(this.store.trust)) {
      const item = this.items.get(id)
      const visible = Boolean(item) && !hidden.has(id)
      if (!visible) {
        entries[id] = { scripts: 'stale', network: 'none', stale: true }
        grants.push({ id, title: item?.title || id, type: item?.type || 'unknown', scripts: true, network: Boolean(grant.network), stale: true, missing: true, current: false, rev: grant.scripts.rev })
        continue
      }
      const state = this.trustStateFor(item)
      entries[id] = { scripts: state.scripts, network: state.network, stale: state.scripts === 'stale' }
      grants.push({
        id, title: item.title, type: item.type, scripts: true, network: state.networkGranted,
        stale: state.scripts === 'stale', missing: false,
        current: this.store.settings.enabled && this.store.settings.currentId === id,
        rev: grant.scripts.rev, currentRev: state.currentRev,
      })
    }
    return { entries, grants }
  }

  status() {
    const settings = this.store.settings
    const ids = this.validRotationIdsFor(settings)
    const rotating = settings.enabled && settings.rotation.enabled && ids.length > 0
    return {
      revision: this.revision,
      supported: process.platform === 'win32',
      settings,
      current: this.currentDescriptor(),
      rotation: {
        active: rotating,
        reason: settings.rotation.enabled && ids.length === 0 ? 'empty-list' : null,
        count: ids.length,
        nextAt: rotating ? this.store.rotation.nextAt : null,
        lastPickedAt: this.store.rotation.lastPickedAt,
      },
      trust: this.trustStatus(),
      storage: {
        quarantined: this.store.quarantined ? path.basename(this.store.quarantined) : null,
        loadError: this.store.loadError || null,
      },
      library: this.librarySummary(),
      error: this.lastError,
    }
  }

  libraryPayload() {
    const hidden = new Set(this.store.settings.hiddenIds)
    return {
      revision: this.revision,
      ...this.librarySummary(),
      items: [...this.items.values()].filter(item => !hidden.has(item.id)).map(toPublicItem),
    }
  }

  async library() {
    await this.ensureReady()
    await this.ensureScan(false)
    return this.libraryPayload()
  }

  /** Force a fresh scan for the current paths. Manual rescan restores hidden items. */
  async rescan() {
    await this.ensureReady()
    return this.enqueue(async () => {
      const before = this.store.settings
      const trust = cloneTrust(this.store.trust)
      if (before.hiddenIds.length > 0) {
        const next = normalizeSettings({ hiddenIds: [] }, before)
        for (const id of before.hiddenIds) delete trust[id]
        await this.commit({ settings: next, trust }, { bump: false })
      }
      this.invalidateScans()
      await this.ensureScan(true)
      this.bump()
      return this.libraryPayload()
    })
  }

  currentImage(rev) {
    const id = this.store.settings.currentId
    if (id !== null && this.store.settings.hiddenIds.includes(id)) return null
    const item = this.items.get(id)
    if (!item || typeof rev !== 'string' || item.background.rev !== rev) return null
    return item.background
  }

  previewImage(id, rev) {
    const item = this.items.get(id)
    if (!item || this.store.settings.hiddenIds.includes(id) || typeof rev !== 'string' || item.preview.rev !== rev) return null
    return item.preview
  }

  /** Recheck a stored preview/background path before streaming it. */
  async resolveStoredImage(id, image) {
    const item = this.items.get(id)
    if (!item || !image || typeof image.path !== 'string' || typeof item.sourcePath !== 'string' || typeof item.realFolder !== 'string') return null
    try {
      const currentReal = await this.fs.realpath(item.sourcePath)
      const same = process.platform === 'win32'
        ? currentReal.toLowerCase() === item.realFolder.toLowerCase()
        : currentReal === item.realFolder
      if (!same) return null
      const relativeNative = path.relative(item.realFolder, image.path)
      if (!relativeNative || path.isAbsolute(relativeNative) || relativeNative === '..' || relativeNative.startsWith(`..${path.sep}`)) return null
      const relative = relativeNative.split(path.sep).join('/')
      const asset = await resolveProjectAsset(this.fs, item.realFolder, relative)
      return asset ? asset.path : null
    } catch { return null }
  }

  async resolveCurrentImage(image) {
    const id = this.store.settings.currentId
    if (id === null || this.store.settings.hiddenIds.includes(id)) return null
    return this.resolveStoredImage(id, image)
  }

  async resolvePreviewImage(id, image) {
    if (this.store.settings.hiddenIds.includes(id)) return null
    return this.resolveStoredImage(id, image)
  }

  /**
   * Merge one settings patch, validate, persist, then commit and react.
   * Hidden ids and trust cannot be changed through this generic endpoint.
   */
  async updateSettings(input) {
    await this.ensureReady()
    return this.enqueue(async () => {
      const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {}
      const patch = { ...raw }
      delete patch.hiddenIds
      delete patch.trust
      const before = this.store.settings
      const rotationTouched = hasOwn(patch, 'rotation')
      const explicitCurrent = hasOwn(patch, 'currentId')
      if (rotationTouched && Array.isArray(patch.rotation?.ids) && patch.rotation.ids.length > MAX_ROTATION_IDS) {
        throw new HttpError(409, 'rotation-limit', `At most ${MAX_ROTATION_IDS} wallpapers can be in the rotation list`)
      }
      if ((rotationTouched || explicitCurrent) && this.scannedAt === 0) await this.ensureScan(false)
      const next = normalizeSettings(patch, before)
      next.hiddenIds = [...before.hiddenIds]
      if (rotationTouched) {
        next.rotation.ids = validRotationIds(next.rotation.ids, this.items, next.hiddenIds)
      }
      if (raw.enabled === false) {
        next.enabled = false
        next.rotation.enabled = false
        next.rotateOnStartup = false
      }
      if (next.rotation.enabled || next.rotateOnStartup) next.enabled = true
      if (explicitCurrent && next.currentId !== before.currentId && next.currentId !== null) {
        if (!this.items.has(next.currentId) || next.hiddenIds.includes(next.currentId)) {
          throw new HttpError(400, 'unknown-wallpaper', 'The wallpaper is not in the library')
        }
      }
      const valid = validRotationIds(next.rotation.ids, this.items, next.hiddenIds)
      if (next.rotation.enabled && valid.length === 0) {
        throw new HttpError(400, 'empty-rotation-list', 'Choose at least one wallpaper before turning rotation on')
      }
      if (next.rotateOnStartup && valid.length === 0) {
        throw new HttpError(400, 'empty-rotation-list', 'Choose at least one wallpaper before turning startup rotation on')
      }
      let rotation = this.store.rotation
      if (next.enabled && (next.rotation.enabled || next.rotateOnStartup) && !this.usableCurrent(next) && valid.length > 0) {
        const pick = pickNext({ ids: valid, order: next.rotation.order, cursor: rotation.cursor, currentId: next.currentId })
        next.currentId = pick.id
        rotation = { ...rotation, cursor: pick.cursor, lastPickedAt: Date.now() }
      }
      const pathsChanged = next.steamPath !== before.steamPath
        || next.extraFolders.join('\n') !== before.extraFolders.join('\n')
      await this.commit({ settings: next, rotation, trust: this.store.trust })
      if (pathsChanged) {
        this.invalidateScans()
        // Never present the previous path's wallpapers as results for the new
        // path. A failed new scan leaves an explicit empty library plus error.
        this.items = new Map()
        this.discovery = null
        this.sourceReports = []
        await this.ensureScan(true)
      }
      this.scheduleRotation()
      return this.status()
    })
  }

  /** Merge validated local look overrides for one wallpaper and persist them. */
  async updateWallpaperOptions(id, patch) {
    await this.ensureReady()
    return this.enqueue(async () => {
      if (typeof id !== 'string' || id.length === 0) throw new HttpError(400, 'bad-request', 'id is required')
      await this.ensureScan(false)
      if (!this.items.has(id) || this.store.settings.hiddenIds.includes(id)) throw new HttpError(404, 'unknown-wallpaper', 'The wallpaper is not in the library')
      if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) throw new HttpError(400, 'bad-request', 'patch must be an object')
      const current = this.store.settings.wallpapers[id] ?? DEFAULT_WALLPAPER_OPTIONS
      const cleanPatch = { ...patch }
      delete cleanPatch.allowScripts
      delete cleanPatch.trust
      const nextOptions = normalizeWallpaperOptions(cleanPatch, current)
      if (Object.keys(this.store.settings.wallpapers).length >= MAX_WALLPAPER_OVERRIDES && !this.store.settings.wallpapers[id]) {
        throw new HttpError(409, 'override-limit', 'The per-wallpaper settings limit has been reached')
      }
      const next = normalizeSettings({ wallpapers: { [id]: nextOptions } }, this.store.settings)
      await this.commit({ settings: next, trust: this.store.trust })
      return this.status()
    })
  }

  /**
   * Grant or revoke one explicit capability for one wallpaper. The grant is
   * bound to the current content revision; replacing it after a content update
   * requires a fresh explicit call. Revoking scripts also revokes networking.
   */
  async updateTrust(id, capability = 'scripts', allowed = false, expectedRev) {
    await this.ensureReady()
    return this.enqueue(async () => {
      if (typeof id !== 'string' || id.length === 0) throw new HttpError(400, 'bad-request', 'id is required')
      if (capability !== 'scripts' && capability !== 'network') throw new HttpError(400, 'bad-request', 'capability must be scripts or network')
      if (typeof allowed !== 'boolean') throw new HttpError(400, 'bad-request', 'allowed must be a boolean')
      await this.ensureScan(false)
      const item = this.items.get(id)
      const trust = cloneTrust(this.store.trust)
      // Revocation must always be possible, including for a wallpaper that is
      // temporarily missing from disk or no longer scanned.
      if (!allowed) {
        const existing = trust[id]
        if (existing) {
          if (capability === 'scripts') delete trust[id]
          else trust[id] = { scripts: existing.scripts, network: null }
          if (trust[id] && !trust[id].scripts) delete trust[id]
          await this.commit({ settings: this.store.settings, trust })
        }
        return this.status()
      }
      if (!item || this.store.settings.hiddenIds.includes(id)) throw new HttpError(404, 'unknown-wallpaper', 'The wallpaper is not in the library')
      if (capability === 'scripts' && item.type !== 'scene' && item.type !== 'web') {
        throw new HttpError(400, 'bad-request', 'Script permission only applies to Scene and Web wallpapers')
      }
      if (capability === 'network' && item.type !== 'web') throw new HttpError(400, 'bad-request', 'Network permission only applies to Web wallpapers')
      if (typeof expectedRev !== 'string' || expectedRev.length === 0 || expectedRev.length > 160) {
        throw new HttpError(400, 'expected-rev-required', 'Confirm the content revision shown in the UI before granting permission')
      }
      if (capability === 'scripts' && item.type === 'web' && item.webIssue) throw webIssueError(item.webIssue)
      // A changed item must be rescanned and explicitly confirmed again; never
      // bind the same click to content the user has not reviewed.
      if (await this.verifyItemContent(item)) {
        throw new HttpError(409, 'content-changed', 'The wallpaper changed; rescan and confirm the new content again')
      }
      const current = this.items.get(id)
      if (!current || current.type !== item.type) throw new HttpError(409, 'content-changed', 'The wallpaper changed; rescan and try again')
      if (capability === 'scripts' && current.type === 'web' && current.webIssue) throw webIssueError(current.webIssue)
      const rev = this.contentRevision(current)
      if (!rev) throw new HttpError(409, 'no-runtime', 'This wallpaper has no executable content')
      if (expectedRev !== rev) {
        throw new HttpError(409, 'content-changed', 'The wallpaper changed; rescan and confirm the new content again')
      }
      if (allowed) {
        const existing = trust[id]
        const sameRevision = existing?.scripts?.rev === rev
        if (capability === 'network') {
          if (!sameRevision) throw new HttpError(400, 'scripts-required', 'Grant script permission before network permission')
          trust[id] = { scripts: existing.scripts, network: { rev, grantedAt: Date.now() } }
        } else {
          if (!existing && Object.keys(trust).length >= MAX_TRUST_ENTRIES) throw new HttpError(409, 'trust-limit', 'The trust list limit has been reached')
          trust[id] = {
            scripts: { rev, grantedAt: Date.now() },
            network: sameRevision && existing.network?.rev === rev ? existing.network : null,
          }
        }
      }
      await this.commit({ settings: this.store.settings, trust })
      return this.status()
    })
  }

  /**
   * Hide wallpapers from this plugin's library without touching disk. Removing
   * the current wallpaper closes the background and both rotation triggers;
   * remaining rotation ids are kept for a later explicit enable.
   */
  async removeWallpapers(idsInput) {
    await this.ensureReady()
    return this.enqueue(async () => {
      const list = Array.isArray(idsInput) ? idsInput : [idsInput]
      if (list.length === 0 || list.length > 2000 || list.some(id => typeof id !== 'string' || id.length === 0)) {
        throw new HttpError(400, 'bad-request', 'id or ids are required')
      }
      const ids = [...new Set(list)]
      await this.ensureScan(false)
      if (ids.some(id => !this.items.has(id))) throw new HttpError(404, 'unknown-wallpaper', 'The wallpaper is not in the library')
      const before = this.store.settings
      const removeSet = new Set(ids)
      const hiddenIds = [...before.hiddenIds]
      for (const id of ids) if (!hiddenIds.includes(id)) hiddenIds.push(id)
      if (hiddenIds.length > MAX_ROTATION_IDS) throw new HttpError(409, 'hidden-limit', 'The locally removed list limit has been reached')
      const rotationIds = before.rotation.ids.filter(entry => !removeSet.has(entry))
      const patch = { hiddenIds, rotation: { ids: rotationIds } }
      const removingCurrent = before.currentId !== null && removeSet.has(before.currentId)
      if (removingCurrent) {
        patch.currentId = null
        patch.enabled = false
        patch.rotateOnStartup = false
        patch.rotation.enabled = false
      } else if (validRotationIds(rotationIds, this.items, new Set(hiddenIds)).length === 0) {
        patch.rotateOnStartup = false
        patch.rotation.enabled = false
      }
      const next = normalizeSettings(patch, before)
      for (const id of ids) delete next.wallpapers[id]
      const trust = cloneTrust(this.store.trust)
      for (const id of ids) delete trust[id]
      await this.commit({ settings: next, trust })
      this.scheduleRotation()
      return this.status()
    })
  }

  async removeWallpaper(id) {
    return this.removeWallpapers([id])
  }

  /** Resolve a project-relative file only inside one visible scanned wallpaper folder. */
  async resolveAsset(id, relative) {
    await this.ensureReady()
    await this.ensureScan(false)
    if (this.store.settings.hiddenIds.includes(id)) return null
    const item = this.items.get(id)
    if (!item || typeof item.sourcePath !== 'string' || typeof item.realFolder !== 'string') return null
    try {
      const currentReal = await this.fs.realpath(item.sourcePath)
      const same = process.platform === 'win32'
        ? currentReal.toLowerCase() === item.realFolder.toLowerCase()
        : currentReal === item.realFolder
      if (!same) return null
      if (item.contentChanged === true) return null
      const asset = await resolveProjectAsset(this.fs, item.realFolder, relative)
      if (!asset) return null
      // Classify aliases (for example NTFS 8.3 short names) by the resolved
      // canonical path as well as the requested spelling.
      const canonicalRelative = path.relative(item.realFolder, asset.path).split(path.sep).join('/')
      if (this.store.trust[id] && (item.type === 'scene' || item.type === 'web')) {
        // Binary media and Range chunks do not execute code. They still check
        // folder identity above, but only code-bearing files trigger a full
        // content-version pass; once an earlier pass marked the item stale
        // every asset is refused until the grant is reconfirmed.
        if (item.type === 'scene' || isCodeBearingWebPath(relative) || isCodeBearingWebPath(canonicalRelative)) {
          if (await this.verifyItemContent(item)) return null
          if (this.items.get(id) !== item) return null
        }
      }
      return asset ? asset.path : null
    } catch { return null }
  }

  /**
   * True when the requested asset is an authorized Web wallpaper's entry HTML
   * and the user has not granted that Web wallpaper external network access.
   */
  webDocumentPolicy(id, relative, assetPath) {
    if (this.store.settings.hiddenIds.includes(id)) return false
    const item = this.items.get(id)
    if (!item || item.type !== 'web' || !item.media) return false
    let rel = String(relative ?? '')
    if (typeof assetPath === 'string' && typeof item.realFolder === 'string') {
      const canonical = path.relative(item.realFolder, assetPath).split(path.sep).join('/')
      if (canonical) rel = canonical
    }
    const ext = path.extname(rel).toLowerCase()
    const isDocument = ext === '.html' || ext === '.htm' || ext === '.xhtml' || ext === '.svg'
    if (!isDocument) return false
    const state = this.trustStateFor(item)
    // Never serve executable Web documents raw without a script grant.
    if (state.scripts !== 'active') return 'blocked'
    if (state.network === 'active') return false
    if (ext === '.html' || ext === '.htm' || ext === '.xhtml') return 'html'
    if (ext === '.svg') return 'svg'
    return false
  }

  /** Backwards-compatible boolean for callers that only ask about Web HTML. */
  webEntryCsp(id, relative) {
    return this.webDocumentPolicy(id, relative) === 'html'
  }

  vendorScript() {
    return fileURLToPath(new URL('./vendor/webwallgl.global.min.js', import.meta.url))
  }

  async select(id) {
    await this.ensureReady()
    return this.enqueue(async () => {
      if (typeof id !== 'string' || id.length === 0) throw new HttpError(400, 'bad-request', 'id is required')
      await this.ensureScan(false)
      if (!this.items.has(id) || this.store.settings.hiddenIds.includes(id)) throw new HttpError(404, 'unknown-wallpaper', 'The wallpaper is not in the library')
      const next = normalizeSettings({ currentId: id, enabled: true }, this.store.settings)
      await this.commit({ settings: next, trust: this.store.trust })
      return this.status()
    })
  }

  /**
   * Switch to the next wallpaper on the rotation list. This always ensures the
   * selected wallpaper is actually shown; callers never silently rotate dark.
   */
  async rotateNow() {
    await this.ensureReady()
    return this.enqueue(() => this._rotateLocked({ fromTimer: false }))
  }

  async _rotateLocked({ fromTimer = false } = {}) {
    await this.ensureScan(false)
    const settings = this.store.settings
    if (this.stopped) return { ok: false, reason: 'stopped', status: this.status() }
    if (fromTimer && !settings.rotation.enabled) return { ok: false, reason: 'rotation-off', status: this.status() }
    const ids = this.validRotationIdsFor(settings)
    if (ids.length === 0) return { ok: false, reason: 'empty-list', status: this.status() }
    if (!settings.enabled) return { ok: false, reason: 'background-off', status: this.status() }
    const pick = pickNext({ ids, order: settings.rotation.order, cursor: this.store.rotation.cursor, currentId: settings.currentId })
    const next = normalizeSettings({ currentId: pick.id, enabled: true }, settings)
    const rotation = { ...this.store.rotation, cursor: pick.cursor, lastPickedAt: Date.now() }
    await this.commit({ settings: next, rotation, trust: this.store.trust })
    return { ok: true, id: pick.id, status: this.status() }
  }

  scheduleRotation() {
    this.cancelRotation()
    if (this.stopped) return
    const settings = this.store.settings
    const ids = settings.enabled && settings.rotation.enabled ? this.validRotationIdsFor(settings) : []
    if (ids.length === 0) {
      this.store.rotation = { ...this.store.rotation, nextAt: null }
      return
    }
    const delay = clampIntervalSeconds(settings.rotation.intervalSeconds) * 1000
    this.store.rotation = { ...this.store.rotation, nextAt: Date.now() + delay }
    const tick = () => {
      this.rotationTimer = null
      void this.onRotationTick()
    }
    const timer = this.ctx.get('timer')
    this.rotationTimer = timer ? timer.timeout(tick, delay) : setTimeout(tick, delay)
  }

  cancelRotation() {
    if (typeof this.rotationTimer === 'function') this.rotationTimer()
    else if (this.rotationTimer !== null) clearTimeout(this.rotationTimer)
    this.rotationTimer = null
  }

  async onRotationTick() {
    if (this.stopped || !this.store.settings.enabled || !this.store.settings.rotation.enabled) return
    try { await this.enqueue(() => this._rotateLocked({ fromTimer: true })) } catch (error) { this.recordError(error) }
    this.scheduleRotation()
  }
}

/** Cordis entry point. */
export function apply(ctx) {
  const service = new WallpaperService({ ctx, store: new StateStore(resolveStatePath()) })
  registerRoutes(ctx, service)
  ctx.effect(() => {
    void service.start().catch(error => service.recordError(error))
    return () => service.stop()
  }, 'dsh-wallpaper: service')
}
