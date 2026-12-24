import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.mjs'
import assert from 'node:assert/strict'
export async function fixture(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'xy-web-')),
    app = createApp({ demo: true, dataDir: dir, ...options }),
    base = await app.listen(0)
  async function login(id) {
    const r = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, password: 'Island!2026' }),
    })
    const { csrf } = await r.json(),
      cookie = r.headers.get('set-cookie').split(';')[0]
    return async (path, body, status = 200, headers = {}) => {
      const r = await fetch(base + '/api' + path, {
        method: body ? 'POST' : 'GET',
        headers: { cookie, 'x-csrf-token': csrf, 'content-type': 'application/json', ...headers },
        body: body ? JSON.stringify(body) : undefined,
      })
      const j = await r.json()
      assert.equal(r.status, status, path + ' ' + (j.error || r.status))
      return j
    }
  }
  return { app, base, login, dir }
}
