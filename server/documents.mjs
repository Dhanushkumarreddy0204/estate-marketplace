import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check } from './core.mjs'

export function documentStore(directory, production, configured = process.env.ESTATE_DOCUMENT_KEY) {
  let key
  if (configured) {
    check(
      /^[a-fA-F0-9]{64}$/.test(configured),
      500,
      'ESTATE_DOCUMENT_KEY must be a 32-byte key expressed as 64 hexadecimal characters.',
    )
    key = Buffer.from(configured, 'hex')
  } else {
    check(!production, 500, 'Configure ESTATE_DOCUMENT_KEY in production.')
    const path = join(directory, 'document.key')
    try {
      writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
    key = readFileSync(path)
    check(key.length === 32, 500, 'The local document key is invalid.')
  }
  return {
    protect(buffer, id) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(Buffer.from(id))
      const content = Buffer.concat([cipher.update(buffer), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), content])
    },
    recover(buffer, id) {
      const decipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(0, 12))
      decipher.setAAD(Buffer.from(id))
      decipher.setAuthTag(buffer.subarray(12, 28))
      return Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()])
    },
  }
}
