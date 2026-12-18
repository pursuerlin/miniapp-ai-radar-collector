import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {access,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parse} from 'yaml'
import {parseEvidenceIndex,parseEvidenceDetail,collectModelEvidence} from '../scripts/collect-model-evidence.mjs'
import {validModelEvidence} from '../src/domain/model-evidence.mjs'
import {restoreEvidenceDetails,restoreEvidenceFromSnapshot,readEvidenceSnapshot} from '../scripts/restore-evidence-from-snapshot.mjs'

const fixture=async name=>readFile(new URL('./fixtures/model-evidence/'+name,import.meta.url),'utf8')
const index=await fixture('index.md'),detail=await fixture('detail.md'),parsed=parseEvidenceIndex(index)
const DAY=86400000,earlier=value=>new Date(Date.parse(value)-DAY).toISOString()
const source=parsed.models.find(r=>r.id==='gpt-6-1-sol'),facts=parseEvidenceDetail(detail,source)
const failure=code=>Object.assign(Error(code),{code})
// The published generation: every detail check failed, so every model is missing its details.
const current=await collectModelEvidence({get:async path=>path==='/leaderboard.md'?index:Promise.reject(failure('EVIDENCE_HTTP_522'))})
assert.ok(current.models.every(r=>r.detailStatus==='missing'))
const older=earlier(current.provenance.sourceUpdatedAt)
const verified=[source.id,...current.models.filter(r=>r.id!==source.id).slice(0,2).map(r=>r.id)]
// Restored models come back in the current file's order.
const expectedRestored=current.models.filter(r=>verified.includes(r.id)).map(r=>r.id)
// The historical snapshot: the previous generation, where those models had verified details.
// The first one scored differently then, so a restored record must not inherit the old score.
const snapshot={...structuredClone(current),collectedAt:earlier(current.collectedAt),checkedAt:earlier(current.checkedAt),
 provenance:{...current.provenance,sourceUpdatedAt:older},
 models:current.models.map(row=>verified.includes(row.id)?
  {...row,sourceUpdatedAt:older,observedAt:earlier(row.observedAt),detailStatus:'ok',score:row.score-1,categories:{...facts.categories,综合:row.score-1},categoryRanks:facts.categoryRanks,evaluations:facts.evaluations,prices:facts.prices,context:facts.context,openWeight:facts.openWeight}
  :{...row,sourceUpdatedAt:older,observedAt:earlier(row.observedAt)})}
assert.ok(validModelEvidence(snapshot))
const newer=new Date(Date.parse(current.provenance.sourceUpdatedAt)+DAY).toISOString()
const indexFields=['id','name','provider','url','score','rank','rankingNote','releaseDate','priceSummary','sourceUpdatedAt']
const detailFields=['categories','categoryRanks','evaluations','prices','context','openWeight']
const SHA='12cce66db91ef0c21bae8abb0a86500b7aafdbc0'

test('verified details from an older snapshot return as stale while the leaderboard stays current',()=>{
 const {data,restored,skipped}=restoreEvidenceDetails(current,snapshot)
 assert.ok(validModelEvidence(data))
 assert.deepEqual(restored,expectedRestored)
 for(const id of verified){
  const before=current.models.find(r=>r.id===id),after=data.models.find(r=>r.id===id),prior=snapshot.models.find(r=>r.id===id)
  assert.equal(after.detailStatus,'stale')
  assert.equal(after.detailSourceUpdatedAt,older)
  assert.equal(after.observedAt,prior.observedAt)
  for(const key of detailFields)assert.deepEqual(after[key],prior[key])
  for(const key of indexFields)assert.deepEqual(after[key],before[key])
 }
 // The first restored model kept its new score; the details still show the old one.
 assert.equal(data.models.find(r=>r.id===source.id).score,source.score)
 assert.equal(data.models.find(r=>r.id===source.id).categories['综合'],source.score-1)
 // The mini program rejects a file whose records disagree with the provenance.
 assert.ok(data.models.every(r=>r.sourceUpdatedAt===data.provenance.sourceUpdatedAt))
 for(const row of data.models.filter(r=>!restored.includes(r.id)))assert.deepEqual(row,current.models.find(r=>r.id===row.id))
 // The other models are in the snapshot too, but without verified details.
 assert.deepEqual(skipped,{unmatched:[],identityMismatch:[],noVerifiedDetails:current.models.filter(r=>!verified.includes(r.id)).map(r=>r.id),newerThanCurrent:[]})
 // Only the models are rewritten; the file's own collection record is untouched.
 assert.deepEqual({...data,models:[]},{...current,models:[]})
})

