/**
 * dsh-wallpaper — local wallpaper library (read-only).
 *
 * Everything here reads files that Wallpaper Engine has already downloaded to
 * this machine. Nothing is written into Steam or Wallpaper Engine directories,
 * nothing is executed from them, and no network request is made.
 *
 * The functions are pure or take an injectable filesystem so they can be
 * exercised against a temporary fixture directory.
 */
import { createHash } from 'node:crypto'
import * as nodeFs from 'node:fs/promises'
import path from 'node:path'
import { DEFAULT_SETTINGS, isValidId } from './state.js'

/** Steam application id of Wallpaper Engine. */
export const APP_ID = '431960'
/** Image types the plugin is willing to read. */
export const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif'])
/** Wallpaper types Wallpaper Engine writes into project.json. */
export const KNOWN_TYPES = new Set(['scene', 'video', 'web', 'image', 'application'])
/** Content ratings Wallpaper Engine writes into project.json. */
export const KNOWN_RATINGS = new Set(['Everyone', 'Mature', 'Questionable'])
/** Read caps. */
export const MAX_PROJECT_BYTES = 256 * 1024
export const MAX_VDF_BYTES = 1024 * 1024
export const MAX_PREVIEW_BYTES = 8 * 1024 * 1024
export const MAX_BACKGROUND_BYTES = 16 * 1024 * 1024
/** Upper bound for one scene package; larger projects fall back to preview. */
export const MAX_SCENE_BYTES = 512 * 1024 * 1024
/** Upper bounds for one trusted Web wallpaper's content-version pass. */
export const MAX_WEB_FILES = 5000
export const MAX_WEB_EXECUTABLE_BYTES = 16 * 1024 * 1024
export const MAX_WEB_ENTRIES = 10000
export const MAX_WEB_DEPTH = 32
/** File types whose contents can affect script execution or page code/data. */
export const WEB_CODE_EXTENSIONS = Object.freeze(new Set([
  '.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.cjs', '.css', '.json', '.wasm',
]))
export const MAX_TITLE_CHARS = 200
export const MAX_DESCRIPTION_CHARS = 300
export const MAX_TAGS = 24
export const MAX_TAG_CHARS = 40
export const MAX_ITEMS = 5000

/** A stable, user-surfaceable reason a Web wallpaper cannot be trusted. */
export class WebContentError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'WebContentError'
    this.code = code
  }
}

/** Whether a Web wallpaper file can affect code execution or page data. */
export function isCodeBearingWebPath(relative) {
  return WEB_CODE_EXTENSIONS.has(path.extname(String(relative ?? '')).toLowerCase())
}

function webIssueOf(error) {
  return typeof error?.code === 'string' && error.code.startsWith('web-') ? error.code : 'web-unreadable'
}

const COMMON_STEAM_DIRS = ['Program Files (x86)\\Steam', 'Program Files\\Steam', 'SteamLibrary', 'Steam', 'Games\\Steam']
const PREVIEW_FALLBACKS = ['preview.jpg', 'preview.png', 'preview.webp', 'preview.gif']
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.m4v', '.mov', '.ogv'])

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clip(value, maxChars) {
  if (typeof value !== 'string') return ''
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text
}

function stripBom(text) {
  return typeof text === 'string' && text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text
}

/**
 * Parse Steam's `431960_subscriptions.vdf` (text KeyValues).
 *
 * The format is tolerant by design: entries are located by `publishedfileid`
 * and the two fields that follow it, so a reordered or extended record still
 * yields the id, the subscription time and the local-disable flag.
 * @param {string} text - file contents.
 * @returns {{ appId: string | null, timeLastUpdated: number, entries: Map<string, { timeSubscribed: number, disabled: boolean }> }}
 */
