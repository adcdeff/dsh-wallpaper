/**
 * dsh-wallpaper — same-origin Host routes.
 *
 * Every route is registered with DSH's `required` authentication policy and
 * additionally refuses any Peer that is not the profile owner, so the routes
 * stay unavailable to read-only viewers. The handlers never accept a file
 * path: images are addressed by wallpaper id and revision, and the service
 * resolves them from its own scan.
 */
import { createReadStream } from 'node:fs'
import * as nodeFs from 'node:fs/promises'
import path from 'node:path'

export const MAX_JSON_BYTES = 512 * 1024
const MAX_TRANSFORMED_WEB_BYTES = 8 * 1024 * 1024
const IMMUTABLE_CACHE = 'private, max-age=31536000, immutable'
/**
 * Prefix routes are declared WITHOUT a trailing slash: the DSH web server
 * matches `p` and `p/<anything>` from a slash-free prefix string.
 */
const PREVIEW_PREFIX = '/dsh-wallpaper/preview'
const ASSET_PREFIX = '/dsh-wallpaper/asset'
const CONTENT_TYPES = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
})
const ASSET_CONTENT_TYPES = Object.freeze({
  ...CONTENT_TYPES,
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
  '.pkg': 'application/octet-stream',
  '.tex': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
})

/** An error that maps to a stable HTTP status and code. */
export class HttpError extends Error {
  /**
   * @param {number} status - HTTP status.
   * @param {string} code - stable error code.
   * @param {string} message - human-readable detail.
   */
  constructor(status, code, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

function isOwnerPeer(peer) {
  return peer !== null
    && typeof peer === 'object'
    && peer.principal !== null
    && typeof peer.principal === 'object'
    && peer.principal.kind === 'owner'
}

/**
 * Write a JSON response.
 * @param {import('node:http').ServerResponse} res - response.
 * @param {number} status - HTTP status.
 * @param {unknown} body - JSON-serializable body.
 */
export function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

/**
 * Write a JSON error envelope.
 * @param {import('node:http').ServerResponse} res - response.
 * @param {number} status - HTTP status.
 * @param {string} code - stable error code.
 * @param {string} message - human-readable detail.
 */
export function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code, message } })
}

/**
 * Read and parse a small JSON object body.
 * @param {import('node:http').IncomingMessage} req - request.
 * @returns {Promise<Record<string, unknown>>} the parsed object (`{}` for an empty body).
 * @throws {HttpError} on an oversized, malformed or non-object body.
 */
export function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    let tooLarge = false
    const fail = error => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', chunk => {
      if (tooLarge) return
      size += chunk.length
      if (size > MAX_JSON_BYTES) {
        tooLarge = true
        chunks.length = 0
        fail(new HttpError(413, 'payload-too-large', 'Request body is too large'))
        // Keep the stream alive long enough for the 413 response to reach the
        // client. Destroying the request here resets the socket instead.
        if (typeof req.resume === 'function') req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      if (size === 0) {
        settled = true
        resolve({})
        return
      }
      let parsed
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        fail(new HttpError(400, 'bad-request', 'Body must be valid JSON'))
        return
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        fail(new HttpError(400, 'bad-request', 'Body must be a JSON object'))
        return
      }
      settled = true
      resolve(parsed)
    })
    req.on('error', () => fail(new HttpError(400, 'bad-request', 'Request failed')))
  })
}

/** Restrictive CSP for an authorized Web wallpaper that has not been granted network access. */
export function localOnlyWebCsp(origin) {
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' blob: data: ${origin}`,
    `style-src 'unsafe-inline' blob: data: ${origin}`,
    `img-src blob: data: ${origin}`,
    `media-src blob: data: ${origin}`,
    `font-src blob: data: ${origin}`,
    `connect-src ${origin}`,
    `worker-src blob: ${origin}`,
    `frame-src blob: data: ${origin}`,
    `base-uri ${origin}`,
    "object-src 'none'",
    "form-action 'none'",
  ].join('; ')
}

/**
 * Locate a position before any author markup but after a leading BOM,
 * comments, optional whitespace and a real doctype. A meta token emitted here
 * is processed into the parser-created document head before author elements
 * can enter raw-text or inert contexts such as script, noscript or template.
 * Returns the insertion index and whether an explicit head was observed
 * (kept in the shape for compatibility; insertion deliberately never relies
 * on author-controlled `<head>` placement).
 */
