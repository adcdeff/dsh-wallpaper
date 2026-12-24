import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { MAX_JSON_BYTES, injectLocalOnlyCsp, registerRoutes } from '../lib/routes.js'
import { finished, makeReq, makeRes } from './helpers.js'

const owner = { principal: { kind: 'owner' } }
const viewer = { principal: { kind: 'viewer' } }

let root
let imageFile
let textFile
let assetFile
let vendorFile
let webFile
const errors = []

const service = {
  status: () => ({ ok: true }),
  library: async () => ({ items: [] }),
  currentImage: rev => (rev === 'good' ? { path: imageFile, rev: 'good' } : null),
  previewImage: (id, rev) => (id === 'a b' && rev === 'p1' ? { path: imageFile, rev: 'p1' } : null),
  updateSettings: async patch => ({ echo: patch }),
  select: async id => {
    if (id === 'boom') throw new Error('unexpected')
    return { id }
  },
  updateWallpaperOptions: async (id, patch) => ({ id, patch }),
  updateTrust: async (id, capability, allowed) => ({ id, capability, allowed }),
  removeWallpapers: async ids => ({ removed: ids }),
  rotateNow: async () => ({ ok: true }),
  rescan: async () => ({ items: [] }),
  resolveAsset: async (id, relative) => (id === 'a b' && relative === 'scene.pkg' ? assetFile : null),
  webEntryCsp: () => false,
  vendorScript: () => vendorFile,
  recordError: error => errors.push(error),
}

function setup() {
  const registered = []
  const ctx = {
    webServer: {
      register(route) {
        registered.push(route)
        return () => registered.splice(registered.indexOf(route), 1)
      },
    },
    effect(fn) {
      return fn()
    },
  }
  registerRoutes(ctx, service)
  const find = routePath => registered.find(route => route.path === routePath)
  return { registered, find }
}

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wallpaper-routes-'))
  imageFile = path.join(root, 'preview.jpg')
  textFile = path.join(root, 'notes.txt')
  assetFile = path.join(root, 'scene.pkg')
  vendorFile = path.join(root, 'webwallgl.js')
  webFile = path.join(root, 'index.html')
  await fs.writeFile(imageFile, 'jpeg-bytes')
  await fs.writeFile(textFile, 'text')
  await fs.writeFile(assetFile, '0123456789')
  await fs.writeFile(vendorFile, 'window.WebWallGL = {}')
  await fs.writeFile(webFile, '<!doctype html><html><head><title>web</title></head><body>ok</body></html>')
})

