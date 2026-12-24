import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import {
  discoverSources,
  parseLibraryFoldersVdf,
  parseProjectJson,
  parseSchemeColor,
  parseSubscriptionsVdf,
  safeChildPath,
  scanLibrary,
  toPublicItem,
} from '../lib/library.js'

const tempRoots = []

async function tempDir() {
  // GitHub's Windows runner exposes TEMP through an 8.3 alias (RUNNER~1).
  // Keep fixture expectations canonical, matching the paths the Host returns.
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wallpaper-lib-')))
  tempRoots.push(root)
  return root
}

after(async () => {
  for (const root of tempRoots) await fs.rm(root, { recursive: true, force: true })
})

async function writeFile(file, contents) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, contents)
}

function project(overrides = {}) {
  return JSON.stringify({
    contentrating: 'Everyone',
    description: 'desc',
    file: 'scene.json',
    preview: 'preview.jpg',
    tags: ['Anime'],
    title: 'Title',
    type: 'scene',
    ...overrides,
  })
}

describe('parseSubscriptionsVdf', () => {
  it('reads ids, subscription times and the local-disable flag', () => {
    const text = [
      '"subscribedfiles"',
      '{',
      '\t"appid"\t\t"431960"',
      '\t"time_last_updated"\t"1796981014"',
      '\t"0"',
      '\t{',
      '\t\t"publishedfileid"\t\t"3776778760"',
      '\t\t"time_subscribed"\t\t"1785754582"',
      '\t\t"disabled_locally"\t\t"0"',
      '\t}',
      '\t"1"',
      '\t{',
      '\t\t"publishedfileid"\t\t"2078718537"',
      '\t\t"time_subscribed"\t\t"1785753924"',
      '\t\t"disabled_locally"\t\t"1"',
      '\t}',
      '}',
    ].join('\n')
    const parsed = parseSubscriptionsVdf(text)
    assert.equal(parsed.appId, '431960')
    assert.equal(parsed.timeLastUpdated, 1796981014)
    assert.equal(parsed.entries.size, 2)
    assert.deepEqual(parsed.entries.get('3776778760'), { timeSubscribed: 1785754582, disabled: false })
    assert.deepEqual(parsed.entries.get('2078718537'), { timeSubscribed: 1785753924, disabled: true })
  })

  it('tolerates reordered fields and missing optional values', () => {
    const text = '"publishedfileid"\t"1"\n"disabled_locally"\t"0"\n"time_subscribed"\t"5"\n"publishedfileid"\t"2"\n'
    const parsed = parseSubscriptionsVdf(text)
    assert.equal(parsed.entries.size, 2)
    assert.deepEqual(parsed.entries.get('1'), { timeSubscribed: 5, disabled: false })
    assert.deepEqual(parsed.entries.get('2'), { timeSubscribed: 0, disabled: false })
  })

  it('returns an empty result for junk', () => {
    assert.equal(parseSubscriptionsVdf('').entries.size, 0)
    assert.equal(parseSubscriptionsVdf(null).entries.size, 0)
    assert.equal(parseSubscriptionsVdf('"publishedfileid" "abc"').entries.size, 0)
  })
})

describe('parseLibraryFoldersVdf', () => {
  it('unescapes paths and keeps file order without duplicates', () => {
    const text = '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"F:\\\\Program Files (x86)\\\\Steam"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"D:\\\\SteamLibrary"\n\t}\n\t"2"\n\t{\n\t\t"path"\t\t"D:\\\\SteamLibrary"\n\t}\n}'
    assert.deepEqual(parseLibraryFoldersVdf(text), ['F:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary'])
    assert.deepEqual(parseLibraryFoldersVdf(undefined), [])
  })
})