test('no matching model, a changed identity, empty details or a newer snapshot leave the result exactly as it is',()=>{
 const without=(...ids)=>({...structuredClone(snapshot),models:snapshot.models.filter(r=>!ids.includes(r.id))})
 const variants={
  'no matching model':without(...verified),
  // A changed identity only rules out that one model; the others still match.
  'same id, different name':[{...structuredClone(snapshot),models:snapshot.models.map(r=>r.id===source.id?{...r,name:r.name+' (preview)'}:r)},[verified[1],verified[2]]],
  'same id, different provider':[{...structuredClone(snapshot),models:snapshot.models.map(r=>r.id===source.id?{...r,provider:'Other'}:r)},[verified[1],verified[2]]],
  'details are missing':{...structuredClone(snapshot),models:snapshot.models.map(r=>verified.includes(r.id)?{...r,detailStatus:'missing',categories:{},categoryRanks:undefined,evaluations:[],prices:[]}:r)},
  'details are empty':{...structuredClone(snapshot),models:snapshot.models.map(r=>verified.includes(r.id)?{...r,evaluations:[]}:r)},
  'details are withdrawn':{...structuredClone(snapshot),models:snapshot.models.map(r=>verified.includes(r.id)?{...r,detailStatus:'withdrawn'}:r)},
  'snapshot generation is newer than the current one':{...structuredClone(snapshot),provenance:{...snapshot.provenance,sourceUpdatedAt:newer},models:snapshot.models.map(r=>({...r,sourceUpdatedAt:newer}))},
  'nothing is missing':{...structuredClone(current),models:current.models.map(r=>({...r,detailStatus:'ok'}))},
 }
 for(const [label,entry] of Object.entries(variants)){
  const [variant,expected=[]]=Array.isArray(entry)?entry:[entry]
  const {data,restored}=restoreEvidenceDetails(current,variant)
  assert.deepEqual(restored,expected,label)
  // Every model that was not restored is byte-for-byte the published record.
  for(const row of data.models.filter(r=>!restored.includes(r.id)))assert.deepEqual(row,current.models.find(r=>r.id===row.id),label)
  if(!expected.length)assert.deepEqual(data,current,label)
  assert.deepEqual(data.models.filter(r=>restored.includes(r.id)).map(r=>r.id),expected,label)
 }
})

test('the file restore writes only what it restored, and an empty input reads and writes nothing',async()=>{
 const root=await mkdtemp(join(tmpdir(),'evidence-restore-'))
 const saved=console.log;console.log=()=>{}
 try{
  await mkdir(join(root,'src/data'),{recursive:true})
  const file=join(root,'src/data/model-evidence.json'),text=JSON.stringify(current)+'\n'
  await writeFile(file,text)
  // The workflow's default: no revision at all.
  assert.equal((await restoreEvidenceFromSnapshot({root})).skipped,true)
  assert.equal((await restoreEvidenceFromSnapshot({root,revision:''})).skipped,true)
  assert.equal((await restoreEvidenceFromSnapshot({root,revision:'   '})).skipped,true)
  assert.equal(await readFile(file,'utf8'),text)
  // Nothing matches: the file keeps its exact bytes.
  const empty=await restoreEvidenceFromSnapshot({root,revision:SHA,snapshot:{...snapshot,models:snapshot.models.filter(r=>!verified.includes(r.id))}})
  assert.deepEqual(empty.restored,[])
  assert.equal(await readFile(file,'utf8'),text)
  // A dry run reports without writing.
  const dry=await restoreEvidenceFromSnapshot({root,revision:SHA,snapshot,dryRun:true})
  assert.deepEqual(dry.restored,expectedRestored);assert.equal(dry.missingBefore,current.models.length);assert.equal(dry.missingAfter,current.models.length-verified.length)
  assert.equal(await readFile(file,'utf8'),text)
  // A rejected input or snapshot never reaches the file.
  for(const [options,code] of [[{revision:'12cce66db9'},/REVISION_INVALID/],[{revision:SHA,snapshot:{...snapshot,models:[]}},/SNAPSHOT_INVALID/],[{revision:SHA,snapshot,profile:'news'},/PROFILE_INVALID/]])
   await assert.rejects(restoreEvidenceFromSnapshot({root,...options}),code)
  assert.equal(await readFile(file,'utf8'),text)
  // The real write.
  const summary=await restoreEvidenceFromSnapshot({root,revision:SHA,snapshot,profile:'research'})
  assert.deepEqual(summary.restored,expectedRestored)
  const written=JSON.parse(await readFile(file,'utf8'))
  assert.ok(validModelEvidence(written))
  assert.deepEqual(written,restoreEvidenceDetails(current,snapshot).data)
 }finally{console.log=saved;await rm(root,{recursive:true,force:true})}
})