after(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('registerRoutes', () => {
  it('registers every route behind the required authentication policy', () => {
    const { registered } = setup()
    assert.equal(registered.length, 15)
    assert.ok(registered.every(route => route.auth === 'required'))
    assert.deepEqual(
      registered.filter(route => route.kind === 'prefix').map(route => route.path),
      ['/dsh-wallpaper/preview', '/dsh-wallpaper/asset'],
    )
    assert.equal(registered.filter(route => route.kind === 'exact').length, 13)
  })

  it('refuses any peer that is not the owner', async () => {
    const { registered } = setup()
    for (const route of registered) {
      const res = makeRes()
      await route.handler(makeReq({ method: route.method, url: route.path }), res, viewer)
      assert.equal(res.statusCode, 403)
      assert.equal(JSON.parse(res.body()).error.code, 'forbidden')
    }
    const anonymous = makeRes()
    await registered[0].handler(makeReq(), anonymous, undefined)
    assert.equal(anonymous.statusCode, 403)
  })

  it('answers 405 with an Allow header for the wrong method', async () => {
    const { find } = setup()
    const res = makeRes()
    await find('/dsh-wallpaper/status').handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/status', body: {} }), res, owner)
    assert.equal(res.statusCode, 405)
    assert.equal(res.headers.Allow, 'GET')
    assert.equal(JSON.parse(res.body()).error.code, 'method-not-allowed')
  })

  it('serves status as no-store JSON', async () => {
    const { find } = setup()
    const res = makeRes()
    await find('/dsh-wallpaper/status').handler(makeReq({ url: '/dsh-wallpaper/status' }), res, owner)
    assert.equal(res.statusCode, 200)
    assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8')
    assert.equal(res.headers['Cache-Control'], 'no-store')
    assert.deepEqual(JSON.parse(res.body()), { ok: true })
  })

  it('validates JSON bodies', async () => {
    const { find } = setup()
    const route = find('/dsh-wallpaper/settings')
    const cases = [
      ['{ nope', 400, 'bad-request'],
      ['[1,2]', 400, 'bad-request'],
      ['"text"', 400, 'bad-request'],
      ['x'.repeat(MAX_JSON_BYTES + 1024), 413, 'payload-too-large'],
    ]
    for (const [body, status, code] of cases) {
      const res = makeRes()
      await route.handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/settings', body }), res, owner)
      assert.equal(res.statusCode, status)
      assert.equal(JSON.parse(res.body()).error.code, code)
    }
    const empty = makeRes()
    await route.handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/settings' }), empty, owner)
    assert.equal(empty.statusCode, 200)
    const ok = makeRes()
    await route.handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/settings', body: { paused: true } }), ok, owner)
    assert.deepEqual(JSON.parse(ok.body()), { echo: { paused: true } })

    const options = makeRes()
    const optionsRoute = find('/dsh-wallpaper/wallpaper-options')
    await optionsRoute.handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/wallpaper-options', body: { id: '101', patch: { blur: 8 } } }), options, owner)
    assert.deepEqual(JSON.parse(options.body()), { id: '101', patch: { blur: 8 } })

    const trust = makeRes()
    const trustRoute = find('/dsh-wallpaper/trust')
    await trustRoute.handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/trust', body: { id: '101', capability: 'scripts', allowed: true } }), trust, owner)
    assert.deepEqual(JSON.parse(trust.body()), { id: '101', capability: 'scripts', allowed: true })

    const removed = makeRes()
    const removeRoute = find('/dsh-wallpaper/remove')
    await removeRoute.handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/remove', body: { id: '101' } }), removed, owner)
    assert.deepEqual(JSON.parse(removed.body()), { removed: '101' })
    const removedMany = makeRes()
    await removeRoute.handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/remove', body: { ids: ['101', '102'] } }), removedMany, owner)
    assert.deepEqual(JSON.parse(removedMany.body()), { removed: ['101', '102'] })
  })

  it('streams the background image by revision with an immutable cache', async () => {
    const { find } = setup()
    const route = find('/dsh-wallpaper/image')

    const missing = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/image?rev=other' }), missing, owner)
    assert.equal(missing.statusCode, 404)

    const res = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/image?rev=good' }), res, owner)
    await finished(res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.headers['Content-Type'], 'image/jpeg')
    assert.equal(res.headers.ETag, '"good"')
    assert.equal(res.headers['Cache-Control'], 'private, max-age=31536000, immutable')
    assert.equal(res.headers['X-Content-Type-Options'], 'nosniff')
    assert.equal(res.body(), 'jpeg-bytes')

    const cached = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/image?rev=good', headers: { 'if-none-match': '"good"' } }), cached, owner)
    assert.equal(cached.statusCode, 304)
    assert.equal(cached.body(), '')
  })

  it('refuses a file whose type is not an image', async () => {
    const { find } = setup()
    const local = { ...service, currentImage: () => ({ path: textFile, rev: 't' }) }
    const registered = []
    registerRoutes({ webServer: { register: route => registered.push(route) }, effect: fn => fn() }, local)
    const res = makeRes()
    await registered.find(route => route.path === '/dsh-wallpaper/image').handler(makeReq({ url: '/dsh-wallpaper/image?rev=t' }), res, owner)
    assert.equal(res.statusCode, 404)
  })

  it('reads the wallpaper id from the preview prefix', async () => {
    const { find } = setup()
    const route = find('/dsh-wallpaper/preview')
    const res = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/preview/a%20b?rev=p1' }), res, owner)
    await finished(res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body(), 'jpeg-bytes')

    const unknown = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/preview/a%20b?rev=other' }), unknown, owner)
    assert.equal(unknown.statusCode, 404)

    const malformed = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/preview/%E0%A4%A' }), malformed, owner)
    assert.equal(malformed.statusCode, 400)
  })

  it('maps unexpected failures to 500 and records them', async () => {
    const { find } = setup()
    const before = errors.length
    const res = makeRes()
    await find('/dsh-wallpaper/select').handler(makeReq({ method: 'POST', url: '/dsh-wallpaper/select', body: { id: 'boom' } }), res, owner)
    assert.equal(res.statusCode, 500)
    assert.equal(JSON.parse(res.body()).error.code, 'internal-error')
    assert.equal(errors.length, before + 1)
  })

  it('serves wallpaper assets with byte ranges and rejects bad ranges', async () => {
    const { find } = setup()
    const route = find('/dsh-wallpaper/asset')

    const full = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/asset/a%20b/scene.pkg' }), full, owner)
    await finished(full)
    assert.equal(full.statusCode, 200)
    assert.equal(full.headers['Content-Type'], 'application/octet-stream')
    assert.equal(full.headers['Accept-Ranges'], 'bytes')
    assert.equal(full.headers['X-Content-Type-Options'], 'nosniff')
    assert.equal(full.body(), '0123456789')

    const partial = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/asset/a%20b/scene.pkg', headers: { range: 'bytes=2-5' } }), partial, owner)
    await finished(partial)
    assert.equal(partial.statusCode, 206)
    assert.equal(partial.headers['Content-Range'], 'bytes 2-5/10')
    assert.equal(partial.headers['Content-Length'], 4)
    assert.equal(partial.body(), '2345')

    const suffix = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/asset/a%20b/scene.pkg', headers: { range: 'bytes=-3' } }), suffix, owner)
    await finished(suffix)
    assert.equal(suffix.statusCode, 206)
    assert.equal(suffix.headers['Content-Range'], 'bytes 7-9/10')
    assert.equal(suffix.body(), '789')

    for (const range of ['bytes=99-200', 'bytes=5-2', 'bytes=', 'nonsense']) {
      const bad = makeRes()
      await route.handler(makeReq({ url: '/dsh-wallpaper/asset/a%20b/scene.pkg', headers: { range } }), bad, owner)
      assert.equal(bad.statusCode, 416, range)
      assert.equal(bad.headers['Content-Range'], 'bytes */10')
    }

    const missing = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/asset/other/scene.pkg' }), missing, owner)
    assert.equal(missing.statusCode, 404)

    const malformed = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/asset/%E0%A4%A/scene.pkg' }), malformed, owner)
    assert.equal(malformed.statusCode, 400)

    const bare = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/asset/onlyid' }), bare, owner)
    assert.equal(bare.statusCode, 404)
  })

  it('serves the bundled renderer script with immutable caching', async () => {
    const { find } = setup()
    const route = find('/dsh-wallpaper/vendor/webwallgl.js')
    const res = makeRes()
    await route.handler(makeReq({ url: '/dsh-wallpaper/vendor/webwallgl.js' }), res, owner)
    await finished(res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.headers['Content-Type'], 'text/javascript; charset=utf-8')
    assert.equal(res.headers['Cache-Control'], 'private, max-age=31536000, immutable')
    assert.equal(res.body(), 'window.WebWallGL = {}')
  })

  it('injects a local-only CSP only for restricted Web entry HTML', async () => {
    const page = '<!doctype html><html><head><title>x</title></head><body>ok</body></html>'
    const transformed = injectLocalOnlyCsp(page, 'http://127.0.0.1:4192')
    assert.match(transformed, /^<!doctype html><meta http-equiv="Content-Security-Policy"/)
    assert.match(transformed, /connect-src http:\/\/127\.0\.0\.1:4192/)
    assert.match(transformed, /default-src 'none'/)
    assert.match(injectLocalOnlyCsp('<p>x</p>', 'http://127.0.0.1:1'), /^<meta http-equiv="Content-Security-Policy"/)
    const { find } = setup()
    const local = { ...service, resolveAsset: async id => (id === 'web1' ? webFile : null), webDocumentPolicy: (id, relative) => (id === 'web1' && String(relative).endsWith('.html') ? 'html' : false) }
    const registered = []
    registerRoutes({ webServer: { register: route => registered.push(route) }, effect: fn => fn() }, local)
    const res = makeRes()
    await registered.find(route => route.path === '/dsh-wallpaper/asset').handler(makeReq({ url: '/dsh-wallpaper/asset/web1/index.html', headers: { host: '127.0.0.1:4192' } }), res, owner)
    assert.equal(res.statusCode, 200)
    assert.match(res.body(), /Content-Security-Policy/)
    assert.match(res.body(), /connect-src http:\/\/127\.0\.0\.1:4192/)
  })

  it('applies the policy to other restricted HTML/SVG documents and never skips it for Range requests', async () => {
    const local = {
      ...service,
      resolveAsset: async id => (id === 'web1' ? webFile : null),
      webDocumentPolicy: (id, relative) => {
        if (id !== 'web1') return false
        const ext = path.extname(String(relative)).toLowerCase()
        return ext === '.html' || ext === '.xhtml' ? 'html' : ext === '.svg' ? 'svg' : false
      },
    }
    const registered = []
    registerRoutes({ webServer: { register: route => registered.push(route) }, effect: fn => fn() }, local)
    const asset = registered.find(route => route.path === '/dsh-wallpaper/asset').handler
    for (const request of [
      { url: '/dsh-wallpaper/asset/web1/other.html' },
      { url: '/dsh-wallpaper/asset/web1/nested/child.xhtml' },
      { url: '/dsh-wallpaper/asset/web1/index.html', headers: { host: '127.0.0.1:4192', range: 'bytes=0-' } },
    ]) {
      const res = makeRes()
      await asset(makeReq(request), res, owner)
      await finished(res)
      assert.equal(res.statusCode, 200)
      assert.match(res.headers['Content-Security-Policy'], /default-src 'none'/)
      assert.match(res.body(), /<meta http-equiv="Content-Security-Policy"/)
    }
    const svg = makeRes()
    await asset(makeReq({ url: '/dsh-wallpaper/asset/web1/icon.svg' }), svg, owner)
    await finished(svg)
    assert.equal(svg.statusCode, 200)
    assert.equal(svg.headers['Content-Type'], 'image/svg+xml')
    assert.match(svg.headers['Content-Security-Policy'], /default-src 'none'/)
  })
})
