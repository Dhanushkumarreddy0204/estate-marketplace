import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
export const now = () => Math.floor(Date.now() / 1000)
export const hash = (value) => createHash('sha256').update(value).digest('hex')
export function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}
export function check(condition, status, message) {
  if (!condition) fail(status, message)
}
export function text(value, name, max, min = 1) {
  check(typeof value === 'string', 400, `${name} is required.`)
  const clean = value.trim()
  check(clean.length >= min && clean.length <= max, 400, `${name} must contain ${min}–${max} characters.`)
  return clean
}
export function number(value, name, min = 1, max = 1_000_000_000_000) {
  check(
    (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) &&
      Number.isSafeInteger(Number(value)) &&
      Number(value) >= min &&
      Number(value) <= max,
    400,
    `${name} must be a whole number between ${min} and ${max}.`,
  )
  return Number(value)
}
export function choice(value, options, name) {
  check(options.includes(value), 400, `Choose a valid ${name}.`)
  return value
}
export function email(value) {
  const clean = text(value, 'Email', 254).toLowerCase()
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean), 400, 'Enter a valid email address.')
  return clean
}
export async function password(value, encoded) {
  check(
    typeof value === 'string' && value.length >= 12 && value.length <= 128,
    400,
    'Use 12–128 characters for the password.',
  )
  const [salt, digest] = encoded ? encoded.split(':') : [randomBytes(16).toString('hex')]
  const key = await derive(value, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })
  return encoded ? timingSafeEqual(key, Buffer.from(digest, 'hex')) : `${salt}:${key.toString('hex')}`
}
export async function bytes(req, limit) {
  check(
    !req.headers['content-length'] || Number(req.headers['content-length']) <= limit,
    413,
    'The upload exceeds the size limit.',
  )
  let size = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    check(size <= limit, 413, 'The upload exceeds the size limit.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}
export async function json(req) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', 415, 'Send a JSON request.')
  const raw = await bytes(req, 24 * 1024)
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    fail(400, 'Invalid JSON.')
  }
  check(value && typeof value === 'object' && !Array.isArray(value), 400, 'Expected a JSON object.')
  return value
}
export const sessionCookie = (req) =>
  /(?:^|;\s*)estate_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1]
export const propertyTypes = ['Apartment', 'House', 'Villa', 'Townhouse', 'Land', 'Commercial']
export const currencies = ['INR', 'USD', 'CAD', 'GBP', 'EUR', 'AUD']
export const availability = ['available', 'reserved', 'sold']
