/**
 * dsh-wallpaper — persistent plugin state.
 *
 * The state file holds the user's settings, rotation bookkeeping and the
 * explicit per-wallpaper trust grants. It never holds image data or credentials.
 * User-entered Steam/extra-folder paths are part of the settings and stay on
 * the Host; they are never sent to the browser half.
 *
 * `normalizeSettings` is the single trust boundary for anything that arrives
 * from disk or from the Client: unknown keys are dropped, every field is
 * clamped, and a patch keeps the fields it does not mention.
 */
import { randomBytes } from 'node:crypto'
import * as nodeFs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/** Schema version written into the state file. */
export const STATE_VERSION = 9
/** Largest accepted state file, on read and on write. */
export const MAX_STATE_BYTES = 2 * 1024 * 1024
/** Rotation interval bounds in seconds. */
export const MIN_INTERVAL_SECONDS = 30
export const MAX_INTERVAL_SECONDS = 24 * 60 * 60
export const DEFAULT_INTERVAL_SECONDS = 30 * 60
/** Bounds for list-shaped settings. */
export const MAX_ROTATION_IDS = 2000
export const MAX_EXTRA_FOLDERS = 16
export const MAX_WALLPAPER_OVERRIDES = 500
/** Maximum number of wallpaper ids that may carry trust grants. */
export const MAX_TRUST_ENTRIES = 2000
/** Longest accepted path string. */
export const MAX_PATH_CHARS = 1024
/** Longest accepted wallpaper id. */
export const MAX_ID_CHARS = 64

/**
 * Per-region background transparency (0 = opaque original DSH surface,
 * 1 = fully transparent). Defaults are calibrated to reproduce the v0.3
 * appearance: on Windows the old stacked layers compounded to about 0.58 for
 * the top bar, 0.73 for the sidebar and 0.53 for the conversation background;
 * the composer input card was opaque.
 */
export const DEFAULT_TRANSPARENCY = Object.freeze({
  topbar: 0.42,
  sidebar: 0.27,
  composer: 0,
  base: 0.47,
})

/** Settings a fresh installation starts from: everything off, nothing chosen. */
export const DEFAULT_SETTINGS = Object.freeze({
  enabled: false,
  steamPath: '',
  extraFolders: Object.freeze([]),
  currentId: null,
  rotation: Object.freeze({
    enabled: false,
    intervalSeconds: DEFAULT_INTERVAL_SECONDS,
    order: 'random',
    ids: Object.freeze([]),
  }),
  rotateOnStartup: false,
  dim: 0,
  autoVeil: false,
  transparency: DEFAULT_TRANSPARENCY,
  accentFromWallpaper: false,
  hiddenIds: Object.freeze([]),
  wallpapers: Object.freeze({}),
})

/** Per-wallpaper look overrides. `color: null` follows Wallpaper Engine. */
export const DEFAULT_WALLPAPER_OPTIONS = Object.freeze({
  color: null,
  blur: 0,
  fit: 'cover',
  zoom: 1,
  positionX: 50,
  positionY: 50,
  paused: false,
  // Veil defaults to the global settings. A custom override is stored per id.
  veilMode: 'inherit',
  autoVeil: false,
  dim: 0,
})

const FIT_MODES = new Set(['cover', 'contain', 'stretch', 'position', 'zoom'])

function cleanColor(value, fallback) {
  if (value === null) return null
  if (typeof value !== 'string') return fallback
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())
  if (match === null) return fallback
  const digits = match[1].length === 3 ? match[1].split('').map(ch => ch + ch).join('') : match[1]
  return `#${digits.toLowerCase()}`
}

