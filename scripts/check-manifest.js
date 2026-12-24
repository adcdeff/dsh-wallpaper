/**
 * Dependency-free release-manifest validation for dsh-wallpaper.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const errors = []
const expect = (condition, message) => {
  if (!condition) errors.push(message)
}
const inside = path => {
  const absolute = resolve(root, path)
  return absolute === root || absolute.startsWith(root + sep)
}
const exists = path => {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}
const readJson = path => JSON.parse(readFileSync(path, 'utf8'))

let manifest
try {
  manifest = readJson(join(root, 'package.json'))
} catch (error) {
  console.error(`cannot read package.json: ${error.message}`)
  process.exit(1)
}

expect(manifest.name === 'dsh-wallpaper', 'package name must be dsh-wallpaper')
expect(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version), 'version must be SemVer')
expect(manifest.type === 'module', 'package must be an ESM package')
expect(manifest.private === true, 'package must remain private; releases are distributed via GitHub')
expect(manifest.license === 'MIT', 'license must be MIT')
expect(Array.isArray(manifest.keywords) && manifest.keywords.includes('dsh-plugin'), 'keywords must identify a dsh-plugin')
expect(manifest.dependencies === undefined && manifest.optionalDependencies === undefined, 'runtime npm dependencies are not expected')
expect(manifest.engines?.node === '>=22', 'engines.node must be >=22')
expect(manifest.engines?.dsh === '^0.4.0-alpha.1', 'engines.dsh must target the verified DSH 0.4 prerelease line')

const bundlePatch = manifest.dsh?.bundle?.patch
expect(typeof bundlePatch === 'string' && bundlePatch.startsWith('./'), 'dsh.bundle.patch must be a relative path')
if (typeof bundlePatch === 'string') {
  const patchPath = resolve(root, bundlePatch)
  expect(inside(bundlePatch) && exists(patchPath), 'dsh.bundle.patch must exist inside the package')
  if (exists(patchPath)) {
    const patch = readFileSync(patchPath, 'utf8').replace(/\r\n/g, '\n')
    expect(/\bid:\s*dsh-wallpaper\b/.test(patch), 'bundle patch must insert id dsh-wallpaper')
    expect(/\bname:\s*dsh-wallpaper\b/.test(patch), 'bundle patch must reference package dsh-wallpaper')
  }
}

expect(manifest.dsh?.client?.platform === 'web', 'dsh.client.platform must be web')
expect(manifest.dsh?.client?.immediately === true, 'dsh.client.immediately should be true')
for (const dependency of [
  '@deepseek-ai/dsh-client-ui-theme',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-client-ui-workspace',
]) {
  expect(manifest.dsh?.client?.inject?.includes(dependency), `dsh.client.inject must include ${dependency}`)
}

const requiredExports = ['.', './client', './locale/*.json', './icon', './package.json']
expect(manifest.exports && Object.keys(manifest.exports).length >= requiredExports.length, 'exports must expose runtime and metadata resources')
for (const key of requiredExports) {
  const target = manifest.exports?.[key]
  expect(typeof target === 'string' && target.startsWith('./'), `exports["${key}"] must be a relative target`)
  if (typeof target !== 'string') continue
  expect(inside(target), `exports["${key}"] must stay inside the package`)
  if (key === './locale/*.json') {
    const localeDir = join(root, 'locale')
    expect(exists(localeDir), 'locale directory must exist')
    if (exists(localeDir)) {
      const files = readdirSync(localeDir).filter(name => name.endsWith('.json'))
      expect(files.includes('en.json') && files.includes('zh.json'), 'locale must include en.json and zh.json')
    }
  } else {
    expect(exists(resolve(root, target)), `exports["${key}"] target does not exist: ${target}`)
  }
}

for (const entry of ['index.js', 'lib', 'client.js', 'cordis.patch.yml', 'vendor', 'locale/*.json', 'docs', 'icon.svg', 'README.md', 'README.en.md', 'README.zh.md', 'LICENSE', 'CHANGELOG.md']) {
  expect(manifest.files?.includes(entry), `package files must include ${entry}`)
}
for (const entry of manifest.files ?? []) {
  if (entry.includes('*')) {
    if (entry === 'locale/*.json') {
      const dir = join(root, 'locale')
      expect(exists(dir) && readdirSync(dir).some(name => name.endsWith('.json')), 'locale glob must match files')
    } else {
      errors.push(`unsupported files glob requires manual validation: ${entry}`)
    }
  } else {
    const target = resolve(root, entry)
    expect(inside(entry) && exists(target), `files entry does not exist or escapes the package: ${entry}`)
  }
}

const zh = readJson(join(root, 'locale', 'zh.json')).meta
const en = readJson(join(root, 'locale', 'en.json')).meta
expect(/[\u3400-\u9fff]/.test(manifest.description ?? ''), 'default package description should be Chinese')
for (const [locale, meta, title, limit] of [['zh', zh, '壁纸', 600], ['en', en, 'Wallpaper', 700]]) {
  expect(meta?.title === title, `locale/${locale}.json title must be ${title}`)
  expect(typeof meta?.description === 'string' && meta.description.length > 80, `locale/${locale}.json description is too short`)
  expect(typeof meta?.description === 'string' && meta.description.length <= limit, `locale/${locale}.json description exceeds ${limit} characters`)
  expect(!/[<>]/.test(meta?.description ?? '') && !/https?:\/\//.test(meta?.description ?? ''), `locale/${locale}.json description must be plain text without markup or links`)
  if (meta?.detail !== undefined) {
    expect(typeof meta.detail === 'string' && !meta.detail.includes('..') && /\.(?:md|markdown)$/.test(meta.detail), `locale/${locale}.json detail must be a safe Markdown path`)
    expect(exists(resolve(root, meta.detail)), `locale/${locale}.json detail target must exist`)
  }
}
expect(/[\u3400-\u9fff]/.test(zh?.description ?? ''), 'Chinese metadata description must contain Chinese text')

const icon = join(root, 'icon.svg')
expect(exists(icon) && statSync(icon).size <= 256 * 1024, 'icon.svg must exist and be at most 256 KiB')
if (exists(icon)) expect(readFileSync(icon, 'utf8').includes('<svg'), 'icon.svg must be SVG')

if (errors.length > 0) {
  console.error(`manifest checks failed for ${relative(process.cwd(), root) || '.'}:`)
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}
console.log(`manifest checks passed (${manifest.name}@${manifest.version}, DSH ${manifest.engines.dsh})`)