export function parseSubscriptionsVdf(text) {
  const result = { appId: null, timeLastUpdated: 0, entries: new Map() }
  if (typeof text !== 'string') return result
  const appId = /"appid"\s+"(\d{1,12})"/.exec(text)
  if (appId) result.appId = appId[1]
  const updated = /"time_last_updated"\s+"(\d{1,14})"/.exec(text)
  if (updated) result.timeLastUpdated = Number(updated[1]) || 0
  const idPattern = /"publishedfileid"\s+"(\d{1,20})"/g
  let match
  while ((match = idPattern.exec(text)) !== null) {
    const next = text.indexOf('"publishedfileid"', match.index + 1)
    const block = text.slice(match.index + match[0].length, next === -1 ? text.length : next)
    const subscribed = /"time_subscribed"\s+"(\d{1,14})"/.exec(block)
    const disabled = /"disabled_locally"\s+"(\d)"/.exec(block)
    result.entries.set(match[1], {
      timeSubscribed: subscribed ? Number(subscribed[1]) || 0 : 0,
      disabled: disabled ? disabled[1] === '1' : false,
    })
  }
  return result
}

/**
 * Parse Steam's `libraryfolders.vdf` and return every library path it lists.
 * @param {string} text - file contents.
 * @returns {string[]} unique absolute-looking paths, in file order.
 */
export function parseLibraryFoldersVdf(text) {
  if (typeof text !== 'string') return []
  const paths = []
  const seen = new Set()
  const pattern = /"path"\s+"((?:[^"\\]|\\.)*)"/g
  let match
  while ((match = pattern.exec(text)) !== null) {
    const value = match[1].replace(/\\(.)/g, '$1').trim()
    if (value.length === 0 || seen.has(value)) continue
    seen.add(value)
    paths.push(value)
  }
  return paths
}

/**
 * Parse a wallpaper's `schemecolor` property ("r g b" floats or a hex string).
 * @param {unknown} value - raw property value.
 * @returns {string | null} `#rrggbb`, or null when the value is unusable.
 */
export function parseSchemeColor(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].split('').map(ch => ch + ch).join('') : hex[1]
    return `#${digits.toLowerCase()}`
  }
  const parts = text.split(/\s+/)
  if (parts.length !== 3) return null
  const channels = parts.map(Number)
  if (channels.some(n => !Number.isFinite(n) || n < 0)) return null
  const scale = channels.some(n => n > 1) ? 1 : 255
  const rgb = channels.map(n => Math.min(255, Math.round(n * scale)))
  return `#${rgb.map(n => n.toString(16).padStart(2, '0')).join('')}`
}

/**
 * Parse a wallpaper's `project.json` into the fields the plugin uses.
 * @param {string} text - file contents.
 * @returns {object | null} normalized project, or null when it is not usable JSON.
 */
export function parseProjectJson(text) {
  let raw
  try {
    raw = JSON.parse(stripBom(text))
  } catch {
    return null
  }
  if (!isPlainObject(raw)) return null
  const type = typeof raw.type === 'string' ? raw.type.toLowerCase() : 'unknown'
  const properties = isPlainObject(raw.general) && isPlainObject(raw.general.properties) ? raw.general.properties : {}
  const scheme = isPlainObject(properties.schemecolor) ? properties.schemecolor.value : undefined
  const workshopId = /^\d{1,20}$/.test(String(raw.workshopid ?? '')) ? String(raw.workshopid) : null
  return {
    type: KNOWN_TYPES.has(type) ? type : 'unknown',
    title: clip(raw.title, MAX_TITLE_CHARS),
    description: clip(raw.description, MAX_DESCRIPTION_CHARS),
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter(tag => typeof tag === 'string' && tag.trim().length > 0).slice(0, MAX_TAGS).map(tag => clip(tag, MAX_TAG_CHARS))
      : [],
    rating: KNOWN_RATINGS.has(raw.contentrating) ? raw.contentrating : '',
    preview: typeof raw.preview === 'string' ? raw.preview : '',
    file: typeof raw.file === 'string' ? raw.file : '',
    workshopId,
    schemeColor: parseSchemeColor(scheme),
  }
}

/**
 * Resolve a project-relative file name inside one wallpaper folder.
 * Absolute paths, drive letters, UNC prefixes, `..`, empty segments and
 * segments containing `:` are rejected: `project.json` is untrusted input.
 * @param {string} folder - absolute folder path.
 * @param {string} relative - candidate relative path from project.json.
 * @returns {string | null} absolute candidate path, or null when rejected.
 */
export function safeChildPath(folder, relative) {
  if (typeof relative !== 'string' || relative.length === 0 || relative.length > 260) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(relative)) return null
  const normalized = relative.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return null
  const segments = normalized.split('/')
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..' || segment.includes(':'))) return null
  return path.join(folder, ...segments)
}

