import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { createApp } from '../server/app.mjs'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
const dataDir = mkdtempSync(join(tmpdir(), 'sand-db-'))
const app = createApp({ dataDir, demo: true, empty: true })
const base = await app.listen(0)
const out = process.env.SAND_OUTPUT || mkdtempSync(join(tmpdir(), 'sand-proof-'))
mkdirSync(out, { recursive: true })
console.log('Evidence', out)
let browser, vite
try {
  let url = base + '/#sand'
  if (process.env.SAND_DEV === '1') {
    vite = await createServer({
      configFile: false,
      cacheDir: resolve(dataDir, 'cache'),
      optimizeDeps: {
        entries: ['src/Sand.tsx'],
        include: ['react', 'react/jsx-runtime', 'react-dom/client', 'lucide-react', 'three'],
      },
      server: {
        host: '127.0.0.1',
        port: 0,
        proxy: { '/api': { target: base, changeOrigin: false } },
        watch: { ignored: ['**/*'] },
      },
      plugins: [
        {
          name: 'isolated-page',
          configureServer(server) {
            server.middlewares.use((req, res, next) => {
              if (req.url !== '/sand-review') return next()
              res.setHeader('content-type', 'text/html;charset=utf-8')
              res.end(
                '<html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body><main class="xy-main"><div id="root"></div></main><script type="module" src="/sand-entry.js"></script></body></html>',
              )
            })
          },
          resolveId(id) {
            if (id === '/sand-entry.js') return id
          },
          load(id) {
            if (id === '/sand-entry.js')
              return "import React from 'react';import {createRoot} from 'react-dom/client';import {api,setToken} from '/src/shared.ts';import Sand from '/src/Sand.tsx';import '/src/style.css';const s=await api('/login',{id:'e01',password:'Island!2026'});setToken(s.csrf);createRoot(document.getElementById('root')).render(React.createElement(Sand,{user:s.user,toast:console.info}));"
          },
        },
      ],
    })
    await vite.listen()
    url = vite.resolvedUrls.local[0] + 'sand-review'
  }
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    args: ['--enable-unsafe-swiftshader'],
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' })
  const page = await context.newPage()
  const issues = []
  page.on('requestfailed', (r) => console.log('Failed request', r.url(), r.failure().errorText))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.log('Browser', m.text().slice(0, 500))
  })
  page.on('pageerror', (e) => {
    console.log('Error', e.message)
    issues.push(e.message)
  })
  page.setDefaultTimeout(15000)
  await page.goto(url)
  const canvas = page.locator('.sand-surface canvas')
  await canvas.waitFor()
  await page.waitForTimeout(950)
  console.log(
    'Canvas',
    await canvas.boundingBox(),
    '3D previews',
    await page.locator('.sand-grid img').count(),
  )
  await page.screenshot({ path: join(out, 'sand-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(out, 'sand-mobile.png') })
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(out, 'sand-mobile-shelf.png') })
  await page.evaluate(() => window.scrollTo(0, 0))
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.waitForTimeout(350)
  assert.equal(await page.locator('.sand-grid img').count(), 4)
  const btn = (name, root = page) => root.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  const box = page.locator('.sand-modal')
  const nameBox = () => box.locator('input[type="text"],.sand-field input').first()
  const timeline = page.getByLabel('创作进度')
  const stage = await canvas.boundingBox()
  const x = stage.x + stage.width / 2,
    y = stage.y + stage.height / 2
  async function draw(a, b, c, d) {
    await page.mouse.move(x + a, y + b)
    await page.mouse.down()
    await page.mouse.move(x + c, y + d, { steps: 10 })
    await page.mouse.up()
  }
  await click('新建')
  await click('空白沙盘')
  await click('堆沙')
  await draw(-177, -60, -122, 60)
  await click('引水')
  await draw(33, -156, -32, 166)
  await click('建筑')
  await click('木桥')
  await page.waitForTimeout(720)
  await draw(0, 21, 184, 44)
  console.log('Live changes', await page.locator('.sand-timeline').innerText())
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(out, 'sand-bridge.png'), fullPage: true })
  assert.equal(await timeline.inputValue(), '4')
  assert.match(await page.locator('.sand-timeline').innerText(), /木桥从中央移到右侧/)
  await click('向左旋转')
  await click('放大沙具')
  await click('撤销')
  await click('重做')
  assert.equal(await timeline.inputValue(), '6')
  await click('邀请 AI 看看')
  assert(await btn('发送邀请').isDisabled())
  await box.getByLabel(/放大了木桥/).uncheck()
  await box.getByLabel(/木桥从中央移到右侧/).check()
  await box.locator('textarea').fill('我想换个位置看看。')
  await box.getByLabel(/同意将以上/).check()
  if (process.env.SAND_LIVE === '1') {
    const request = page.waitForRequest((r) => r.url().endsWith('/sand/invite'))
    await click('发送邀请')
    const sent = (await request).postDataJSON()
    assert.deepEqual(sent, { consent: true, changes: ['木桥从中央移到右侧'], note: '我想换个位置看看。' })
    await box.locator('.sand-answer').waitFor({ timeout: 95000 })
    const first = await box.locator('.sand-answer').innerText()
    console.log('Real reply', first)
    assert.match(first, /桥/)
    await page.screenshot({ path: join(out, 'sand-invitation.png'), fullPage: true })
    await box.locator('textarea').fill('只是为了好看')
    await box.getByLabel(/同意将以上/).check()
    await click('发送邀请')
    await box.locator('.sand-answer').waitFor({ timeout: 95000 })
    const second = await box.locator('.sand-answer').innerText()
    console.log('Author explanation', second)
    assert.doesNotMatch(second, /[?？]/)
  }
  await click('回到沙盘')
  await click('保存作品')
  const title = '桥与水 ' + Date.now().toString().slice(-5)
  await nameBox().fill(title)
  await click('保存')
  await box.waitFor({ state: 'hidden' })
  const row = app.db.prepare('SELECT * FROM sand_works').get()
  assert.equal(row.steps, 6)
  assert.notEqual(row.title, title)
  assert(!row.document.includes('bridge'))
  assert.equal(app.ctx.open(row.title), title)
  assert.equal(JSON.parse(app.ctx.open(row.document))[3].op, 'move')
  assert(!JSON.stringify(app.db.prepare('SELECT * FROM audit_log').all()).includes(title))
  for (const id of ['e02', 'e13', 'u01', 'l01', 'c01']) {
    const other = await browser.newContext()
    const login = await other.request.post(base + '/api/login', { data: { id, password: 'Island!2026' } })
    const { csrf } = await login.json()
    const read = await other.request.get(base + '/api/sand/work/' + row.id)
    assert.equal(read.status(), id.startsWith('e') ? 404 : 403)
    const del = await other.request.post(base + '/api/sand/delete/' + row.id, {
      data: { version: 1 },
      headers: { 'x-csrf-token': csrf },
    })
    assert.equal(del.status(), id.startsWith('e') ? 404 : 403)
    await other.close()
  }
  console.log('Cross-account reads/deletes denied for five isolated sessions')
  await click('新建')
  await click('空白沙盘')
  await click('作品馆')
  await click('打开')
  await box.waitFor({ state: 'hidden' })
  assert.equal(await timeline.inputValue(), '6')
  await click('回放')
  await page.waitForTimeout(1100)
  await click('暂停')
  assert(Number(await timeline.inputValue()) < 6)
  await timeline.press('Home')
  await timeline.press('ArrowRight')
  await timeline.press('ArrowRight')
  await click('另存此刻')
  await click('保存副本')
  await box.waitFor({ state: 'hidden' })
  assert.equal(await timeline.inputValue(), '2')
  await click('小屋')
  await click('保存作品')
  await click('更新作品')
  await box.waitFor({ state: 'hidden' })
  await click('作品馆')
  await box.getByText(title, { exact: true }).waitFor()
  await page.screenshot({ path: join(out, 'sand-gallery.png'), fullPage: true })
  assert.equal(await box.locator('.sand-list>div').count(), 2)
  page.once('dialog', (d) => d.accept())
  await click('删除' + title)
  await box.getByText(title, { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM sand_works').get().n, 1)
  await click('关闭')
  await page.reload()
  await canvas.waitFor()
  assert.equal(await timeline.inputValue(), '3')
  const mobile = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  await mobile.goto(url)
  await btn('人物', mobile).tap()
  await btn('旅人', mobile).tap()
  await mobile.locator('.sand-transform').waitFor()
  await btn('放大沙具', mobile).tap()
  await btn('收起沙具', mobile).tap()
  assert.equal(await mobile.getByLabel('创作进度').inputValue(), '6')
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 375)
  await mobile.close({ runBeforeUnload: false })
  console.log('Replay, gallery branch, deletion, reload and mobile taps passed')
  assert.deepEqual(issues, [])
  if (process.env.SAND_DEV !== '1') {
    await browser.close()
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      args: ['--disable-webgl'],
    })
    const fallback = await browser.newPage({ viewport: { width: 1280, height: 860 } })
    await fallback.goto(url)
    await fallback.getByText(/已切换为可编辑的俯视图/).waitFor()
    await btn('花树', fallback).click()
    await fallback.locator('.sand-transform').waitFor()
    assert.equal(await fallback.getByLabel('创作进度').inputValue(), '4')
    console.log('WebGL disabled, top projection editable')
  }
} finally {
  await browser?.close()
  await vite?.close()
  await app.close()
  rmSync(dataDir, { recursive: true, force: true })
}