export function cspInsertionIndex(html) {
  const source = String(html ?? '')
  let i = source.charCodeAt(0) === 0xFEFF ? 1 : 0
  const skipSpace = () => {
    while (i < source.length && /[\t\n\f\r ]/.test(source[i])) i += 1
  }
  skipSpace()
  while (source.startsWith('<!--', i)) {
    const end = source.indexOf('-->', i + 4)
    if (end < 0) return { index: i, hasHead: false }
    i = end + 3
    skipSpace()
  }
  if (/^<!doctype(?=[\t\n\f\r >])/i.test(source.slice(i, i + 10))) {
    let quote = ''
    let end = i + 2
    for (; end < source.length; end++) {
      const ch = source[end]
      if (quote) { if (ch === quote) quote = '' }
      else if (ch === '"' || ch === "'") quote = ch
      else if (ch === '>') break
    }
    if (end < source.length) i = end + 1
  }
  return { index: i, hasHead: false }
}

/** Insert the local-only CSP before any author-controlled document markup. */
export function injectLocalOnlyCsp(html, origin) {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${localOnlyWebCsp(origin).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`
  const spot = cspInsertionIndex(html)
  return html.slice(0, spot.index) + meta + html.slice(spot.index)
}

function requestOrigin(req) {
  const rawHost = String(req.headers?.host ?? '127.0.0.1').trim()
  const host = /^[A-Za-z0-9.\-:\[\]]+$/.test(rawHost) ? rawHost : '127.0.0.1'
  return `${req.socket?.encrypted ? 'https' : 'http'}://${host}`
}

/**
 * Stream one image file with an immutable cache policy.
 * @param {import('node:http').IncomingMessage} req - request.
 * @param {import('node:http').ServerResponse} res - response.
 * @param {{ path: string, rev: string }} image - resolved image.
 * @throws {HttpError} when the file is gone or has an unsupported type.
 */
export async function sendImage(req, res, image) {
  const contentType = CONTENT_TYPES[path.extname(image.path).toLowerCase()]
  if (!contentType) throw new HttpError(404, 'not-found', 'Unsupported image type')
  const etag = `"${image.rev}"`
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': IMMUTABLE_CACHE })
    res.end()
    return
  }
  let stat
  try {
    stat = await nodeFs.stat(image.path)
  } catch {
    throw new HttpError(404, 'not-found', 'The image is no longer on disk')
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    ETag: etag,
    'Cache-Control': IMMUTABLE_CACHE,
    'X-Content-Type-Options': 'nosniff',
  })
  const stream = createReadStream(image.path)
  res.on('close', () => {
    if (!res.writableFinished) stream.destroy()
  })
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

/**
 * Stream a real wallpaper asset, including byte-range support for video and
 * the scene renderer. Paths never come from the request: the service resolves
 * them from the scanned wallpaper folder and checks symlink containment.
 */
export async function sendAsset(req, res, filePath, cacheControl = 'private, no-cache') {
  const contentType = ASSET_CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
  let stat
  try {
    stat = await nodeFs.stat(filePath)
  } catch {
    throw new HttpError(404, 'not-found', 'The wallpaper file is no longer on disk')
  }
  if (!stat.isFile()) throw new HttpError(404, 'not-found', 'Not a file')
  const size = stat.size
  const range = typeof req.headers?.range === 'string' ? req.headers.range.trim() : ''
  let start = 0
  let end = size - 1
  let status = 200
  if (range.length > 0) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (match === null || (match[1] === '' && match[2] === '')) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes' })
      res.end()
      return
    }
    if (match[1] === '') {
      const suffix = Number(match[2])
      start = Math.max(0, size - suffix)
    } else {
      start = Number(match[1])
      if (match[2] !== '') end = Math.min(size - 1, Number(match[2]))
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes' })
      res.end()
      return
    }
    status = 206
  }
  const headers = {
    'Content-Type': contentType,
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  }
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  res.writeHead(status, headers)
  if (size === 0) { res.end(); return }
  const stream = createReadStream(filePath, { start, end })
  res.on('close', () => {
    if (!res.writableFinished) stream.destroy()
  })
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