/** Stable revision of one image file: path, size and modification time. */
export function revisionOf(realPath, stat) {
  return createHash('sha1').update(`${realPath}|${stat.size}|${Math.round(stat.mtimeMs)}`).digest('hex').slice(0, 16)
}

/**
 * Fingerprint a Web wallpaper folder. Every regular file is enumerated with
 * no silent truncation. Code-bearing files are hashed by content; other
 * resources include relative path, size and modification time. Link entries
 * and oversized sets fail closed instead of yielding a partial fingerprint.
 */
export async function computeFolderVersion(fs, folder, limits = {}) {
  const maxFiles = Number.isSafeInteger(limits.maxFiles) && limits.maxFiles > 0 ? limits.maxFiles : MAX_WEB_FILES
  const maxCodeBytes = Number.isSafeInteger(limits.maxCodeBytes) && limits.maxCodeBytes > 0
    ? limits.maxCodeBytes
    : MAX_WEB_EXECUTABLE_BYTES
  const maxEntries = Number.isSafeInteger(limits.maxEntries) && limits.maxEntries > 0 ? limits.maxEntries : MAX_WEB_ENTRIES
  const maxDepth = Number.isSafeInteger(limits.maxDepth) && limits.maxDepth > 0 ? limits.maxDepth : MAX_WEB_DEPTH
  const lines = []
  let fileCount = 0
  let entryCount = 0
  let codeBytes = 0
  const readEntries = async absolute => {
    if (typeof fs.opendir !== 'function') {
      const entries = await fs.readdir(absolute, { withFileTypes: true })
      if (entryCount + entries.length > maxEntries) {
        throw new WebContentError('web-entries-limit', 'Web wallpaper folder has too many entries to validate safely')
      }
      return entries
    }
    const dir = await fs.opendir(absolute)
    const entries = []
    let over = false
    try {
      for await (const entry of dir) {
        entries.push(entry)
        if (entryCount + entries.length > maxEntries) { over = true; break }
      }
    } finally { try { await dir.close() } catch { /* already closed */ } }
    if (over) throw new WebContentError('web-entries-limit', 'Web wallpaper folder has too many entries to validate safely')
    return entries
  }
  const hashCodeFile = async (full, remaining) => {
    // Never pull an oversized file into memory just to reject it. Open and
    // hash in bounded chunks, allowing one extra byte to detect growth.
    if (typeof fs.open === 'function') {
      const handle = await fs.open(full, 'r')
      try {
        const stat = await handle.stat()
        if (!stat.isFile()) throw new WebContentError('web-layout-unsupported', 'Unsupported entry in Web wallpaper folder')
        if (stat.size > remaining) throw new WebContentError('web-executable-too-large', 'Web wallpaper code files exceed the validation limit')
        const capacity = Math.min(remaining + 1, stat.size + 1)
        const buffer = Buffer.allocUnsafe(Math.max(1, capacity))
        let total = 0
        while (total < buffer.length) {
          const { bytesRead } = await handle.read(buffer, total, buffer.length - total, total)
          if (!bytesRead) break
          total += bytesRead
        }
        if (total > remaining || total > stat.size) {
          throw new WebContentError('web-executable-too-large', 'Web wallpaper code files exceed the validation limit')
        }
        const digest = createHash('sha256').update(buffer.subarray(0, total)).digest('hex')
        return { bytes: total, digest }
      } finally { await handle.close() }
    }
    const stat = await fs.stat(full)
    if (!stat.isFile()) throw new WebContentError('web-layout-unsupported', 'Unsupported entry in Web wallpaper folder')
    if (stat.size > remaining) throw new WebContentError('web-executable-too-large', 'Web wallpaper code files exceed the validation limit')
    const content = await fs.readFile(full)
    if (content.length > remaining) throw new WebContentError('web-executable-too-large', 'Web wallpaper code files exceed the validation limit')
    return { bytes: content.length, digest: createHash('sha256').update(content).digest('hex') }
  }
  const visit = async (relative, depth) => {
    if (depth > maxDepth) throw new WebContentError('web-depth-limit', 'Web wallpaper folder is nested too deeply to validate safely')
    const absolute = relative ? path.join(folder, relative) : folder
    const entries = await readEntries(absolute)
    entryCount += entries.length
    entries.sort((a, b) => String(a.name).localeCompare(String(b.name)))
    for (const entry of entries) {
      const rel = relative ? `${relative}/${entry.name}` : entry.name
      const full = path.join(folder, rel)
      if (entry.isSymbolicLink()) {
        throw new WebContentError('web-layout-unsupported', 'Web wallpaper folders with links cannot be trusted')
      }
      let stat = null
      if (!entry.isDirectory() && !entry.isFile()) stat = await fs.lstat(full)
      if (stat?.isSymbolicLink()) {
        throw new WebContentError('web-layout-unsupported', 'Web wallpaper folders with links cannot be trusted')
      }
      if (entry.isDirectory() || stat?.isDirectory()) {
        await visit(rel, depth + 1)
        continue
      }
      if (!entry.isFile() && !stat?.isFile()) {
        throw new WebContentError('web-layout-unsupported', 'Unsupported entry in Web wallpaper folder')
      }
      fileCount += 1
      if (fileCount > maxFiles) {
        throw new WebContentError('web-files-limit', 'Web wallpaper has too many files to validate safely')
      }
      if (isCodeBearingWebPath(rel)) {
        const remaining = maxCodeBytes - codeBytes
        const { bytes, digest } = await hashCodeFile(full, remaining)
        codeBytes += bytes
        lines.push(`code|${rel}|${bytes}|${digest}`)
        continue
      }
      if (!stat) stat = await fs.stat(full)
      lines.push(`file|${rel}|${stat.size}|${Math.round(stat.mtimeMs)}`)
    }
  }
  await visit('', 0)
  const hash = createHash('sha256')
  for (const line of lines) hash.update(line).update('\n')
  return `w3:${hash.digest('hex').slice(0, 32)}`
}

