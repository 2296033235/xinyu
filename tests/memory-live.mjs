import { fixture } from './harness.mjs'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const { login, app } = await fixture()
try {
  const e = await login('e01')
  const tag = '蓝杉' + Math.floor(Math.random() * 9000 + 1000)
  const { memory } = await e('/chat/memory', { content: '我自选的工作笔记本名称为' + tag })
  const query = {
    mode: 'free',
    text: '我之前让你记住的工作笔记本名称是什么？请只回答名称，没提供就说不知道。',
  }
  const recalled = await e('/chat/send', query)
  await e('/chat/clear', {})
  await e('/chat/memory', { id: memory[0].id, remove: true })
  const forgotten = await e('/chat/send', query)
  assert.ok(!forgotten.reply.includes(tag))
  const temp = await e('/chat/send', { mode: 'free', text: '我想聊聊在河边散步的感觉。', temporary: true })
  assert.equal((await e('/chat')).turns.length, 0)
  assert.match(forgotten.reply, /没有匹配记录/)
  const { doc } = await (
    await login('u01')
  )('/studio/ask', { prompt: '帮网络运维同事起草一场23人45分钟的团辅活动，主题为轮班交接' })
  assert.equal(doc.capacity, 23)
  assert.equal(doc.minutes, 45)
  assert.ok(doc.description.includes('交接'))
  console.log({ tag, recalled, forgotten, temp, doc })
  writeFileSync(
    'docs/evidence/memory-live.json',
    JSON.stringify({ tag, recalled, forgotten, temp, doc }, null, 2),
  )
  assert.ok(recalled.reply.includes(tag))
} finally {
  await app.close()
}