/**
 * Build the route table for one service instance.
 * @param {object} service - the Host wallpaper service.
 * @returns {Array<object>} route descriptors.
 */
export function createRoutes(service) {
  return [
    {
      method: 'GET',
      path: '/dsh-wallpaper/health',
      handler: async (req, res) => {
        if (typeof service.health === 'function') { sendJson(res, 200, await service.health()); return }
        sendJson(res, 200, { ready: true, supported: process.platform === 'win32', storage: { loadError: null, quarantined: null, retryable: false }, scannedAt: 0 })
      },
    },
    {
      method: 'POST',
      path: '/dsh-wallpaper/storage-retry',
      handler: async (req, res) => {
        await readJsonBody(req)
        if (typeof service.retryStorage !== 'function') throw new HttpError(404, 'not-found', 'Storage retry is unavailable')
        sendJson(res, 200, await service.retryStorage())
      },
    },
    {
      method: 'GET',
      path: '/dsh-wallpaper/status',
      handler: (req, res) => sendJson(res, 200, service.status()),
    },
    {
      method: 'GET',
      path: '/dsh-wallpaper/library',
      handler: async (req, res) => sendJson(res, 200, await service.library()),
    },
    {
      method: 'GET',
      path: '/dsh-wallpaper/image',
      handler: async (req, res, url) => {
        let image = service.currentImage(url.searchParams.get('rev'))
        if (image === null) throw new HttpError(404, 'not-found', 'No such background revision')
        if (typeof service.resolveCurrentImage === 'function') {
          const path = await service.resolveCurrentImage(image)
          if (!path) throw new HttpError(404, 'not-found', 'No such background revision')
          image = { ...image, path }
        }
        await sendImage(req, res, image)
      },
    },
    {
      method: 'GET',
      path: PREVIEW_PREFIX,
      prefix: true,
      handler: async (req, res, url) => {
        const rest = url.pathname.slice(PREVIEW_PREFIX.length)
        let id
        try {
          id = decodeURIComponent(rest.startsWith('/') ? rest.slice(1) : rest)
        } catch {
          throw new HttpError(400, 'bad-request', 'Malformed wallpaper id')
        }
        let image = service.previewImage(id, url.searchParams.get('rev'))
        if (image === null) throw new HttpError(404, 'not-found', 'No such preview')
        if (typeof service.resolvePreviewImage === 'function') {
          const path = await service.resolvePreviewImage(id, image)
          if (!path) throw new HttpError(404, 'not-found', 'No such preview')
          image = { ...image, path }
        }
        await sendImage(req, res, image)
      },
    },
    {
      method: 'POST',
      path: '/dsh-wallpaper/settings',
      handler: async (req, res) => sendJson(res, 200, await service.updateSettings(await readJsonBody(req))),
    },
    {
      method: 'POST',
      path: '/dsh-wallpaper/select',
      handler: async (req, res) => {
        const body = await readJsonBody(req)
        sendJson(res, 200, await service.select(body.id))
      },
    },
    {
      method: 'POST',
      path: '/dsh-wallpaper/wallpaper-options',
      handler: async (req, res) => {
        const body = await readJsonBody(req)
        sendJson(res, 200, await service.updateWallpaperOptions(body.id, body.patch))
      },
    },
    {
      method: 'POST',
      path: '/dsh-wallpaper/trust',
      handler: async (req, res) => {
        const body = await readJsonBody(req)
        sendJson(res, 200, await service.updateTrust(body.id, body.capability, body.allowed, body.expectedRev))
      },
    },
    {
      method: 'POST',
      path: '/dsh-wallpaper/remove',
      handler: async (req, res) => {
        const body = await readJsonBody(req)
        const ids = Array.isArray(body.ids) ? body.ids : body.id
        sendJson(res, 200, await service.removeWallpapers(ids))
      },
    },
    {
      method: 'POST',
      path: '/dsh-wallpaper/rotate',
      handler: async (req, res) => {
        await readJsonBody(req)
        sendJson(res, 200, await service.rotateNow())
      },
    },
    {
      method: 'POST',
      path: '/dsh-wallpaper/rescan',
      handler: async (req, res) => {
        await readJsonBody(req)
        sendJson(res, 200, await service.rescan())
      },
    },
    {
      method: 'GET',
      path: '/dsh-wallpaper/vendor/webwallgl.js',
      handler: async (req, res) => {
        const file = service.vendorScript()
        if (!file) throw new HttpError(404, 'not-found', 'Renderer asset is missing')
        await sendAsset(req, res, file, IMMUTABLE_CACHE)
      },
    },
    {
      method: 'GET',
      path: ASSET_PREFIX,
      prefix: true,
      handler: async (req, res, url) => {
        const rest = url.pathname.slice(ASSET_PREFIX.length)
        const parts = (rest.startsWith('/') ? rest.slice(1) : rest).split('/')
        if (parts.length < 2 || parts.some(part => part.length === 0)) throw new HttpError(404, 'not-found', 'No such asset')
        let id
        let relative
        try {
          id = decodeURIComponent(parts[0])
          relative = parts.slice(1).map(decodeURIComponent).join('/')
        } catch {
          throw new HttpError(400, 'bad-request', 'Malformed asset path')
        }
        const asset = await service.resolveAsset(id, relative)
        if (asset === null) throw new HttpError(404, 'not-found', 'No such wallpaper asset')
        const documentPolicy = typeof service.webDocumentPolicy === 'function' ? service.webDocumentPolicy(id, relative, asset) : null
        if (documentPolicy === 'blocked') throw new HttpError(403, 'scripts-not-authorized', 'Web scripts are not authorized for this wallpaper')
        if (documentPolicy === 'html' || documentPolicy === 'svg') {
          let content
          try {
            const stat = await nodeFs.stat(asset)
            if (stat.size > MAX_TRANSFORMED_WEB_BYTES) throw new HttpError(413, 'asset-too-large', 'The web wallpaper document is too large')
            content = await nodeFs.readFile(asset, documentPolicy === 'html' ? 'utf8' : undefined)
          } catch (error) {
            if (error instanceof HttpError) throw error
            throw new HttpError(404, 'not-found', 'The web wallpaper document is unavailable')
          }
          const origin = requestOrigin(req)
          if (documentPolicy === 'html') sendDocument(res, 'text/html; charset=utf-8', Buffer.from(injectLocalOnlyCsp(content, origin), 'utf8'), origin)
          else sendDocument(res, 'image/svg+xml', content, origin)
          return
        }
        await sendAsset(req, res, asset)
      },
    },
  ]
}

