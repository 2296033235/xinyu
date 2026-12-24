// Run after npm run build. Uses only an isolated, newly-created local demo database.
import { chromium } from 'playwright-core'
import { mkdtempSync, realpathSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, basename, join, resolve } from 'node:path'
import { createApp } from '../server/app.mjs'
import assert from 'node:assert/strict'

export async function verifyCommunityUI(base) {
  const shots = resolve(process.env.CM_SHOTS || join(tmpdir(), 'xy-community-shots'))
  mkdirSync(shots, { recursive: true })
  const executablePath =
    process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ executablePath, headless: true })
  const errors = []
  const shot = async (page, name) => {
    await page.waitForTimeout(330)
    const overflow = await page.evaluate(() =>
      Math.max(
        document.documentElement.scrollWidth - innerWidth,
        ...Array.from(document.querySelectorAll('dialog[open]')).map((d) => d.scrollWidth - d.clientWidth),
      ),
    )
    assert.ok(overflow < 3, name + ' 超出 ' + overflow + 'px')
    await page.screenshot({ path: join(shots, name + '.png') })
    console.log(name, '截图已保存，未发现横向溢出')
  }
  try {
    async function session(admin = false) {
      const ctx = await browser.newContext({
        viewport: admin ? { width: 1360, height: 900 } : { width: 390, height: 844 },
        locale: 'zh-CN',
        reducedMotion: 'reduce',
      })
      const page = await ctx.newPage()
      page.on('pageerror', (e) => errors.push(e.message))
      page.setDefaultTimeout(6500)
      await page.goto(base + (admin ? '/admin' : '/') + '#community')
      await page.locator('.cm-toolbar').waitFor()
      return page
    }
    const [a, u] = await Promise.all([session(), session(true)])
    const btn = (root, name) => root.getByRole('button', { name, exact: true })
    const hit = (root, name) => btn(root, name).click()
    const dlg = (page) => page.getByRole('dialog')
    const fill = (page, key, value) =>
      dlg(page)
        .locator('[name="' + key + '"]')
        .fill(value)
    const save = async (page, label) => {
      await hit(dlg(page), label)
      await dlg(page).waitFor({ state: 'hidden' })
    }
    const refresh = async (page) => {
      const wait = page.waitForResponse((r) => r.url().includes('/api/community/list'))
      await hit(page, '刷新')
      await wait
    }
    const article = (page, title) => page.getByRole('article').filter({ hasText: title })
    await shot(a, '01-员工心愿墙')
    await shot(u, '02-工会心愿墙')
    await hit(a, '匿名许愿')
    const wish = '下班后想练习一项安静的手工，十五分钟就好。'
    await fill(a, 'body', wish)
    await shot(a, '03-匿名编辑')
    await save(a, '匿名发布')
    await article(a, wish).waitFor()
    await refresh(u)
    const post = article(u, wish)
    await hit(post, '回应心愿')
    await fill(u, 'reply', '我们将按票选结果开一节手工体验课。')
    await save(u, '发布回应')
    await hit(post, '发起投票')
    const title = '傍晚一刻钟，想体验哪项手工？'
    await fill(u, 'title', title)
    await fill(u, 'opt0', '毛毡杯垫')
    await fill(u, 'opt1', '陶艺')
    await hit(dlg(u), '预览投票')
    await shot(u, '04-票选预览')
    await save(u, '确认发布')
    await article(u, title).getByRole('button', { name: '提前截止' }).waitFor()
    await refresh(a)
    await article(a, wish).getByText(title, { exact: false }).first().click()
    const poll = article(a, title)
    await poll.getByText('毛毡杯垫').click()
    await shot(a, '05-匿名投票')
    await hit(poll, '匿名投票')
    await poll.getByText('已投票').waitFor()
    await hit(article(u, title), '提前截止')
    await save(u, '确认截止')
    await hit(article(u, title), '转为活动草稿')
    const event = '毛毡杯垫体验课'
    await fill(u, 'title', event)
    await fill(u, 'description', '按模板裁剪，选一条喜欢的羊毛线，沿杯垫边缘缝合。')
    await fill(u, 'place', '西楼职工之家')
    await fill(u, 'minutes', '15')
    await fill(u, 'capacity', '1')
    await shot(u, '06-活动草稿')
    await save(u, '保存草稿')
    const card = article(u, event)
    await hit(card, '提交审核')
    await save(u, '提交审核')
    await hit(card, '审核活动')
    await save(u, '审核通过并发布')
    await hit(a, '活动')
    await refresh(a)
    const activity = article(a, event)
    await hit(activity, '报名参加')
    await activity.getByText('已报名', { exact: true }).waitFor()
    await shot(a, '07-报名成功')
    await hit(card, '开放签到')
    await save(u, '开放签到')
    const code = await card.locator('.cm-code strong').innerText()
    await refresh(a)
    await hit(activity, '现场签到')
    await fill(a, 'code', code)
    await save(a, '签到')
    await activity.getByText('已签到', { exact: true }).waitFor()
    await hit(card, '结束活动')
    await save(u, '结束活动')
    await refresh(a)
    await hit(activity, '满意度反馈')
    await dlg(a).getByText('很满意', { exact: false }).click()
    await fill(a, 'body', '期待以后也有短课。')
    await shot(a, '08-匿名反馈')
    await save(a, '匿名提交')
    await activity.getByText('已匿名反馈').waitFor()
    await refresh(u)
    await card.getByText(/反馈 1 份/).waitFor()
    await hit(card, '发布复盘')
    const summary = '下期增加一个晚场时间。'
    await fill(u, 'summary', summary)
    await save(u, '发布复盘')
    await hit(activity, '回到心愿')
    await article(a, wish).getByText(summary, { exact: false }).waitFor()
    await shot(a, '09-心愿落实')
    await shot(u, '10-工会复盘')
    await a.setViewportSize({ width: 1360, height: 900 })
    await shot(a, '11-员工桌面')
    await u.setViewportSize({ width: 375, height: 812 })
    await shot(u, '12-工会手机')
    assert.deepEqual(errors, [])
    console.log('心愿墙双会话浏览器联动通过，证据目录', shots)
  } finally {
    await browser.close()
  }
}

if (import.meta.main) {
  assert.ok(existsSync('dist/index.html'), '先执行 npm run build')
  const dataDir = mkdtempSync(join(tmpdir(), 'xy-community-browser-'))
  const app = createApp({ dataDir, demo: true })
  try {
    await verifyCommunityUI(await app.listen(0))
  } finally {
    await app.close()
    const dir = realpathSync(dataDir)
    if (dirname(dir) === realpathSync(tmpdir()) && basename(dir).startsWith('xy-community-browser-'))
      rmSync(dir, { recursive: true })
  }
}
