import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {access,chmod,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {pathToFileURL} from 'node:url'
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
const git=promisify(execFile)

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

// A published state as the workflow leaves it: a shallow checkout of the data
// repository whose origin is one commit ahead of the snapshot, with the
// credentials actions/checkout wrote into its local config.
const sshCommand='/usr/bin/ssh -i "$RUNNER_TEMP/deploy-key" -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$RUNNER_TEMP/deploy-key_known_hosts"'
const tokenHeader='AUTHORIZATION: basic c2VjcmV0'
const publishedSite=async root=>{
 const origin=join(root,'origin.git'),work=join(root,'work'),site=join(root,'site')
 await git('git',['init','--bare','--quiet',origin])
 await git('git',['-C',origin,'config','uploadpack.allowAnySHA1InWant','true'])
 await git('git',['init','--quiet',work])
 await mkdir(join(work,'public/radar'),{recursive:true})
 const commit=async text=>{
  await writeFile(join(work,'public/radar/model-evidence.json'),text+'\n')
  await git('git',['-C',work,'add','-A'])
  await git('git',['-C',work,'-c','user.name=Test','-c','user.email=test@example.invalid','commit','--quiet','-m',text])
  return (await git('git',['-C',work,'rev-parse','HEAD'])).stdout.trim()
 }
 const snapshot=await commit('{"generation":"snapshot"}')
 await commit('{"generation":"published"}')
 await git('git',['-C',work,'push','--quiet',origin,'HEAD:refs/heads/master'])
 await git('git',['clone','--quiet','--depth=1',pathToFileURL(origin).href,site])
 await git('git',['-C',site,'config','--local','core.sshCommand',sshCommand])
 await git('git',['-C',site,'config','--local','http.https://github.com/.extraheader',tokenHeader])
 return {site,origin,snapshot}
}
// A stand-in for git that records every command line before running the real one.
const recordingGit=async(root,{failFetch}={})=>{
 const bin=join(root,'bin'),log=join(root,'git-calls.log'),real=(await git('which',['git'])).stdout.trim()
 await mkdir(bin)
 const script=[
  '#!/usr/bin/env node',
  "const {appendFileSync}=require('node:fs');const {spawnSync}=require('node:child_process')",
  'const args=process.argv.slice(2)',
  "appendFileSync(process.env.GIT_SHIM_LOG,JSON.stringify(args)+'\\n')",
  ...(failFetch?[`if(args.includes('fetch')){process.stderr.write(${JSON.stringify(failFetch)});process.exit(128)}`]:[]),
  "const run=spawnSync(process.env.GIT_REAL,args,{stdio:'inherit'})",
  'process.exit(run.status??1)',
 ].join('\n')+'\n'
 await writeFile(join(bin,'git'),script);await chmod(join(bin,'git'),0o755)
 return {log,env:{...process.env,PATH:bin+':'+process.env.PATH,GIT_SHIM_LOG:log,GIT_REAL:real}}
}
const withEnv=async(env,run)=>{const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);try{return await run()}finally{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v}}}
const missing=path=>access(path).then(()=>false,()=>true)

test('the snapshot is read through a throwaway repository that borrows the checkout credentials',async()=>{
 const root=await mkdtemp(join(tmpdir(),'evidence-snapshot-'))
 try{
  const {site,snapshot}=await publishedSite(root)
  const head=(await git('git',['-C',site,'rev-parse','HEAD'])).stdout.trim()
  const objects=(await git('git',['-C',site,'count-objects','-v'])).stdout
  assert.equal((await git('git',['-C',site,'rev-parse','--is-shallow-repository'])).stdout.trim(),'true')
  const shim=await recordingGit(root)
  const value=await withEnv(shim.env,()=>readEvidenceSnapshot(snapshot,{site}))
  assert.deepEqual(value,{generation:'snapshot'})
  const calls=(await readFile(shim.log,'utf8')).trim().split('\n').map(line=>JSON.parse(line))
  const fetch=calls.filter(args=>args.includes('fetch'))
  assert.equal(fetch.length,1)
  // The checkout's deploy key and token are passed to the fetch, not left behind.
  const [args]=fetch,passed=args.filter((arg,i)=>args[i-1]==='-c')
  assert.ok(passed.some(arg=>arg.toLowerCase()==='core.sshcommand='+sshCommand.toLowerCase()),JSON.stringify(passed))
  assert.ok(passed.includes('http.https://github.com/.extraheader='+tokenHeader),JSON.stringify(passed))
  // The fetch runs in the throwaway repository, which is removed afterwards.
  const store=args[args.indexOf('-C')+1]
  assert.notEqual(store,site);assert.ok(await missing(store))
  // The shallow checkout is untouched: same head, still shallow, no historical commit.
  assert.equal((await git('git',['-C',site,'rev-parse','HEAD'])).stdout.trim(),head)
  assert.equal((await git('git',['-C',site,'rev-parse','--is-shallow-repository'])).stdout.trim(),'true')
  assert.equal((await git('git',['-C',site,'count-objects','-v'])).stdout,objects)
  await assert.rejects(git('git',['-C',site,'cat-file','-e',snapshot+'^{commit}']))
 }finally{await rm(root,{recursive:true,force:true})}
})

test('a failed fetch reports what git said, with credentials masked',async()=>{
 const root=await mkdtemp(join(tmpdir(),'evidence-snapshot-'))
 try{
  const {site,snapshot}=await publishedSite(root)
  // What git prints when the key is refused or the revision is not served.
  const failure="git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\nfatal: unable to access 'https://x-access-token:supersecret@example.invalid/repo.git/': The requested URL returned error: 403\nremote: Authorization: basic c2VjcmV0\n"
  const shim=await recordingGit(root,{failFetch:failure})
  const error=await withEnv(shim.env,()=>readEvidenceSnapshot(snapshot,{site}).then(()=>null,error=>error))
  assert.ok(error instanceof Error)
  assert.match(error.message,/^EVIDENCE_RESTORE_REVISION_UNAVAILABLE/)
  assert.match(error.message,/Permission denied \(publickey\)/)
  assert.match(error.message,/The requested URL returned error: 403/)
  assert.match(error.message,/<redacted>@example\.invalid/)
  assert.doesNotMatch(error.message,/supersecret|c2VjcmV0/)
  // The real git, no shim: a remote that is not there still explains itself.
  const gone=join(root,'no-such-repo')
  await git('git',['-C',site,'remote','set-url','origin',gone])
  await assert.rejects(readEvidenceSnapshot(snapshot,{site}),error=>{
   assert.match(error.message,/^EVIDENCE_RESTORE_REVISION_UNAVAILABLE/)
   assert.ok(error.message.includes(gone),error.message)
   assert.ok(error.message.trim().length>'EVIDENCE_RESTORE_REVISION_UNAVAILABLE'.length)
   return true
  })
 }finally{await rm(root,{recursive:true,force:true})}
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
