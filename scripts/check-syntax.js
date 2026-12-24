/**
 * Dependency-free JavaScript syntax and JSON checks.
 *
 * `node --check` parses the ESM Host files and the browser-only Client module
 * without executing either. Every JSON file shipped in the repository is
 * parsed as well.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { spawnSync } from 'node:child_process'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const ignored = new Set(['.git', 'node_modules', 'coverage', 'dist', 'release'])

function walk(dir, predicate, out = []) {
  for (const name of readdirSync(dir)) {
    if (ignored.has(name)) continue
    const path = join(dir, name)
    const stat = statSync(path)
    if (stat.isDirectory()) walk(path, predicate, out)
    else if (predicate(name)) out.push(path)
  }
  return out
}

const scripts = walk(root, name => /\.(?:js|mjs|cjs)$/.test(name)).sort()
const jsonFiles = walk(root, name => name.endsWith('.json')).sort()
let failed = false

for (const file of scripts) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  if (result.status !== 0) {
    console.error(`syntax check failed: ${relative(root, file)}`)
    if (result.stderr) console.error(result.stderr.trim())
    if (result.stdout) console.error(result.stdout.trim())
    failed = true
  }
}

for (const file of jsonFiles) {
  try {
    JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    console.error(`invalid JSON: ${relative(root, file)}: ${error.message}`)
    failed = true
  }
}

if (failed) process.exit(1)
console.log(`syntax and JSON checks passed (${scripts.length} JavaScript files, ${jsonFiles.length} JSON files)`)
