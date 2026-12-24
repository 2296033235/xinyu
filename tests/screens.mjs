import { fixture } from './harness.mjs'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
const out = 'docs/evidence'
mkdirSync(out, { recursive: true })
const errors = []
const browser = await chromium.launch({ channel: 'msedge', headless: true })
async function screens(empty) {
  const { base, app, dir } = await fixture({ empty })
  try {
    for (const [id, paths] of Object.entries({
      e01: ['home', 'relax', 'learn', 'mine', 'chat', 'community', 'events', 'care', 'survey'],
      u01: ['overview', 'studio', 'calendar', 'community', 'events', 'survey'],
      l01: ['survey'],
      c01: ['care'],
    })) {
      const ctx = await browser.newContext({
        viewport: { width: 1420, height: 950 },
        locale: 'zh-CN',
        timezoneId: 'Asia/Shanghai',
      })
      const auth = await ctx.request.post(base + '/api/login', { data: { id, password: 'Island!2026' } })
      assert.equal(auth.status(), 200)
      const page = await ctx.newPage()
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
      })
      page.setDefaultTimeout(5000)
      const entry = base + (id.startsWith('e') ? '/' : '/admin')
      for (const path of paths) {
        await page.goto(entry + '#' + path)
        await page.locator('.xy-main').waitFor()
        await page.waitForTimeout(430)
        for (const width of [1420, 390]) {
          await page.setViewportSize({ width, height: width > 500 ? 950 : 844 })
          await page.waitForTimeout(140)
          const check = await page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth - innerWidth,
            heading: document.querySelector('h1,h2')?.innerText,
            main: document.querySelector('main')?.innerText.slice(0, 65),
          }))
          if (check.overflow > 1 || check.main.includes('未能加载')) errors.push({ id, path, width, check })
          const dest =
            !empty && ['home', 'overview', 'chat', 'learn', 'relax', 'studio'].includes(path) ? out : dir
          if (!empty || width === 390)
            await page.screenshot({ path: join(dest, id + '-' + path + '-' + width + '.png') })
        }
        await page.setViewportSize({ width: 1420, height: 950 })
      }
      console.log(id, paths.length, 'routes', empty ? 'empty' : 'seeded', dir)
      await ctx.close()
    }
  } finally {
    await app.close()
  }
}
try {
  await screens(false)
  if (!process.env.XY_SHORT) await screens(true)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
