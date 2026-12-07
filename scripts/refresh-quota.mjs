import { readFile, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createAihotClient } from './collect-aihot.mjs'
import { collectQuota } from './collect-radar-content.mjs'
import { QUOTA_FILE, QUOTA_PRODUCTS, quotaSourceFresh, validQuotaSnapshot } from '../src/domain/quota-monitor.mjs'

const refreshWindowMs = 45 * 60 * 1000

export async function refreshQuotaCandidate({ root = process.cwd(), client, now = Date.now(), force = false } = {}) {
 const file = resolve(root, 'public/radar', QUOTA_FILE)
 let previous
 try {
  previous = JSON.parse(await readFile(file, 'utf8'))
  if (!validQuotaSnapshot(previous) || previous.preview) throw Error('PUBLIC_QUOTA_INVALID')
 } catch (error) {
  if (error.code !== 'ENOENT') throw error
 }
 if (!force && previous && QUOTA_PRODUCTS.every(({id}) => {
  const product = previous.products[id]
  return quotaSourceFresh(product, now) && now - Date.parse(product.checkedAt) < refreshWindowMs
 })) return { skipped: true, snapshot: previous }

 const api = client || createAihotClient({ now })
 const snapshot = await collectQuota(api.get, previous, (id, error) => {
  const code = /^([A-Z][A-Z0-9_]+)$/.test(error.message) ? error.message : 'SOURCE_UNAVAILABLE'
  console.warn(`Quota ${id}: ${code}`)
 })
 if (!validQuotaSnapshot(snapshot)) throw Error('PUBLIC_QUOTA_INVALID')
 await writeFile(file + '.next', JSON.stringify(snapshot) + '\n')
 await rename(file + '.next', file)
 return { skipped: false, snapshot }
}
