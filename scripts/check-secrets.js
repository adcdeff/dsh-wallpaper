/**
 * Conservative secret scan for tracked project text.
 *
 * This is a guard against accidentally committing real tokens or keys, not a
 * general-purpose detector. Only the file path and rule name are reported so
 * a scan never echoes suspected secret material into logs.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const ignoredDirs = new Set(['.git', 'node_modules', 'coverage', 'dist', 'release'])
const textExtensions = new Set([
  '.js', '.mjs', '.cjs', '.json', '.md', '.yaml', '.yml', '.txt', '.svg', '.css', '.html', '.xml', '.toml', '.ps1', '.sh', '.cfg', '.ini',
])
const textNames = new Set(['.gitignore', '.gitattributes', '.npmrc', '.editorconfig', 'LICENSE'])
const rules = [
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})\b/g],
  ['OpenCode API key', /\boc_sk_[A-Za-z0-9_-]{16,}\b/g],
  ['API secret key', /\bsk-(?:proj-|live-|ant-)?[A-Za-z0-9_-]{24,}\b/g],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['private key block', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g],
  ['bearer credential', /\bBearer\s+[A-Za-z0-9._~+/=-]{24,}/g],
]

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (ignoredDirs.has(name)) continue
    const path = join(dir, name)
    const stat = statSync(path)
    if (stat.isDirectory()) walk(path, out)
    else if (textNames.has(name) || textExtensions.has(extname(name).toLowerCase())) out.push(path)
  }
  return out
}

let hits = 0
const files = walk(root).sort()
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  for (const [name, pattern] of rules) {
    pattern.lastIndex = 0
    if (pattern.test(text)) {
      console.error(`possible secret material in ${relative(root, file)} (${name})`)
      hits++
    }
  }
}

if (hits > 0) {
  console.error(`secret scan failed with ${hits} finding(s)`)
  process.exit(1)
}
console.log(`secret scan passed (${files.length} text files)`)