/**
 * Read a small UTF-8 file, or null when it is missing, too large or not a file.
 * @param {typeof nodeFs} fs - promise filesystem.
 * @param {string} file - absolute path.
 * @param {number} maxBytes - size cap.
 * @returns {Promise<string | null>}
 */
export async function readSmallFile(fs, file, maxBytes) {
  let handle
  try {
    handle = await fs.open(file, 'r')
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > maxBytes) return null
    return await handle.readFile('utf8')
  } catch {
    return null
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
}

async function isDirectory(fs, candidate) {
  try {
    return (await fs.stat(candidate)).isDirectory()
  } catch {
    return false
  }
}

/** Resolve a path to its canonical form (real casing, symlinks followed); keep it unchanged when it does not exist. */
async function canonical(fs, candidate) {
  try {
    return await fs.realpath(candidate)
  } catch {
    return path.resolve(candidate)
  }
}

/**
 * Resolve the first usable image among `names` inside one wallpaper folder.
 * The resolved real path must stay inside the folder (symlink escape check).
 * @returns {Promise<{ path: string, bytes: number, rev: string } | null>}
 */
export async function resolveImage(fs, realFolder, names, maxBytes) {
  const tried = new Set()
  for (const name of names) {
    if (typeof name !== 'string' || tried.has(name)) continue
    tried.add(name)
    const candidate = safeChildPath(realFolder, name)
    if (candidate === null || !IMAGE_EXTENSIONS.has(path.extname(candidate).toLowerCase())) continue
    let real
    let stat
    try {
      real = await fs.realpath(candidate)
      stat = await fs.stat(real)
    } catch {
      continue
    }
    if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) continue
    if (real !== realFolder && !real.startsWith(realFolder + path.sep)) continue
    return { path: real, bytes: stat.size, rev: revisionOf(real, stat) }
  }
  return null
}

async function resolveProjectFile(fs, realFolder, names, extensions, maxBytes = null) {
  for (const name of names) {
    if (typeof name !== 'string' || name.length === 0) continue
    const candidate = safeChildPath(realFolder, name)
    if (candidate === null || (extensions && !extensions.has(path.extname(candidate).toLowerCase()))) continue
    try {
      const real = await fs.realpath(candidate)
      const stat = await fs.stat(real)
      if (!stat.isFile() || stat.size === 0) continue
      if (maxBytes !== null && stat.size > maxBytes) continue
      if (real !== realFolder && !real.startsWith(realFolder + path.sep)) continue
      return { path: real, relative: path.relative(realFolder, real).split(path.sep).join('/'), bytes: stat.size, rev: revisionOf(real, stat) }
    } catch {
      continue
    }
  }
  return null
}

