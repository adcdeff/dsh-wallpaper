import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const text = path => readFileSync(join(root, path), 'utf8')
const json = path => JSON.parse(text(path))
let manifest

before(() => {
  manifest = json('package.json')
})

describe('public release metadata', () => {
  it('uses dsh-wallpaper consistently as package name, repository name and plugin identifier', async () => {
    assert.equal(manifest.name, 'dsh-wallpaper')
    assert.equal(manifest.repository.url, 'git+https://github.com/adcdeff/dsh-wallpaper.git')
    assert.equal(manifest.bugs.url, 'https://github.com/adcdeff/dsh-wallpaper/issues')
    assert.equal(manifest.homepage, 'https://github.com/adcdeff/dsh-wallpaper#readme')

    const patch = text('cordis.patch.yml')
    assert.match(patch, /^\s*- insert:\s*$/m)
    assert.match(patch, /^\s*- id: dsh-wallpaper\s*$/m)
    assert.match(patch, /^\s+name: dsh-wallpaper\s*$/m)

    const host = text('index.js')
    assert.match(host, /^export const name = 'dsh-wallpaper'$/m)
    assert.match(host, /\[dsh-wallpaper\]/)

    const client = text('client.js')
    assert.match(client, /^\s+id: 'dsh-wallpaper',$/m)
    assert.match(client, /^\s+const NS = 'dsh-wallpaper'$/m)
    assert.match(client, /^\s+const PANEL_ID = 'dsh-wallpaper'$/m)
    const routes = /const ROUTES = Object\.freeze\(\{([\s\S]*?)\n\s*\}\)/.exec(client)?.[1] ?? ''
    const prefixes = [...routes.matchAll(/:\s*'([^']+)'/g)].map(match => match[1])
    assert.equal(prefixes.length, 13)
    assert.ok(prefixes.every(route => route.startsWith('/dsh-wallpaper/')), 'every client route must use the dsh-wallpaper prefix')

    const { name } = (await import('../index.js'))
    assert.equal(name, 'dsh-wallpaper')
  })

  it('ships a complete, dependency-free DSH bundle manifest for the verified runtime', () => {
    assert.equal(manifest.version, '0.13.5')
    assert.equal(manifest.private, true)
    assert.equal(manifest.type, 'module')
    assert.equal(manifest.license, 'MIT')
    assert.equal(manifest.dependencies, undefined)
    assert.equal(manifest.optionalDependencies, undefined)
    assert.equal(manifest.peerDependencies, undefined)
    assert.equal(manifest.engines.node, '>=22')
    assert.equal(manifest.engines.dsh, '^0.4.0-alpha.1')
    assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
    assert.equal(manifest.dsh.client.platform, 'web')
    assert.equal(manifest.dsh.client.immediately, true)
    assert.deepEqual(manifest.dsh.client.inject, [
      '@deepseek-ai/dsh-client-ui-theme',
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-workspace',
    ])
    assert.equal(manifest.exports['.'], './index.js')
    assert.equal(manifest.exports['./client'], './client.js')
    assert.equal(manifest.exports['./locale/*.json'], './locale/*.json')
    assert.equal(manifest.exports['./icon'], './icon.svg')
    assert.equal(manifest.exports['./package.json'], './package.json')

    for (const entry of ['index.js', 'lib', 'client.js', 'cordis.patch.yml', 'vendor', 'locale/*.json', 'docs', 'icon.svg', 'README.md', 'README.en.md', 'README.zh.md', 'LICENSE', 'CHANGELOG.md']) {
      assert.ok(manifest.files.includes(entry), `package files must include ${entry}`)
    }
    assert.equal(statSync(join(root, 'icon.svg')).size <= 256 * 1024, true)
    assert.match(text('vendor/WebWallGL-LICENSE-MIT.txt'), /^MIT License/)
    assert.match(text('.github/workflows/ci.yml'), /runs-on: windows-latest/)
    assert.match(text('.github/workflows/ci.yml'), /node: \[22, 24\]/)
    assert.equal(text('LICENSE').includes('Copyright (c) 2026 dsh-wallpaper contributors'), true)
  })

  it('keeps public metadata concise, plain-text and Chinese-first with English localization', () => {
    const zh = json('locale/zh.json').meta
    const en = json('locale/en.json').meta
    assert.equal(zh.title, '壁纸')
    assert.equal(en.title, 'Wallpaper')
    assert.match(zh.description, /[\u3400-\u9fff]/)
    assert.match(en.description, /^[\x00-\x7F]+$/)
    assert.ok(zh.description.length <= 600)
    assert.ok(en.description.length <= 700)
    for (const value of [manifest.description, zh.description, en.description]) {
      assert.equal(typeof value, 'string')
      assert.ok(value.length >= 40)
      assert.doesNotMatch(value, /[<>]|https?:\/\//)
    }
    assert.match(manifest.description, /[\u3400-\u9fff]/)
    assert.match(zh.description, /默认关闭/)
    assert.match(zh.description, /仅支持 Windows/)
    assert.match(en.description, /off by default/)
    assert.match(en.description, /Windows only/)
    assert.equal(zh.detail, undefined)
    assert.equal(en.detail, undefined)

    const chineseReadme = text('README.md')
    const englishReadme = text('README.en.md')
    assert.match(chineseReadme, /^# dsh-wallpaper\n\n\[English\]\(README\.en\.md\) \| 简体中文/)
    assert.match(chineseReadme, /默认文档为简体中文/)
    assert.match(englishReadme, /^# dsh-wallpaper\n\nEnglish \| \[简体中文\]\(README\.md\)/)
    assert.match(englishReadme, /Simplified Chinese is the default project language/)
    assert.match(text('README.zh.md'), /\[README\.md\]\(README\.md\)/)
  })

  it('ships exactly the five supplied screenshots as full-HD PNG previews and links them locally', () => {
    const expected = {
      '01-sakura-background.png': '54e629ef3fbc305da066ec9a68422a7d6245a4e04c66624b2c827546c2ca0872',
      '02-wallpaper-library.png': '3c984deef9a5fc681c093a6d92c13cadcd1ccacef272639e6d042b56cad994f1',
      '03-wallpaper-settings.png': 'a00217a903a6f849ca9379bac10d750500c93b19c8dbd82b090a20e9e87fc6f8',
      '04-sky-background.png': 'b1259f49786d1dc507a8df78c4472741e91aed04d30ce8db5a00cc4acaf221a5',
      '05-starfall-background.png': '8d6c3be11dcbf474ad38064a8e104b6f86d11dccbad7ef92899d440c68074e65',
    }
    assert.deepEqual(readdirSync(join(root, 'docs/previews')).sort(), Object.keys(expected).sort())

    for (const [name, hash] of Object.entries(expected)) {
      const file = join(root, 'docs/previews', name)
      const bytes = readFileSync(file)
      assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${name} PNG signature`)
      assert.equal(bytes.subarray(12, 16).toString('ascii'), 'IHDR', `${name} IHDR`)
      assert.equal(bytes.readUInt32BE(16), 1920, `${name} width`)
      assert.equal(bytes.readUInt32BE(20), 1080, `${name} height`)
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, `${name} content hash`)
      assert.ok(statSync(file).size > 1024 * 1024, `${name} should remain the full-resolution screenshot`)
    }

    for (const doc of ['README.md', 'README.en.md']) {
      const source = text(doc)
      for (const name of Object.keys(expected)) {
        const image = new RegExp(`!\\[([^\\]]+)\\]\\(docs/previews/${name.replace('.', '\\.')}\\)`).exec(source)
        assert.ok(image, `${doc} must embed ${name}`)
        assert.ok(image[1].length >= 8, `${doc} must provide meaningful alt text for ${name}`)
      }
    }
  })

  it('states the AI-generated disclaimer, usage advice and boundaries in both READMEs', () => {
    const zh = text('README.md')
    const en = text('README.en.md')
    const zhDisclaimer = '> **声明**：本插件由 **DeepSeek V4.1 Flash 1214** 制作（AI 生成）'
    assert.ok(zh.includes(zhDisclaimer), 'Chinese README must identify the AI model and generated nature')
    for (const phrase of ['按“现状”提供，不作任何明示或暗示担保', '安装和使用前请自行审查代码与配置', '任何损失由使用者自行承担', '无隶属或背书关系']) {
      assert.ok(zh.includes(phrase), `Chinese disclaimer must include: ${phrase}`)
    }
    assert.match(zh, /## 效果、作用与边界/)
    for (const label of ['**效果**', '**作用**', '**边界**']) assert.ok(zh.includes(`| ${label} |`), `Chinese scope table must include ${label}`)
    assert.match(zh, /## 使用建议/)
    assert.match(zh, /优先选择深色壁纸.*可读性更高/)
    assert.match(zh, /亮色壁纸配合遮罩.*默认自动可读性遮罩.*默认额外遮罩强度/)
    assert.match(zh, /如果终端可以直接运行 `dsh`（需另行安装 DSH CLI 并加入 PATH）/)
    assert.match(zh, /使用 DSH Desktop 且终端提示找不到 `dsh`.*直接使用上方“添加插件”/)
    assert.match(zh, /在终端可运行 `dsh` 的环境中执行/)
    assert.match(zh, /最后一条命令同样需要终端可直接运行 `dsh`/)
    assert.ok(zh.indexOf(zhDisclaimer) < zh.indexOf('## 效果、作用与边界'), 'disclaimer should precede the scope section')

    const enDisclaimer = '> **Disclaimer**: This plugin was created by **DeepSeek V4.1 Flash 1214** (AI-generated)'
    assert.ok(en.includes(enDisclaimer), 'English README must identify the AI model and generated nature')
    for (const phrase of ['on an “as is” basis, without warranties or guarantees of any kind', 'review the code and configuration before installing or using it', 'You are responsible for any loss', 'not affiliated with, sponsored by, or endorsed by']) {
      assert.ok(en.includes(phrase), `English disclaimer must include: ${phrase}`)
    }
    assert.match(en, /## Effect, purpose and boundaries/)
    for (const label of ['**Effect**', '**Purpose**', '**Boundaries**']) assert.ok(en.includes(`| ${label} |`), `English scope table must include ${label}`)
    assert.match(en, /## Usage tips/)
    assert.match(en, /Prefer dark wallpapers.*more readable/)
    assert.match(en, /Use a veil with bright wallpapers.*默认自动可读性遮罩.*默认额外遮罩强度/)
    assert.match(en, /If the `dsh` command works in your terminal.*installed separately and on PATH/)
    assert.match(en, /Using DSH Desktop but see `dsh` is not recognized.*Use Add plugin above/)
    assert.match(en, /On a machine where `dsh` works in the terminal/)
    assert.match(en, /The last command also requires `dsh` in the terminal/)
    assert.ok(en.indexOf(enDisclaimer) < en.indexOf('## Effect, purpose and boundaries'), 'English disclaimer should precede the scope section')
  })

  it('keeps relative documentation links valid', () => {
    for (const doc of ['README.md', 'README.en.md', 'README.zh.md', 'CHANGELOG.md']) {
      const source = text(doc)
      for (const match of source.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
        const target = match[1].trim().split('#')[0].split('?')[0]
        if (target === '' || /^(?:https?:|mailto:)/i.test(target)) continue
        assert.equal(existsSync(join(root, decodeURIComponent(target))), true, `${doc}: missing local link target ${target}`)
      }
    }
  })
})
