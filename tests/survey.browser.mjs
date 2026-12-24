import { chromium } from 'playwright-core'
import { createApp } from '../server/app.mjs'
import { mkdtempSync, rmSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dataDir = mkdtempSync(join(tmpdir(), 'xy-survey-ui-'))
const app = createApp({ dataDir, demo: true })
const base = await app.listen()
const browser = await chromium.launch({ headless: true, channel: process.env.XY_BROWSER || 'msedge' })
const errors = []
const pages = []
const evidence = 'docs/evidence'
mkdirSync(evidence, { recursive: true })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const click = async (page, name) => button(page, name).click()
const title = async (page, name) => page.getByRole('heading', { name, exact: true }).first().waitFor()
async function login(id, hash, width = 1360) {
  const ctx = await browser.newContext({
    viewport: { width, height: width < 500 ? 840 : 930 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  })
  const auth = await ctx.request.post(base + '/api/login', { data: { id, password: 'Island!2026' } })
  assert.equal(auth.status(), 200)
  const page = await ctx.newPage()
  pages.push(page)
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + (id.startsWith('e') ? '/' : '/admin') + '#' + hash)
  await page.locator('.survey').waitFor()
  return page
}
async function shot(page, name, save = false) {
  await page.waitForTimeout(600)
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    name + ' overflow',
  )
  await page.screenshot({ path: join(save ? evidence : dataDir, 'survey-' + name + '.png'), fullPage: true })
}
try {
  const [union, leader, employee, specialist] = await Promise.all([
    login('u01', 'survey'),
    login('l01', 'survey'),
    login('e01', 'survey', 393),
    login('c01', 'care'),
  ])
  await title(union, '问卷与报告')
  await title(leader, '部门关爱报告')
  await title(employee, '我的测评')
  await title(specialist, '关爱工作台')
  await shot(employee, 'employee')
  await shot(union, 'union')
  await click(union, '模板库')
  await union.getByRole('searchbox').fill('上门')
  await union.locator('.sv-item').first().click()
  await click(union, '复用为新草稿')
  await union.getByLabel('标题').fill('装维现场分工试行')
  await union.getByLabel('第 1 项支持').fill('提前收到明确的现场分工')
  await click(union, '保存并预览')
  await title(union, '装维现场分工试行')
  await union.getByLabel('客户服务部', { exact: true }).check()
  await click(union, '核对发放范围')
  await click(union, '确认发布')
  await title(union, '问卷与报告')
  await employee.reload()
  await title(employee, '装维现场分工试行')
  await employee.locator('.sv-invite').filter({ hasText: '装维现场分工试行' }).getByRole('button').click()
  await employee.locator('.sv-question input').nth(3).check()
  await click(employee, '保存进度')
  await employee.getByText('进度已保存', { exact: false }).waitFor()
  await employee.reload()
  await click(employee, '继续填写')
  assert(await employee.locator('.sv-question input').nth(3).isChecked())
  for (const n of [2, 5, 11]) await employee.locator('.sv-question input').nth(n).check()
  await shot(employee, 'answer')
  await click(employee, '核对答案')
  await click(employee, '确认提交')
  await employee.locator('.sv-score').waitFor()
  assert.equal((await employee.locator('.sv-score').innerText()).trim()[0], '6')
  await employee.locator('.xy-toast').waitFor({ state: 'hidden' })
  await employee.setViewportSize({ width: 393, height: 1170 })
  await employee.evaluate(() => window.scrollTo(0, 0))
  await shot(employee, 'personal', true)
  await employee.setViewportSize({ width: 393, height: 840 })
  await click(employee, '找关爱专员')
  await click(employee, '选择专员')
  await employee.getByLabel('指定专员').selectOption('c01')
  await employee.getByLabel('用途').selectOption('希望安排专业转介')
  const marker = '虚构分机 9678'
  await employee.getByLabel('联系方法').fill(marker)
  await employee.getByRole('checkbox').check()
  await click(employee, '确认授权并发起申请')
  await employee.getByText(marker, { exact: true }).waitFor()
  await specialist.reload()
  await specialist.locator('.sv-item').first().click()
  await specialist.getByText(marker, { exact: true }).waitFor()
  await click(specialist, '接收申请')
  await button(specialist, '安排预约').waitFor()
  await shot(specialist, 'request')
  await employee.reload()
  await employee.locator('.sv-item').first().click()
  await click(employee, '撤回授权')
  const revokeStart = Date.now()
  await click(employee, '确认撤回')
  await specialist.getByText(marker, { exact: true }).waitFor({ state: 'detached', timeout: 2500 })
  console.log('撤回后专员已打开页面清除详情，耗时', Date.now() - revokeStart, 'ms')
  await title(specialist, '关爱工作台')
  await click(union, '部门报告')
  await union.getByRole('searchbox').fill('客户服务部')
  await union.locator('.sv-item').filter({ hasText: '待复盘' }).first().click()
  await title(union, '改善与复盘')
  const downloaded = union.waitForEvent('download')
  await click(union, '导出汇总')
  const csv = readFileSync(await (await downloaded).path(), 'utf8')
  assert(csv.includes('部门') && csv.includes('团辅建议') && !csv.includes(marker) && !csv.includes('林夏'))
  await click(union, '创建改善事项')
  await union.getByLabel('事项', { exact: true }).fill('改进交接试行')
  await union.getByLabel('负责人').selectOption('l01')
  await union.getByLabel('复盘指标').fill('汇总覆盖的班次')
  await click(union, '指派并提醒负责人')
  await title(union, '改进交接试行')
  await leader.reload()
  await leader.locator('.sv-item').filter({ hasText: '待复盘' }).first().click()
  await title(leader, '改进交接试行')
  await shot(leader, 'department', true)
  const action = leader.locator('.panel').filter({ hasText: '改进交接试行' })
  await action.getByLabel('复盘记录').fill('虚构案例，已覆盖 6 个班次。')
  await action.getByText('完成复盘').click()
  await leader.getByText('已复盘 · 虚构案例，已覆盖 6 个班次。').waitFor()
  await leader.setViewportSize({ width: 375, height: 820 })
  await shot(leader, 'leader-mobile')
  await union.reload()
  await union.locator('.sv-item').filter({ hasText: '待复盘' }).first().click()
  await union.getByText('已复盘 · 虚构案例，已覆盖 6 个班次。').waitFor()
  assert.deepEqual(errors, [])
  console.log('通过 · 4 个独立浏览器会话，发布、改答、计分、授权撤回、导出、负责人复盘')
} catch (e) {
  console.log(errors)
  for (const p of pages)
    console.log(
      (
        await p
          .locator('.survey')
          .innerText({ timeout: 1000 })
          .catch(() => '')
      ).slice(0, 320),
    )
  throw e
} finally {
  await browser.close()
  await app.close()
  rmSync(dataDir, { recursive: true, force: true })
}