describe('parseSchemeColor', () => {
  it('accepts float triplets and hex strings', () => {
    assert.equal(parseSchemeColor('0 1 1'), '#00ffff')
    assert.equal(parseSchemeColor('0.7529411764705882 0.7529411764705882 0.7529411764705882'), '#c0c0c0')
    assert.equal(parseSchemeColor('1 1 1'), '#ffffff')
    assert.equal(parseSchemeColor('#7A7574'), '#7a7574')
    assert.equal(parseSchemeColor('#abc'), '#aabbcc')
    assert.equal(parseSchemeColor('255 0 128'), '#ff0080')
  })

  it('rejects unusable values', () => {
    assert.equal(parseSchemeColor('0 0'), null)
    assert.equal(parseSchemeColor('a b c'), null)
    assert.equal(parseSchemeColor('-1 0 0'), null)
    assert.equal(parseSchemeColor(42), null)
    assert.equal(parseSchemeColor(null), null)
  })
})

describe('parseProjectJson', () => {
  it('normalizes the fields the plugin uses', () => {
    const parsed = parseProjectJson(`\uFEFF${project({
      title: '  Until   the earth becomes a lime ',
      contentrating: 'Mature',
      general: { properties: { schemecolor: { value: '0 1 1' } } },
      workshopid: '3776778760',
    })}`)
    assert.equal(parsed.type, 'scene')
    assert.equal(parsed.title, 'Until the earth becomes a lime')
    assert.equal(parsed.rating, 'Mature')
    assert.equal(parsed.schemeColor, '#00ffff')
    assert.equal(parsed.workshopId, '3776778760')
    assert.deepEqual(parsed.tags, ['Anime'])
  })

  it('falls back safely for unknown or missing fields', () => {
    const parsed = parseProjectJson('{"type":"Scene","contentrating":"Teen","tags":"x","workshopid":"12a"}')
    assert.equal(parsed.type, 'scene')
    assert.equal(parsed.rating, '')
    assert.deepEqual(parsed.tags, [])
    assert.equal(parsed.workshopId, null)
    assert.equal(parsed.schemeColor, null)
    assert.equal(parseProjectJson('{"type":"weird"}').type, 'unknown')
  })

  it('returns null for anything that is not a JSON object', () => {
    assert.equal(parseProjectJson('{ nope'), null)
    assert.equal(parseProjectJson('[1,2]'), null)
    assert.equal(parseProjectJson('"text"'), null)
  })
})

describe('safeChildPath', () => {
  it('accepts plain relative names and nested paths', () => {
    assert.equal(safeChildPath('C:\\wall', 'preview.jpg'), path.join('C:\\wall', 'preview.jpg'))
    assert.equal(safeChildPath('C:\\wall', 'pics/preview.png'), path.join('C:\\wall', 'pics', 'preview.png'))
  })

  it('rejects escapes, absolute paths and odd segments', () => {
    for (const candidate of ['../x.jpg', '..\\x.jpg', 'a/../../x.jpg', '/etc/passwd', 'C:\\x.jpg', '\\\\server\\share\\x.jpg', '', 'a//b.jpg', './x.jpg', 'C:x.jpg', 'a\u0000b']) {
      assert.equal(safeChildPath('C:\\wall', candidate), null, candidate)
    }
    assert.equal(safeChildPath('C:\\wall', null), null)
  })
})