function sendDocument(res, type, payload, origin) {
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': payload.length,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': localOnlyWebCsp(origin),
  })
  res.end(payload)
}

/**
 * Register every route on the DSH web server for the lifetime of the plugin.
 * @param {object} ctx - Host plugin context.
 * @param {object} service - the Host wallpaper service.
 */
export function registerRoutes(ctx, service) {
  if (typeof ctx.webServer?.register !== 'function') throw new Error('dsh-wallpaper: webServer service is unavailable')
  for (const route of createRoutes(service)) {
    ctx.effect(() => ctx.webServer.register({
      kind: route.prefix ? 'prefix' : 'exact',
      path: route.path,
      auth: 'required',
      handler: async (req, res, peer) => {
        try {
          if (!isOwnerPeer(peer)) {
            sendError(res, 403, 'forbidden', 'Owner access is required')
            return
          }
          if (String(req.method ?? '').toUpperCase() !== route.method) {
            res.setHeader('Allow', route.method)
            sendError(res, 405, 'method-not-allowed', `Use ${route.method}`)
            return
          }
          const exemptReadiness = route.path === '/dsh-wallpaper/health' || route.path === '/dsh-wallpaper/storage-retry'
          if (!exemptReadiness && typeof service.ensureReady === 'function') await service.ensureReady()
          const url = new URL(req.url ?? '/', 'http://localhost')
          await route.handler(req, res, url)
        } catch (error) {
          if (error instanceof HttpError) {
            if (!res.headersSent) sendError(res, error.status, error.code, error.message)
            else res.destroy()
            return
          }
          service.recordError(error)
          if (!res.headersSent) sendError(res, 500, 'internal-error', 'Internal error')
          else res.destroy()
        }
      },
    }), `dsh-wallpaper: ${route.method} ${route.path}`)
  }
}