/** Normalize one wallpaper's local overrides; unknown keys are dropped. */
export function normalizeWallpaperOptions(input, base = DEFAULT_WALLPAPER_OPTIONS) {
  const src = isPlainObject(input) ? input : {}
  const cur = isPlainObject(base) ? base : DEFAULT_WALLPAPER_OPTIONS
  const curVeilMode = cur.veilMode === 'custom' ? 'custom' : 'inherit'
  const veilMode = src.veilMode === 'custom' || src.veilMode === 'inherit'
    ? src.veilMode
    : (src.veilMode === undefined ? curVeilMode : curVeilMode)
  return {
    color: src.color === undefined ? cleanColor(cur.color, null) : cleanColor(src.color, cleanColor(cur.color, null)),
    blur: clampNumber(src.blur, 0, 40, typeof cur.blur === 'number' ? cur.blur : 0),
    fit: FIT_MODES.has(src.fit) ? src.fit : (FIT_MODES.has(cur.fit) ? cur.fit : 'cover'),
    zoom: clampNumber(src.zoom, 1, 4, typeof cur.zoom === 'number' ? cur.zoom : 1),
    positionX: clampNumber(src.positionX, 0, 100, typeof cur.positionX === 'number' ? cur.positionX : 50),
    positionY: clampNumber(src.positionY, 0, 100, typeof cur.positionY === 'number' ? cur.positionY : 50),
    paused: bool(src.paused, typeof cur.paused === 'boolean' ? cur.paused : false),
    veilMode,
    autoVeil: bool(src.autoVeil, typeof cur.autoVeil === 'boolean' ? cur.autoVeil : false),
    dim: clampNumber(src.dim, 0, 0.9, typeof cur.dim === 'number' ? cur.dim : 0),
  }
}

function cleanGrant(value) {
  if (!isPlainObject(value)) return null
  const rev = typeof value.rev === 'string' ? value.rev.trim() : ''
  if (rev.length === 0 || rev.length > 160 || /[\u0000-\u001f]/.test(rev)) return null
  return { rev, grantedAt: cleanTimestamp(value.grantedAt) ?? 0 }
}

/**
 * Normalize explicit capability grants. A grant is bound to one wallpaper
 * content revision; it is never inferred from wallpaper metadata or imported.
 */
export function normalizeTrust(input) {
  const src = isPlainObject(input) ? input : {}
  const result = {}
  let count = 0
  for (const [id, entry] of Object.entries(src)) {
    if (count >= MAX_TRUST_ENTRIES) break
    if (!isValidId(id) || !isPlainObject(entry)) continue
    const scripts = cleanGrant(entry.scripts)
    const network = scripts ? cleanGrant(entry.network) : null
    if (scripts === null) continue
    result[id] = { scripts, network }
    count += 1
  }
  return result
}