describe('scanLibrary against a fixture library', () => {
  let root
  let steam
  let lib2
  let workshop
  let workshop2

  before(async () => {
    root = await tempDir()
    steam = path.join(root, 'steam')
    lib2 = path.join(root, 'lib2')
    workshop = path.join(steam, 'steamapps', 'workshop', 'content', '431960')
    workshop2 = path.join(lib2, 'steamapps', 'workshop', 'content', '431960')

    await writeFile(path.join(steam, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${steam.replace(/\\/g, '\\\\')}"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"${lib2.replace(/\\/g, '\\\\')}"\n\t}\n}`)

    const subscriptions = ['"subscribedfiles"', '{', '\t"appid"\t\t"431960"', '\t"time_last_updated"\t"100"']
    const ids = ['111', '222', '333', '444', '555', '666', '777', '888']
    ids.forEach((id, index) => {
      subscriptions.push(`\t"${index}"`, '\t{', `\t\t"publishedfileid"\t\t"${id}"`, `\t\t"time_subscribed"\t\t"${1000 + index}"`, `\t\t"disabled_locally"\t\t"${id === '777' ? 1 : 0}"`, '\t}')
    })
    subscriptions.push('}')
    await writeFile(path.join(steam, 'userdata', '1', 'ugc', '431960_subscriptions.vdf'), subscriptions.join('\n'))
    // An older account file must lose to the newer one above.
    await writeFile(path.join(steam, 'userdata', '2', 'ugc', '431960_subscriptions.vdf'), '"subscribedfiles"\n{\n\t"appid"\t\t"431960"\n\t"time_last_updated"\t"50"\n\t"0"\n\t{\n\t\t"publishedfileid"\t\t"999"\n\t\t"time_subscribed"\t\t"1"\n\t\t"disabled_locally"\t\t"0"\n\t}\n}')

    // 111: ordinary scene with a preview.
    await writeFile(path.join(workshop, '111', 'project.json'), project({ title: 'Scene one', workshopid: '111' }))
    await writeFile(path.join(workshop, '111', 'preview.jpg'), 'jpeg-111')
    await writeFile(path.join(workshop, '111', 'scene.pkg'), 'scene-pkg-111')
    // 222: video whose preview lives in a subfolder.
    await writeFile(path.join(workshop, '222', 'project.json'), project({ type: 'video', file: 'clip.mp4', preview: 'pics/preview.png', title: 'Video two' }))
    await writeFile(path.join(workshop, '222', 'pics', 'preview.png'), 'png-222')
    await writeFile(path.join(workshop, '222', 'clip.mp4'), 'mp4-222')
    // 333: image wallpaper with a full image and a preview.
    await writeFile(path.join(workshop, '333', 'project.json'), project({ type: 'image', file: 'wall.png', title: 'Image three' }))
    await writeFile(path.join(workshop, '333', 'preview.jpg'), 'jpeg-333')
    await writeFile(path.join(workshop, '333', 'wall.png'), 'png-333-full-image')
    // 444: subscribed but without any image: skipped.
    await writeFile(path.join(workshop, '444', 'project.json'), project({ preview: 'missing.jpg' }))
    // 555: preview field escapes the folder: rejected, then the fallback name is used.
    await writeFile(path.join(workshop, '555', 'project.json'), project({ preview: '../../secret.jpg', title: 'Escape five' }))
    await writeFile(path.join(workshop, '555', 'preview.gif'), 'gif-555')
    await writeFile(path.join(root, 'secret.jpg'), 'secret')
    // 666: subscribed but not downloaded.
    // 777: subscribed but disabled locally.
    await writeFile(path.join(workshop, '777', 'project.json'), project({ title: 'Disabled seven' }))
    await writeFile(path.join(workshop, '777', 'preview.jpg'), 'jpeg-777')
    // 888: only in the second library.
    await writeFile(path.join(workshop2, '888', 'project.json'), project({ type: 'web', file: 'index.html', title: 'Web eight', contentrating: 'Questionable' }))
    await writeFile(path.join(workshop2, '888', 'preview.jpg'), 'jpeg-888')
    await writeFile(path.join(workshop2, '888', 'index.html'), '<html></html>')
  })

  it('discovers both libraries and the newest subscription list', async () => {
    const discovery = await discoverSources({
      platform: 'win32',
      driveLetters: '',
      regQuery: async key => (key.includes('Valve') ? steam : null),
    })
    assert.equal(discovery.supported, true)
    assert.deepEqual(discovery.sources.map(source => source.path).sort(), [workshop, workshop2].sort())
    assert.equal(discovery.subscription.entries.size, 8)
    assert.equal(discovery.subscription.timeLastUpdated, 100)
    assert.deepEqual(discovery.notes, ['we-not-installed'])
  })

  it('lists only subscribed, downloaded, usable wallpapers', async () => {
    const discovery = await discoverSources({ platform: 'win32', driveLetters: '', regQuery: async () => steam })
    const { items, sourceReports } = await scanLibrary({ discovery })
    const byId = new Map(items.map(item => [item.id, item]))
    assert.deepEqual([...byId.keys()].sort(), ['111', '222', '333', '555', '888'])
    assert.equal(byId.get('111').title, 'Scene one')
    assert.equal(byId.get('111').subscribedAt, 1000)
    assert.equal(byId.get('222').preview.path, path.join(workshop, '222', 'pics', 'preview.png'))
    assert.equal(byId.get('333').background.path, path.join(workshop, '333', 'wall.png'))
    assert.equal(byId.get('555').preview.path, path.join(workshop, '555', 'preview.gif'))
    assert.equal(byId.get('888').rating, 'Questionable')
    assert.equal(byId.get('888').source, 'workshop')
    assert.equal(byId.get('111').media.kind, 'scene')
    assert.equal(byId.get('111').media.bytes, Buffer.byteLength('scene-pkg-111'))
    assert.equal(byId.get('222').media.kind, 'video')
    assert.equal(byId.get('222').media.file, 'clip.mp4')
    assert.equal(byId.get('333').media.kind, 'image')
    assert.equal(byId.get('555').media, null)
    assert.equal(byId.get('888').media.kind, 'web')

    const first = sourceReports.find(report => report.path === workshop)
    assert.equal(first.found, 4)
    assert.equal(first.skipped, 2)
    assert.equal(sourceReports.every(report => report.error === null), true)
  })

  it('never exposes host file paths to the Client', () => {
    const publicItem = toPublicItem({
      id: '1',
      title: 't',
      type: 'scene',
      tags: [],
      rating: '',
      description: '',
      workshopId: null,
      schemeColor: null,
      subscribedAt: null,
      source: 'workshop',
      sourcePath: 'C:\\x',
      preview: { path: 'C:\\x\\preview.jpg', bytes: 10, rev: 'abc' },
      background: { path: 'C:\\x\\preview.jpg', bytes: 10, rev: 'abc' },
      media: { kind: 'scene', file: 'scene.json', bytes: 2048, rev: 'm1' },
    })
    assert.equal('preview' in publicItem, false)
    assert.equal('background' in publicItem, false)
    assert.equal('sourcePath' in publicItem, false)
    assert.equal(publicItem.previewRev, 'abc')
    assert.deepEqual(publicItem.media, { kind: 'scene', file: 'scene.json', bytes: 2048, rev: 'm1' })
  })

  it('falls back to every folder when no subscription list exists', async () => {
    const discovery = {
      supported: true,
      sources: [{ kind: 'workshop', path: workshop }],
      subscription: null,
      notes: ['subscription-list-missing'],
    }
    const { items } = await scanLibrary({ discovery })
    assert.deepEqual(items.map(item => item.id).sort(), ['111', '222', '333', '555', '777'])
  })

  it('scans a folder named with different casing only once', { skip: process.platform !== 'win32' }, async () => {
    const discovery = await discoverSources({
      platform: 'win32',
      driveLetters: '',
      regQuery: async () => steam.toLowerCase(),
      settings: { steamPath: steam.toUpperCase(), extraFolders: [] },
    })
    assert.equal(discovery.sources.length, 2)
    assert.equal(new Set(discovery.sources.map(source => source.path.toLowerCase())).size, 2)
    const { sourceReports } = await scanLibrary({ discovery })
    assert.deepEqual(sourceReports.map(report => report.found).sort(), [1, 4])
  })

  it('reports unsupported platforms without touching the disk', async () => {
    const discovery = await discoverSources({ platform: 'darwin' })
    assert.equal(discovery.supported, false)
    assert.deepEqual(discovery.notes, ['unsupported-platform'])
    assert.deepEqual(await scanLibrary({ discovery }), { items: [], sourceReports: [] })
  })

  it('notes a missing manual folder and an unreadable source', async () => {
    const discovery = await discoverSources({
      platform: 'win32',
      driveLetters: '',
      regQuery: async () => null,
      settings: { steamPath: '', extraFolders: [path.join(root, 'nope')] },
    })
    assert.ok(discovery.notes.includes('no-steam-root'))
    assert.ok(discovery.notes.includes('extra-folder-missing'))
    const { sourceReports } = await scanLibrary({ discovery: { supported: true, sources: [{ kind: 'extra', path: path.join(root, 'nope') }], subscription: null } })
    assert.equal(sourceReports[0].error, 'unreadable')
  })
})
