export function createModel({
  model = process.env.XY_MODEL || 'baiyu-rp:latest',
  ollama = process.env.XY_OLLAMA || 'http://127.0.0.1:11434',
  fail,
}) {
  if (/cloud|https?:|@/i.test(model)) throw Error('只允许配置本地模型')
  const url = new URL(ollama)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.protocol !== 'http:')
    throw Error('模型只允许回环地址上的 Ollama')
  let pending = 0
  return async function ai(messages, { signal, maxTokens = 360, json = false } = {}) {
    if (pending >= 5) fail(429, '本地模型正在处理其他请求，请稍后重试')
    pending++
    try {
      const timer = AbortSignal.timeout(90000)
      const r = await fetch(new URL('/api/chat', url), {
        method: 'POST',
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timer]) : timer,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          think: false,
          ...(json ? { format: 'json' } : {}),
          options: { num_ctx: 6144, temperature: json ? 0.25 : 0.52, num_predict: maxTokens },
        }),
      })
      if (!r.ok) throw Error()
      const data = await r.json(),
        text = data.message?.content?.trim()
      if (!text || data.done_reason === 'length') throw Error()
      return text
    } catch {
      fail(503, '本机模型连接中断或回复不完整。可以重试、做放松练习或联系专业支持。')
    } finally {
      pending--
    }
  }
}