function mergeWallpaperOptions(current, patch) {
  const cur = isPlainObject(current) ? current : {}
  const result = {}
  for (const [id, options] of Object.entries(cur)) {
    if (isValidId(id)) result[id] = normalizeWallpaperOptions(options)
    if (Object.keys(result).length >= MAX_WALLPAPER_OVERRIDES) break
  }
  if (isPlainObject(patch)) {
    for (const [id, options] of Object.entries(patch)) {
      if (!isValidId(id) || !isPlainObject(options) || !(id in result || Object.keys(result).length < MAX_WALLPAPER_OVERRIDES)) continue
      result[id] = normalizeWallpaperOptions(options, result[id] ?? DEFAULT_WALLPAPER_OPTIONS)
    }
  }
  return result
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function clampNumber(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function clampInt(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function cleanString(value, fallback, maxChars) {
  if (typeof value !== 'string') return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(value)) return fallback
  const trimmed = value.trim()
  return trimmed.length > maxChars ? fallback : trimmed
}

function cleanPath(value, fallback) {
  return cleanString(value, fallback, MAX_PATH_CHARS)
}

/** A wallpaper id is a folder name: no separators, no control characters. */
export function isValidId(value) {
  if (typeof value !== 'string') return false
  if (value.length === 0 || value.length > MAX_ID_CHARS) return false
  if (value === '.' || value === '..') return false
  // Never let a wallpaper id (or trust key) resolve to an object prototype slot.
  if (Object.prototype.hasOwnProperty.call(Object.prototype, value)) return false
  // eslint-disable-next-line no-control-regex
  return !/[\\/\u0000-\u001f]/.test(value)
}

function cleanId(value, fallback) {
  if (value === null) return null
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  return isValidId(trimmed) ? trimmed : fallback
}

function cleanIdList(value, fallback) {
  if (!Array.isArray(value)) return fallback
  const seen = new Set()
  const result = []
  for (const entry of value) {
    if (!isValidId(entry) || seen.has(entry)) continue
    seen.add(entry)
    result.push(entry)
    if (result.length >= MAX_ROTATION_IDS) break
  }
  return result
}

function cleanFolderList(value, fallback) {
  if (!Array.isArray(value)) return fallback
  const seen = new Set()
  const result = []
  for (const entry of value) {
    const folder = cleanPath(entry, null)
    if (folder === null || seen.has(folder)) continue
    seen.add(folder)
    result.push(folder)
    if (result.length >= MAX_EXTRA_FOLDERS) break
  }
  return result
}

function cleanTimestamp(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return Math.round(value)
}

/** Normalize one of the four surface transparency values. */
export function normalizeTransparency(input, base = DEFAULT_TRANSPARENCY) {
  const src = isPlainObject(input) ? input : {}
  const cur = isPlainObject(base) ? base : DEFAULT_TRANSPARENCY
  const result = {}
  for (const region of ['topbar', 'sidebar', 'composer', 'base']) {
    const fallback = clampNumber(cur[region], 0, 1, DEFAULT_TRANSPARENCY[region])
    result[region] = Math.round(clampNumber(src[region], 0, 1, fallback) * 10000) / 10000
  }
  return result
}

/**
 * Merge one settings patch over a trusted base and clamp every field.
 * @param {unknown} input - candidate patch (or a complete stored object).
 * @param {unknown} [base] - current trusted settings.
 * @returns {object} a fresh, fully populated settings object.
 */
export function normalizeSettings(input, base = DEFAULT_SETTINGS) {
  const src = isPlainObject(input) ? input : {}
  const cur = isPlainObject(base) ? base : DEFAULT_SETTINGS
  const rotSrc = isPlainObject(src.rotation) ? src.rotation : {}
  const rotCur = isPlainObject(cur.rotation) ? cur.rotation : DEFAULT_SETTINGS.rotation
  return {
    enabled: bool(src.enabled, cur.enabled),
    steamPath: cleanPath(src.steamPath, cur.steamPath),
    extraFolders: cleanFolderList(src.extraFolders, cur.extraFolders),
    currentId: cleanId(src.currentId, cur.currentId),
    rotation: {
      enabled: bool(rotSrc.enabled, rotCur.enabled),
      intervalSeconds: clampInt(rotSrc.intervalSeconds, MIN_INTERVAL_SECONDS, MAX_INTERVAL_SECONDS, rotCur.intervalSeconds),
      order: rotSrc.order === 'sequential' || rotSrc.order === 'random' ? rotSrc.order : rotCur.order,
      ids: cleanIdList(rotSrc.ids, rotCur.ids),
    },
    rotateOnStartup: bool(src.rotateOnStartup, cur.rotateOnStartup),
    dim: clampNumber(src.dim, 0, 0.9, cur.dim),
    autoVeil: bool(src.autoVeil, typeof cur.autoVeil === 'boolean' ? cur.autoVeil : false),
    transparency: normalizeTransparency(src.transparency, cur.transparency),
    accentFromWallpaper: bool(src.accentFromWallpaper, cur.accentFromWallpaper),
    hiddenIds: cleanIdList(src.hiddenIds, cur.hiddenIds),
    wallpapers: mergeWallpaperOptions(cur.wallpapers, src.wallpapers),
  }
}

/**
 * Normalize a whole state document read from disk.
 * @param {unknown} raw - parsed JSON.
 * @returns {{ version: number, settings: object, rotation: { cursor: number, lastPickedAt: number | null, nextAt: number | null } }}
 */
export function normalizeState(raw) {
  const src = isPlainObject(raw) ? raw : {}
  const rot = isPlainObject(src.rotation) ? src.rotation : {}
  const version = typeof src.version === 'number' && Number.isFinite(src.version) ? src.version : 1
  if (version > STATE_VERSION) {
    const error = new Error(`State version ${version} is newer than supported version ${STATE_VERSION}`)
    error.code = 'unsupported-state-version'
    throw error
  }
  let settings = normalizeSettings(src.settings)
  // Trust is explicit state separate from appearance options. Upgrading from
  // older schemas never converts the retired allowScripts option into a grant.
  let trust = version < 8 ? {} : normalizeTrust(src.trust)
  if (version < 2) {
    // v1 baked blur/dim into a preview image. Those defaults are exactly what
    // made wallpapers unreadable, so a migrated v1 state starts from the new
    // defaults for presentation while keeping selection and rotation.
    settings = normalizeSettings({ ...settings, dim: 0, paused: false, wallpapers: {} })
  }
  if (version < 3 && isPlainObject(src.settings) && src.settings.paused === true && settings.currentId !== null) {
    // v2 had one global pause switch. v3 keeps the pause on the wallpaper that
    // was selected when that state was written, without pausing all others.
    settings = normalizeSettings({ wallpapers: { [settings.currentId]: { paused: true } } }, settings)
  }
  if (settings.hiddenIds.length > 0) {
    // A locally removed wallpaper cannot stay current, in the rotation list,
    // or be the target of rotate-on-startup.
    const hidden = new Set(settings.hiddenIds)
    const rotationIds = settings.rotation.ids.filter(id => !hidden.has(id))
    const rotationPatch = { ids: rotationIds }
    if (rotationIds.length === 0) rotationPatch.enabled = false
    const patch = { rotation: rotationPatch }
    if (settings.currentId !== null && hidden.has(settings.currentId)) {
      patch.currentId = null
      patch.enabled = false
    }
    if (rotationIds.length === 0) patch.rotateOnStartup = false
    settings = normalizeSettings(patch, settings)
    for (const id of hidden) delete trust[id]
  }
  return {
    version: STATE_VERSION,
    settings,
    trust,
    rotation: {
      cursor: clampInt(rot.cursor, 0, MAX_ROTATION_IDS, 0),
      lastPickedAt: cleanTimestamp(rot.lastPickedAt),
      nextAt: cleanTimestamp(rot.nextAt),
    },
  }
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

/**
 * Accept `--profile <dir>` / `--profile=<dir>` only when the directory's parent
 * is exactly `<dshHome>/profiles`, so an arbitrary argument cannot redirect the
 * state file.
 */
function profileFromArgv(argv, dshHome) {
  if (!Array.isArray(argv)) return undefined
  const profilesRoot = path.resolve(dshHome, 'profiles')
  for (let i = 0; i < argv.length; i++) {
    let candidate
    if (argv[i] === '--profile' && i + 1 < argv.length) candidate = argv[i + 1]
    else if (typeof argv[i] === 'string' && argv[i].startsWith('--profile=')) candidate = argv[i].slice('--profile='.length)
    if (candidate === undefined) continue
    const resolved = path.resolve(candidate)
    if (path.dirname(resolved) === profilesRoot) return path.basename(resolved)
  }
  return undefined
}

/**
 * Resolve `$DSH_HOME/dsh-wallpaper/state-<profile>.json`.
 *
 * The Host process does not always receive `DSH_PROFILE` / `DSH_PROFILE_DIR`,
 * so the profile is taken from the environment when present, then from a
 * `--profile` argument that points into `<home>/profiles`, then `default`.
 * @param {{ env?: Record<string, string | undefined>, homedir?: string, argv?: readonly string[] }} [options]
 * @returns {string} absolute state file path.
 */
export function resolveStatePath({ env = process.env, homedir = os.homedir(), argv = process.argv } = {}) {
  const environment = env ?? {}
  const homeOverride = nonEmpty(environment.DSH_HOME)
  const baseHome = nonEmpty(homedir) ?? os.homedir()
  const dshHome = homeOverride ? path.resolve(homeOverride) : path.resolve(baseHome, '.dsh')
  const envProfile = nonEmpty(environment.DSH_PROFILE)
    ?? (nonEmpty(environment.DSH_PROFILE_DIR) ? path.basename(nonEmpty(environment.DSH_PROFILE_DIR)) : undefined)
  const profile = envProfile ?? profileFromArgv(argv, dshHome) ?? 'default'
  const safeProfile = profile.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'default'
  return path.join(dshHome, 'dsh-wallpaper', `state-${safeProfile}.json`)
}

/**
 * Settings and rotation bookkeeping with atomic writes and corrupt-file quarantine.
 */
export class StateStore {
  /**
   * @param {string} filePath - absolute state file path.
   * @param {typeof nodeFs} [fs] - promise-based filesystem (tests inject a real temp dir).
   */
  constructor(filePath, fs = nodeFs) {
    this.filePath = filePath
    this.fs = fs
    this.settings = normalizeSettings()
    this.rotation = { cursor: 0, lastPickedAt: null, nextAt: null }
    this.trust = {}
    this.quarantined = null
    this.loadError = null
    this.loaded = false
  }

  /** Read the state file; a missing file is a fresh install, a broken one is quarantined. */
  async load() {
    let text = null
    this.loadError = null
    this.quarantined = null
    this.settings = normalizeSettings()
    this.rotation = { cursor: 0, lastPickedAt: null, nextAt: null }
    this.trust = {}
    try {
      const handle = await this.fs.open(this.filePath, 'r')
      try {
        const stat = await handle.stat()
        if (stat.isFile() && stat.size <= MAX_STATE_BYTES) text = await handle.readFile('utf8')
      } finally {
        await handle.close()
      }
    } catch (error) {
      if (error?.code === 'ENOENT') {
        this.loaded = true
        return
      }
      // Permission errors, sharing violations and transient I/O failures do
      // not prove the file is corrupt. Keep it untouched and refuse to save
      // over it until it can be read.
      this.loadError = String(error?.code || 'read-failed')
      this.loaded = true
      return
    }
    if (text === null) {
      await this.quarantine()
      this.loaded = true
      return
    }
    let parsed
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
    } catch {
      await this.quarantine()
      this.loaded = true
      return
    }
    let state
    try { state = normalizeState(parsed) } catch (error) {
      // A newer schema may contain fields this version cannot preserve. Never
      // quarantine or rewrite it; leave it for the newer plugin version.
      this.loadError = error?.code === 'unsupported-state-version' ? 'newer-state-version' : 'invalid-state'
      this.loaded = true
      return
    }
    this.settings = state.settings
    this.rotation = state.rotation
    this.trust = state.trust
    this.loaded = true
  }

  /** Write the current state atomically (temp file in the same directory, then rename). */
  async save() {
    return this.saveSnapshot({ settings: this.settings, rotation: this.rotation, trust: this.trust })
  }

  /**
   * Persist one complete, already validated snapshot. The caller commits its
   * in-memory state only after this promise resolves.
   */
  async saveSnapshot({ settings, rotation, trust }) {
    if (this.loadError) {
      const error = new Error(`State cannot be written: ${this.loadError}`)
      error.code = 'state-load-error'
      throw error
    }
    const payload = JSON.stringify({
      version: STATE_VERSION,
      settings,
      rotation,
      trust,
      updatedAt: Date.now(),
    }, null, 2)
    if (Buffer.byteLength(payload) > MAX_STATE_BYTES) throw new Error('state payload is too large')
    await this.fs.mkdir(path.dirname(this.filePath), { recursive: true })
    const temp = `${this.filePath}.${randomBytes(6).toString('hex')}.tmp`
    try {
      await this.fs.writeFile(temp, payload, 'utf8')
      await this.fs.rename(temp, this.filePath)
    } catch (error) {
      await this.fs.unlink(temp).catch(() => {})
      throw error
    }
  }

  /** Move an unreadable state file aside so the next save starts clean. */
  async quarantine() {
    const target = `${this.filePath}.corrupt-${Date.now()}`
    try {
      await this.fs.rename(this.filePath, target)
      this.quarantined = target
    } catch (error) {
      this.quarantined = null
      // Never allow a later save to overwrite an unreadable file that could
      // not be moved aside first.
      if (error?.code !== 'ENOENT') this.loadError = 'quarantine-failed'
    }
  }
}