test('a revision is only ever a full object name',async()=>{
 for(const revision of ['12cce66db9','main','--upload-pack=touch /tmp/pwned','12cce66db91ef0c21bae8abb0a86500b7aafdbc0;id',undefined,null,42])
  await assert.rejects(readEvidenceSnapshot(revision),/REVISION_INVALID/)
})

test('the snapshot fetch authenticates with the checkout\'s own SSH configuration and leaves the checkout shallow',async()=>{
 const run=promisify(execFile),git=(cwd,args)=>run('git',['-C',cwd,...args])
 const root=await realpath(await mkdtemp(join(tmpdir(),'evidence-ssh-')))
 const savedSsh=process.env.GIT_SSH_COMMAND
 try{
  const work=join(root,'work'),remote=join(root,'remote.git'),site=join(root,'site')
  const key=join(root,'deploy-key'),log=join(root,'ssh.log'),denied=join(root,'denied.log')
  // A history whose older commit holds the snapshot; the newer one no longer has it.
  const older={collectedAt:'2026-01-02T00:00:00.000Z',marker:'older generation'}
  await mkdir(join(work,'public/radar'),{recursive:true})
  await run('git',['init','--quiet','-b','main',work])
  const commit=async(message,content)=>{
   await writeFile(join(work,'public/radar/model-evidence.json'),JSON.stringify(content))
   await git(work,['add','-A'])
   await git(work,['-c','user.name=test','-c','user.email=test@example.com','-c','commit.gpgsign=false','commit','--quiet','-m',message])
  }
  await commit('snapshot',older)
  const revision=(await git(work,['rev-parse','HEAD'])).stdout.trim()
  assert.match(revision,/^[0-9a-f]{40}$/)
  await commit('next',{...older,marker:'current generation'})
  await run('git',['clone','--quiet','--bare',work,remote])
  // The server hands out the named object, as GitHub does.
  await git(remote,['config','uploadpack.allowAnySHA1InWant','true'])
  // The checkout the workflow makes: shallow, with an SSH origin.
  await run('git',['clone','--quiet','--depth=1','file://'+remote,site])
  await git(site,['remote','set-url','origin','ssh://git@evidence.invalid'+remote])
  await writeFile(key,'not-a-real-key')
  // Stands in for ssh: records how it was called, then runs the command git asks for.
  await writeFile(join(root,'ssh'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nfor last; do :; done\nexec sh -c "$last"\n`,{mode:0o755})
  await writeFile(join(root,'denied-ssh'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${denied}'\nexit 1\n`,{mode:0o755})
  // GIT_SSH_COMMAND wins over core.sshCommand, so an inherited one must not be used.
  process.env.GIT_SSH_COMMAND=join(root,'denied-ssh')
  // An SSH origin with no key configured is reported, not attempted and failed.
  await assert.rejects(readEvidenceSnapshot(revision,{site}),/EVIDENCE_RESTORE_SSH_CONFIG_MISSING/)
  await assert.rejects(access(denied),{code:'ENOENT'})
  // With the checkout's command the fetch goes through ssh with that key.
  await git(site,['config','core.sshCommand',join(root,'ssh')+' -i '+key])
  assert.deepEqual(await readEvidenceSnapshot(revision,{site}),older)
  const calls=await readFile(log,'utf8')
  assert.match(calls,new RegExp('-i '+key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')))
  assert.match(calls,/git@evidence\.invalid/)
  await assert.rejects(access(denied),{code:'ENOENT'})
  // The checkout itself is untouched: same commit, same shallow boundary, same config.
  assert.equal((await git(site,['rev-parse','HEAD'])).stdout.trim(),(await git(work,['rev-parse','HEAD'])).stdout.trim())
  assert.match(await readFile(join(site,'.git/shallow'),'utf8'),/^[0-9a-f]{40}\n$/)
  assert.equal((await git(site,['rev-list','--count','HEAD'])).stdout.trim(),'1')
  assert.match((await git(site,['config','--get','remote.origin.url'])).stdout,new RegExp('^ssh://git@evidence\\.invalid'))
  // A remote that needs no key is read exactly as before, with no ssh call.
  await git(site,['config','--unset','core.sshCommand'])
  await git(site,['remote','set-url','origin','file://'+remote])
  await rm(log)
  assert.deepEqual(await readEvidenceSnapshot(revision,{site}),older)
  await assert.rejects(access(log),{code:'ENOENT'})
 }finally{
  if(savedSsh===undefined)delete process.env.GIT_SSH_COMMAND;else process.env.GIT_SSH_COMMAND=savedSsh
  await rm(root,{recursive:true,force:true})
 }
})

test('a restored file is retained on the next failed check and replaced by the next verified one',async()=>{
 const restored=restoreEvidenceDetails(current,snapshot).data,prior=snapshot.models.find(r=>r.id===source.id)
 const offline=async path=>path==='/leaderboard.md'?index:Promise.reject(failure('EVIDENCE_HTTP_522'))
 const failed=await collectModelEvidence({previous:restored,get:offline}),kept=failed.models.find(r=>r.id===source.id)
 assert.ok(validModelEvidence(failed))
 assert.equal(kept.detailStatus,'stale');assert.equal(kept.detailSourceUpdatedAt,older);assert.equal(kept.observedAt,prior.observedAt)
 assert.deepEqual(kept.evaluations,prior.evaluations);assert.equal(kept.score,source.score)
 // A second failure does not drift the times.
 const again=await collectModelEvidence({previous:failed,get:offline}),twice=again.models.find(r=>r.id===source.id)
 assert.equal(twice.detailSourceUpdatedAt,older);assert.equal(twice.observedAt,prior.observedAt)
 // A verified detail page replaces everything.
 const fresh=await collectModelEvidence({previous:again,get:async path=>path==='/leaderboard.md'?index:path==='/leaderboard/'+source.id+'.md'?detail:Promise.reject(failure('EVIDENCE_HTTP_522'))})
 const model=fresh.models.find(r=>r.id===source.id)
 assert.ok(validModelEvidence(fresh))
 assert.equal(model.detailStatus,'ok');assert.equal(model.detailSourceUpdatedAt,undefined)
 assert.deepEqual(model.evaluations,facts.evaluations);assert.equal(model.categories['综合'],source.score)
})

test('the restore step is a manual, explicit switch placed between bootstrap and collection',async()=>{
 const workflow=parse(await readFile('.github/workflows/collect.yml','utf8')),on=workflow.on??workflow.true
 assert.equal(on.workflow_dispatch.inputs.restore_evidence_from.default,'')
 const steps=workflow.jobs.collect.steps,named=name=>steps.findIndex(step=>step.name===name)
 const step=steps.find(s=>s.name==='Restore verified evidence details from a historical snapshot')
 assert.ok(step)
 assert.match(step.if,/github\.event_name == 'workflow_dispatch'/)
 assert.match(step.if,/inputs\.restore_evidence_from != ''/)
 assert.match(step.if,/!inputs\.heartbeat/)
 assert.match(step.run,/restore-evidence-from-snapshot\.mjs/)
 assert.ok(named('Restore validated public state')<steps.indexOf(step)&&steps.indexOf(step)<named('Collect and validate isolated candidate'))
 // The run must keep its standard hosted runner and must not run the test suite.
 assert.equal(workflow.jobs.collect['runs-on'],'ubuntu-latest')
 assert.ok(!/npm test/.test(step.run))
})
