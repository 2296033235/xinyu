import { createApp } from './app.mjs'
import { acquire, environment } from './ops-lock.mjs'

async function start() {
  const settings = environment()
  const release = acquire(settings)
  let app
  try {
    app = createApp(settings)
    const url = await app.listen(Number(process.env.PORT || 4277))
    console.log(
      '心屿 ' +
        (app.ctx.demo ? '隔离演示' : '内网试点') +
        '\n员工端 ' +
        url +
        '/\n管理端 ' +
        url.replace('127.0.0.1', 'localhost') +
        '/admin',
    )
  } catch (error) {
    if (app) await app.close()
    release()
    throw error
  }
  let stopping = false
  const shutdown = async () => {
    if (stopping) return
    stopping = true
    try {
      await app.close()
    } finally {
      release()
    }
  }
  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, shutdown)
}
start().catch((error) => {
  console.error('无法启动心屿。', error.code === 'EADDRINUSE' ? '端口已被占用。' : error.message)
  process.exitCode = 1
})
