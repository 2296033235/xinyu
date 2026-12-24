import { Buffer } from 'node:buffer'
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
export function protect(key) {
  const digest = (s) => createHmac('sha256', key).update(String(s)).digest('hex')
  const privateKey = Buffer.from(digest('private-fields:v1'), 'hex')
  function seal(value) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', privateKey, iv)
    const content = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), content]).toString('base64')
  }
  function open(value) {
    const b = Buffer.from(value, 'base64'),
      cipher = createDecipheriv('aes-256-gcm', privateKey, b.subarray(0, 12))
    cipher.setAuthTag(b.subarray(12, 28))
    return Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString('utf8')
  }
  return { digest, seal, open }
}
