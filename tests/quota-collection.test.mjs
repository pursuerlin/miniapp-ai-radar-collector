import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { refreshQuotaCandidate } from '../scripts/refresh-quota.mjs'
import { QUOTA_FILE, QUOTA_PRODUCTS } from '../src/domain/quota-monitor.mjs'

test('quota-only checks skip fresh products until due and preserve the other published files', async () => {
 const root=await mkdtemp(join(tmpdir(),'radar-quota-only-'))
 try{
  const dir=join(root,'public/radar')
  await mkdir(dir,{recursive:true})
  await writeFile(join(dir,'health.json'),'original health')
  const checkedAt='2026-12-07T01:00:00.000Z'
  const raw={schemaVersion:1,timezone:'Asia/Shanghai',checkedAt,count:0,events:[],monitor:{status:'healthy',lastVerifiedAt:checkedAt}}
  const calls=[]
  const client={get:async path=>{calls.push(path);return raw}}
  const initial=await refreshQuotaCandidate({root,client,now:Date.parse(checkedAt)})
  assert.equal(initial.skipped,false)
  assert.equal(calls.length,QUOTA_PRODUCTS.length)
  assert.equal((await refreshQuotaCandidate({root,client,now:Date.parse('2026-12-07T01:44:00Z')})).skipped,true)
  assert.equal(calls.length,QUOTA_PRODUCTS.length)
  const later=await refreshQuotaCandidate({root,now:Date.parse('2026-12-07T01:46:00Z'),client:{get:async path=>{
   if(path==='/codex-resets')throw Error('AIHOT_HTTP_429')
   return {...raw,checkedAt:'2026-12-07T01:46:00Z',monitor:{status:'healthy',lastVerifiedAt:'2026-12-07T01:46:00Z'}}
  }}})
  assert.equal(later.snapshot.products.codex.health,'retained')
  assert.equal(later.snapshot.products.codex.checkedAt,checkedAt)
  assert.equal(later.snapshot.products.claude.checkedAt,'2026-12-07T01:46:00.000Z')
  assert.equal(await readFile(join(dir,'health.json'),'utf8'),'original health')
  assert.deepEqual(JSON.parse(await readFile(join(dir,QUOTA_FILE),'utf8')),later.snapshot)
 }finally{await rm(root,{recursive:true,force:true})}
})
