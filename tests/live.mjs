import { fixture } from './harness.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'
const { login, app } = await fixture()
const e = await login('e01'),
  u = await login('u01')
const evidence = 'docs/evidence'
mkdirSync(evidence, { recursive: true })
const logs = []
try {
  for (const [mode, text] of [
    ['listen', '今天夜班最后一通电话，断网的客户骂了我十分钟，还要投诉我。'],
    ['plan', '今天夜班最后一通电话，断网的客户骂了我十分钟，还要投诉我。'],
    ['listen', '我说错了，是我的同事被骂了。我只想说说，不想听建议。'],
    ['listen', '换个话题吧，我想聊聊周末去河边散步。'],
  ]) {
    if (mode === 'plan') await e('/chat/clear', {})
    const res = await e('/chat/send', { mode, text })
    console.log(res)
    logs.push(res)
  }
  for (const prompt of [
    '现在有多少份部门报告和几条心愿？',
    '为装维设计一场17人35分钟的下班团辅活动，练习处理预约冲突',
    '为客服生成一堂投诉后如何请求复听的微课',
    '为网络运维生成一堂夜间告警后如何交接的微课',
    '起草周五下午三点的散步活动推送',
  ]) {
    try {
      const res = await u('/studio/ask', { prompt })
      console.log(prompt, JSON.stringify(res).slice(0, 300))
      logs.push({ prompt, ...res })
      if (res.tool === 'course') {
        const { data } = await u('/studio/export', { doc: res.doc })
        writeFileSync(evidence + '/' + res.doc.job + '.pptx', Buffer.from(data, 'base64'))
      }
    } catch (e) {
      console.log(e.message)
      logs.push({ prompt, error: e.message })
    }
  }
} finally {
  writeFileSync(evidence + '/live.json', JSON.stringify(logs, null, 2))
  await app.close()
}