/** Resolve one wallpaper-project relative path for the read-only asset route. */
export async function resolveProjectAsset(fs, realFolder, relative) {
  const candidate = safeChildPath(realFolder, relative)
  if (candidate === null) return null
  try {
    const real = await fs.realpath(candidate)
    if (real !== realFolder && !real.startsWith(realFolder + path.sep)) return null
    const stat = await fs.stat(real)
    if (!stat.isFile()) return null
    return { path: real, bytes: stat.size, mtimeMs: stat.mtimeMs }
  } catch {
    return null
  }
}

/**
 * Find where this user's subscribed wallpapers are stored.
 *
 * Locations differ per user: the Steam root and the Wallpaper Engine install
 * live in the current user's registry, libraries can sit on any drive, and the
 * subscription list is per Steam account. Manual settings win over discovery.
 * @param {object} [options]
 * @returns {Promise<object>} discovery result (sources, subscription list, notes).
 */
export async function discoverSources({
  fs = nodeFs,
  platform = process.platform,
  settings = DEFAULT_SETTINGS,
  regQuery = null,
  driveLetters = 'CDEFGHIJKLMNOPQRSTUVWXYZ',
} = {}) {
  const empty = { supported: false, libraries: [], sources: [], weInstall: null, subscription: null, notes: ['unsupported-platform'] }
  if (platform !== 'win32') return empty

  const notes = []
  // Windows paths are case-insensitive: the registry, the common-path probe and
  // libraryfolders.vdf can name the same folder differently. Key every path by
  // its folded form so one folder is scanned once.
  const fold = value => (platform === 'win32' ? value.toLowerCase() : value)
  const addPath = (map, value) => {
    const resolved = path.resolve(value)
    const key = fold(resolved)
    if (!map.has(key)) map.set(key, resolved)
  }
  const roots = new Map()
  const weDirs = new Map()
  const libraries = new Map()
  const sources = new Map()
  const addSource = (kind, value) => {
    const resolved = path.resolve(value)
    const key = fold(resolved)
    if (!sources.has(key)) sources.set(key, { kind, path: resolved })
  }

  const manualSteam = typeof settings.steamPath === 'string' ? settings.steamPath.trim() : ''
  if (manualSteam) addPath(roots, manualSteam)

  if (typeof regQuery === 'function') {
    const [steamPath, wePath] = await Promise.all([
      Promise.resolve(regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath')).catch(() => null),
      Promise.resolve(regQuery('HKCU\\Software\\WallpaperEngine', 'installPath')).catch(() => null),
    ])
    if (typeof steamPath === 'string' && steamPath.trim()) addPath(roots, steamPath.trim())
    if (typeof wePath === 'string' && wePath.trim()) addPath(weDirs, path.dirname(wePath.trim()))
  }

  for (const letter of driveLetters) {
    for (const relative of COMMON_STEAM_DIRS) addPath(roots, path.join(`${letter}:\\`, relative))
  }

  const steamRoots = []
  for (const candidate of roots.values()) {
    const root = await canonical(fs, candidate)
    if (!(await isDirectory(fs, root))) continue
    if (!libraries.has(fold(root))) steamRoots.push(root)
    addPath(libraries, root)
    const vdf = await readSmallFile(fs, path.join(root, 'steamapps', 'libraryfolders.vdf'), MAX_VDF_BYTES)
    if (vdf === null) continue
    for (const library of parseLibraryFoldersVdf(vdf)) {
      const resolved = await canonical(fs, library)
      if (await isDirectory(fs, resolved)) addPath(libraries, resolved)
    }
  }
  if (libraries.size === 0) notes.push('no-steam-root')

  for (const library of libraries.values()) {
    const workshop = path.join(library, 'steamapps', 'workshop', 'content', APP_ID)
    if (await isDirectory(fs, workshop)) addSource('workshop', workshop)
    const weDir = path.join(library, 'steamapps', 'common', 'wallpaper_engine')
    if (await isDirectory(fs, weDir)) addPath(weDirs, weDir)
  }
  if (sources.size === 0) notes.push('no-workshop-dir')

  let weInstall = null
  for (const weDir of weDirs.values()) {
    if (!(await isDirectory(fs, weDir))) continue
    let version = null
    try {
      const parsed = JSON.parse(stripBom(await readSmallFile(fs, path.join(weDir, 'version.json'), 64 * 1024) ?? ''))
      if (isPlainObject(parsed) && typeof parsed.version === 'string') version = parsed.version
    } catch {
      version = null
    }
    if (weInstall === null || version !== null) weInstall = { path: weDir, version }
    const localCopies = path.join(weDir, 'projects', APP_ID)
    if (await isDirectory(fs, localCopies)) addSource('we-projects', localCopies)
  }
  if (weInstall === null) notes.push('we-not-installed')

  const extraFolders = Array.isArray(settings.extraFolders) ? settings.extraFolders : []
  for (const folder of extraFolders) {
    if (typeof folder !== 'string' || folder.trim().length === 0) continue
    const resolved = await canonical(fs, folder.trim())
    if (await isDirectory(fs, resolved)) addSource('extra', resolved)
    else notes.push('extra-folder-missing')
  }

  let subscription = null
  const seenSubscriptionFiles = new Set()
  for (const root of steamRoots) {
    let accounts
    try {
      accounts = await fs.readdir(path.join(root, 'userdata'), { withFileTypes: true })
    } catch {
      continue
    }
    for (const account of accounts) {
      if (!account.isDirectory()) continue
      const file = path.join(root, 'userdata', account.name, 'ugc', `${APP_ID}_subscriptions.vdf`)
      const fileKey = fold(file)
      if (seenSubscriptionFiles.has(fileKey)) continue
      seenSubscriptionFiles.add(fileKey)
      const parsed = parseSubscriptionsVdf(await readSmallFile(fs, file, MAX_VDF_BYTES) ?? '')
      if (parsed.entries.size === 0) continue
      if (subscription === null || parsed.timeLastUpdated > subscription.timeLastUpdated) {
        subscription = { path: file, timeLastUpdated: parsed.timeLastUpdated, entries: parsed.entries }
      }
    }
  }
  if (subscription === null) notes.push('subscription-list-missing')

  return {
    supported: true,
    libraries: [...libraries.values()],
    sources: [...sources.values()],
    weInstall,
    subscription,
    notes,
  }
}

async function readItem({ fs, source, id, subscribed }) {
  const folder = path.join(source.path, id)
  let realFolder
  try {
    realFolder = await fs.realpath(folder)
  } catch {
    return null
  }
  // Resolve project.json through the same realpath containment check as media:
  // a symlinked project file must not be able to read JSON outside the folder.
  const projectCandidate = safeChildPath(realFolder, 'project.json')
  if (projectCandidate === null) return null
  let realProject
  let projectStat
  try {
    realProject = await fs.realpath(projectCandidate)
    projectStat = await fs.stat(realProject)
  } catch {
    return null
  }
  if (!projectStat.isFile()) return null
  if (realProject !== realFolder && !realProject.startsWith(realFolder + path.sep)) return null
  const text = await readSmallFile(fs, realProject, MAX_PROJECT_BYTES)
  if (text === null) return null
  const project = parseProjectJson(text)
  if (project === null) return null
  const preview = await resolveImage(fs, realFolder, [project.preview, ...PREVIEW_FALLBACKS], MAX_PREVIEW_BYTES)
  if (preview === null) return null
  let background = preview
  if (project.type === 'image' && project.file) {
    const full = await resolveImage(fs, realFolder, [project.file], MAX_BACKGROUND_BYTES)
    if (full !== null) background = full
  }
  let media = null
  if (project.type === 'scene') {
    const pkg = await resolveProjectFile(fs, realFolder, ['scene.pkg'], new Set(['.pkg']), MAX_SCENE_BYTES)
    if (pkg !== null) media = { kind: 'scene', file: project.file || 'scene.json', bytes: pkg.bytes, rev: pkg.rev }
  } else if (project.type === 'video') {
    const video = await resolveProjectFile(fs, realFolder, [project.file], VIDEO_EXTENSIONS)
    if (video !== null) media = { kind: 'video', file: video.relative, bytes: video.bytes, rev: video.rev }
  } else if (project.type === 'web') {
    const web = await resolveProjectFile(fs, realFolder, [project.file, 'index.html'], new Set(['.html', '.htm']))
    if (web !== null) media = { kind: 'web', file: web.relative, bytes: web.bytes, rev: web.rev }
  } else if (project.type === 'image') {
    const image = await resolveProjectFile(fs, realFolder, [project.file, project.preview], IMAGE_EXTENSIONS, MAX_BACKGROUND_BYTES)
    if (image !== null) media = { kind: 'image', file: image.relative, bytes: image.bytes, rev: image.rev }
  }
  let contentVersion = null
  let webIssue = null
  if (project.type === 'scene' && media?.kind === 'scene') contentVersion = media.rev
  else if (project.type === 'web' && media?.kind === 'web') {
    try { contentVersion = await computeFolderVersion(fs, realFolder) } catch (error) { webIssue = webIssueOf(error); contentVersion = null }
  }
  return {
    id,
    title: project.title || id,
    type: project.type,
    tags: project.tags,
    rating: project.rating,
    description: project.description,
    workshopId: project.workshopId,
    schemeColor: project.schemeColor,
    subscribedAt: subscribed?.timeSubscribed ?? null,
    source: source.kind,
    sourcePath: folder,
    realFolder,
    contentVersion,
    webIssue,
    preview,
    background,
    media,
  }
}

/**
 * Scan every discovered source and return the usable wallpapers.
 *
 * A wallpaper is usable when its folder has a readable `project.json` and at
 * least one image to show. Workshop folders are limited to the subscription
 * list when one was found; folders that are not subscribed, disabled locally,
 * not downloaded yet or missing a preview are skipped and counted.
 * @param {{ fs?: typeof nodeFs, discovery: object }} options
 * @returns {Promise<{ items: object[], sourceReports: object[] }>}
 */
export async function scanLibrary({ fs = nodeFs, discovery }) {
  const items = new Map()
  const sourceReports = []
  if (!discovery || !discovery.supported) return { items: [], sourceReports }
  for (const source of discovery.sources) {
    const report = { kind: source.kind, path: source.path, found: 0, skipped: 0, error: null }
    sourceReports.push(report)
    let entries
    try {
      entries = await fs.readdir(source.path, { withFileTypes: true })
    } catch {
      report.error = 'unreadable'
      continue
    }
    const folders = entries.filter(entry => entry.isDirectory() && isValidId(entry.name))
    let candidates = folders
    if (source.kind === 'workshop' && discovery.subscription) {
      const subscribed = discovery.subscription.entries
      candidates = folders.filter(entry => subscribed.has(entry.name) && !subscribed.get(entry.name).disabled)
    }
    report.skipped = folders.length - candidates.length
    for (const entry of candidates) {
      if (items.size >= MAX_ITEMS) break
      if (items.has(entry.name)) continue
      const item = await readItem({ fs, source, id: entry.name, subscribed: discovery.subscription?.entries.get(entry.name) })
      if (item === null) {
        report.skipped += 1
        continue
      }
      items.set(item.id, item)
      report.found += 1
    }
  }
  return { items: [...items.values()], sourceReports }
}

/**
 * Strip Host-only file paths from a library item before it goes to the Client.
 * @param {object} item - item produced by `scanLibrary`.
 * @returns {object} JSON-safe public item.
 */
export function toPublicItem(item) {
  return {
    id: item.id,
    title: item.title,
    type: item.type,
    tags: item.tags,
    rating: item.rating,
    description: item.description,
    workshopId: item.workshopId,
    schemeColor: item.schemeColor,
    subscribedAt: item.subscribedAt,
    source: item.source,
    previewRev: item.preview.rev,
    previewBytes: item.preview.bytes,
    backgroundRev: item.background.rev,
    backgroundBytes: item.background.bytes,
    media: item.media ? { kind: item.media.kind, file: item.media.file, bytes: item.media.bytes, rev: item.media.rev } : null,
    webIssue: item.webIssue || null,
    trustRev: item.contentVersion || null,
  }
}
