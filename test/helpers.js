import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'

/** Write a file, creating parent directories. */
export async function writeFile(file, contents) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, contents)
}

/**
 * Create a throwaway Steam-shaped library with three subscribed wallpapers.
 * @returns {Promise<{ root: string, steam: string, workshop: string, ids: string[], stateFile: string }>}
 */
export async function makeLibrary() {
  // Resolve 8.3 / junction aliases up front. The Host canonicalizes paths
  // before serving them, and hosted Windows runners expose TEMP via RUNNER~1.
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wallpaper-svc-')))
  const steam = path.join(root, 'steam')
  const workshop = path.join(steam, 'steamapps', 'workshop', 'content', '431960')
  const ids = ['101', '102', '103']
  const lines = ['"subscribedfiles"', '{', '\t"appid"\t\t"431960"', '\t"time_last_updated"\t\t"10"']
  ids.forEach((id, index) => {
    lines.push(`\t"${index}"`, '\t{', `\t\t"publishedfileid"\t\t"${id}"`, `\t\t"time_subscribed"\t\t"${100 + index}"`, '\t\t"disabled_locally"\t\t"0"', '\t}')
  })
  lines.push('}')
  await writeFile(path.join(steam, 'userdata', '1', 'ugc', '431960_subscriptions.vdf'), lines.join('\n'))
  for (const id of ids) {
    await writeFile(path.join(workshop, id, 'project.json'), JSON.stringify({
      type: 'scene',
      file: 'scene.json',
      preview: 'preview.jpg',
      title: `Wallpaper ${id}`,
      contentrating: 'Everyone',
      tags: ['Anime'],
    }))
    await writeFile(path.join(workshop, id, 'preview.jpg'), `jpeg-${id}`)
    await writeFile(path.join(workshop, id, 'scene.pkg'), `scene-pkg-${id}`)
  }
  return { root, steam, workshop, ids, stateFile: path.join(root, 'state.json') }
}

/** A Host context stub that records the timers the service schedules. */
export function makeCtx() {
  const timers = []
  const ctx = {
    get(name) {
      if (name !== 'timer') return undefined
      return {
        timeout(callback, delay) {
          const entry = { callback, delay, cancelled: false }
          timers.push(entry)
          return () => { entry.cancelled = true }
        },
        interval() {
          return () => {}
        },
      }
    },
    effect(fn) {
      return fn()
    },
  }
  return { ctx, timers }
}

/** A response double that a file stream can be piped into. */
export function makeRes() {
  const res = new PassThrough()
  const chunks = []
  res.on('data', chunk => chunks.push(chunk))
  res.statusCode = null
  res.headers = {}
  res.headersSent = false
  res.writeHead = (status, headers) => {
    res.statusCode = status
    Object.assign(res.headers, headers)
    res.headersSent = true
    return res
  }
  res.setHeader = (name, value) => { res.headers[name] = value }
  res.body = () => Buffer.concat(chunks).toString('utf8')
  return res
}

/** A request double; `body` is written and ended before the handler runs. */
export function makeReq({ method = 'GET', url = '/', headers = {}, body = null } = {}) {
  const req = new PassThrough()
  req.method = method
  req.url = url
  req.headers = headers
  req.end(body === null ? '' : typeof body === 'string' ? body : JSON.stringify(body))
  return req
}

/** Wait until a piped response has finished. */
export function finished(res) {
  return new Promise(resolve => {
    if (res.writableFinished) {
      resolve()
      return
    }
    res.on('finish', resolve)
    res.on('close', resolve)
  })
}
