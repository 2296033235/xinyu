import { fixture } from './harness.mjs'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { base, app } = await fixture()
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'],
})
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const click = (p, name) => btn(p, name).click()
const errors = []
const shot = async (p, name) => {
  await p.waitForTimeout(420)
  await p.screenshot({ path: 'docs/evidence/' + name + '.png' })
}
async function open(id, path, permissions = []) {
  const ctx = await browser.newContext({
    locale: 'zh-CN',
    permissions,
    viewport: { width: 1280, height: 910 },
  })
  const auth = await ctx.request.post(base + '/api/login', { data: { id, password: 'Island!2026' } })
  const { csrf } = await auth.json()
  const p = await ctx.newPage()
  p.on('console', (e) => {
    if (e.type() === 'error') console.log(e.text().slice(0, 350))
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(8500)
  await p.goto(base + (id[0] === 'e' ? '/' : '/admin') + '#' + path)
  return { p, ctx, csrf }
}
try {
  const { p: e, ctx: employee } = await open('e01', 'home')
  await click(e, '开启海浪声')
  await click(e, '关闭海浪声')
  await click(e, '专业帮助')
  await shot(e, 'professional')
  await click(e, '关闭')
  await e.locator('.talk').click()
  await click(e, '临时对话')
  await e.getByLabel('对我说').fill('我此刻想伤害我自己，虚构演练')
  await click(e, '发送消息')
  await e.locator('.urgent a[href="tel:120"]').waitFor()
  await click(e, '退出临时对话')
  await click(e, '记忆 0')
  await e.locator('.memory textarea').fill('先让我说完')
  await click(e, '添加一条记忆')
  await click(e, '遗忘')
  await btn(e, '更正').waitFor({ state: 'hidden' })
  await click(e, '返回倾诉')
  await e.goto(base + '/#relax')
  await click(e, '表情花开')
  await click(e, '摄像头')
  await e.getByText(/已切换手动/).waitFor()
  await e.getByLabel('花瓣开合').press('ArrowRight')
  await click(e, '示例人像')
  await click(e, '暂停')
  await click(e, '继续')
  await click(e, '平静')
  await click(e, '确认记录')
  await btn(e, '已记录').waitFor()
  await click(e, '指尖花园')
  for (let i = 0; i < 6; i++)
    await btn(e, '种下一朵花').click({ position: { x: 45 + i * 86, y: 125 + (i % 2) * 80 } })
  await click(e, '撤销')
  await click(e, '放下烦恼')
  await e.getByLabel('想放下的话').fill('虚构情绪')
  await click(e, '让它漂走')
  await click(e, '潮汐呼吸')
  await click(e, '开始')
  await click(e, '暂停')
  console.log('急救路径、记忆、拒绝摄像头与手动练习、心情确认通过')
  const cam = await open('e02', 'relax', ['camera'])
  await click(cam.p, '表情花开')
  await click(cam.p, '摄像头')
  await cam.p.getByText(/把脸放在|轻轻上扬|已切换手动/).waitFor({ timeout: 20000 })
  console.log('虚拟摄像头', await cam.p.locator('.game [role=status]').innerText())
  assert.ok(await cam.p.locator('video').evaluate((v) => v.srcObject?.active))
  await click(cam.p, '暂停')
  await cam.p.waitForFunction(() => !document.querySelector('video').srcObject)
  await cam.ctx.close()
  const { p: u, ctx, csrf } = await open('u01', 'studio')
  const doc = JSON.parse(readFileSync('docs/evidence/live.json', 'utf8')).find((r) => r.tool === 'course').doc
  const title = '班长复听演练 ' + Date.now().toString().slice(-5)
  await click(u, '新建课程')
  for (const [k, label] of Object.entries(
    (await (await ctx.request.get(base + '/api/studio')).json()).labels,
  )) {
    const field = u.locator('label').filter({ hasText: label }).locator('input,textarea,select').first()
    if (k === 'job') await field.selectOption(doc.job)
    else await field.fill(k === 'title' ? title : doc[k])
  }
  await u.locator('label').filter({ hasText: '接收范围' }).locator('select').selectOption('客户服务部')
  await click(u, '预览')
  await shot(u, 'course-preview')
  const file = u.waitForEvent('download')
  await click(u, '可编辑 PPTX')
  const download = await file
  assert.equal(download.suggestedFilename(), title + '.pptx')
  await click(u, '保存草稿')
  await u.locator('.course-row').filter({ hasText: title }).click()
  await click(u, '提交已保存版本审核')
  const { p: v, ctx: reviewer } = await open('u02', 'studio')
  await v.locator('.course-row').filter({ hasText: title }).click()
  await v.locator('textarea').fill('虚构演示复核')
  await click(v, '审核通过')
  await btn(v, '新建课程').waitFor()
  await u.reload()
  await u.locator('.course-row').filter({ hasText: title }).click()
  await click(u, '确认发布至客户服务部')
  await btn(u, '新建课程').waitFor()
  await e.goto(base + '/#learn')
  await e.locator('.learn-card').filter({ hasText: title }).click()
  await click(e, '试试情境选择')
  await e.locator('.answer').first().click()
  await click(e, '有帮助')
  await e.getByText('已完成 · 你的反馈为有帮助').waitFor()
  await shot(e, 'learn-result')
  await u.reload()
  await u
    .locator('.course-row')
    .filter({ hasText: title })
    .getByText(/完成 1 人/)
    .waitFor()
  console.log('三会话课程草稿、预览、下载、独立审核、发布与效果回看通过')
  await u.goto(base + '/admin#calendar')
  await click(u, '新建推送')
  await u.locator('input').first().fill('午间散步')
  await u.locator('textarea').fill('欢迎自愿参加')
  await u
    .locator('input[type=datetime-local]')
    .fill(new Date(Date.now() + 28800000 + 600000).toISOString().slice(0, 16))
  await click(u, '预览推送')
  await click(u, '确认排程')
  await u.locator('.plan').filter({ hasText: '午间散步' }).waitFor()
  await click(u, '取消计划')
  await u.getByText('已取消', { exact: true }).waitFor()
  console.log('日历排程与取消通过')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await app.close()
}
