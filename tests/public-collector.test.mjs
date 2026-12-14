import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,mkdir,writeFile,access,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve} from 'node:path'
import {parse} from 'yaml'
import {practiceResourcesDue} from '../scripts/collect-practice-resources.mjs'
import {bootstrapPublicData} from '../scripts/bootstrap-public-data.mjs'
import {hasMatchingAaArchive} from '../scripts/aa-source-proof.mjs'
import {collectionHealthReport,isPublicSnapshotHealthy} from '../scripts/check-collection-health.mjs'
import {chooseScope} from '../scripts/choose-collection-scope.mjs'
import {nextRetryTime,buildSourceHealth} from '../scripts/collection-state.mjs'
import {aihotArticle} from '../src/domain/aihot.mjs'
const expected=JSON.parse(await readFile('tests/fixtures/publication-payloads.json','utf8'))
test('bootstrap accepts only validated published state and excludes independently managed operations',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'public-collector-'))
 try{
  const source=resolve(root,'state/data-site/public/radar');await mkdir(source,{recursive:true})
  for(const [name,value] of Object.entries(expected))await writeFile(resolve(source,name),JSON.stringify(value))
  await writeFile(resolve(source,'operations-config-v5.json'),'{}')
  const result=await bootstrapPublicData({root});assert.equal(result.generatedAt,expected['manifest.json'].generatedAt)
  const snapshot=JSON.parse(await readFile(resolve(root,'src/data/snapshot.json'),'utf8'));assert.equal(snapshot.collectedAt,expected['snapshot.json'].collectedAt);assert.deepEqual(snapshot.intelligence,expected['intelligence.json'])
  await assert.rejects(()=>access(resolve(root,'public/radar/operations-config-v5.json')))
  await writeFile(resolve(source,'health.json'),'{}');await assert.rejects(()=>bootstrapPublicData({root}),/HEALTH/)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('a cold or contradictory AA archive cannot be treated as verified source evidence',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'aa-proof-'))
 try{assert.equal(await hasMatchingAaArchive(root),false);await mkdir(resolve(root,'src/data'),{recursive:true});await mkdir(resolve(root,'docs/accuracy-audit/raw'),{recursive:true});await writeFile(resolve(root,'src/data/latest-benchmark.json'),JSON.stringify(expected['latest-benchmark.json']));await writeFile(resolve(root,'docs/accuracy-audit/raw/aa-current.html'),'<html>Sign in</html>');assert.equal(await hasMatchingAaArchive(root),false)}finally{await rm(root,{recursive:true,force:true})}
})
test('public collection uses standard hosted runners, no private checkout, no client build and no general write token',async()=>{
 const workflow=parse(await readFile('.github/workflows/collect.yml','utf8')),job=workflow.jobs.collect
 assert.equal(job['runs-on'],'ubuntu-latest');assert.equal(workflow.permissions.contents,'read');assert.equal(workflow.concurrency['cancel-in-progress'],false)
 for(const step of job.steps){assert.notEqual(step.with?.repository,'pursuerlin/miniapp-ai-radar');assert.ok(!/build:mp-weixin|vue-tsc|npm test/.test(step.run||''))}
 const publisher=job.steps.find(s=>s.name==='Checkout currently published state');assert.equal(publisher.with.repository,'pursuerlin/miniapp-ai-radar-data');assert.match(publisher.with['ssh-key'],/DATA_REPO_DEPLOY_KEY/)
 const verify=job.steps.findIndex(s=>s.name==='Verify deployed public contents')
 const report=job.steps.findIndex(s=>s.name==='Report selected source health')
 assert.ok(verify>=0&&report>verify)
 assert.match(job.steps[report].env.AUTOMATIC_COLLECTION,/schedule.*heartbeat/)
})

test('public data sync preserves the independently published v6 comparison policy',async()=>{
 const {mkdtemp,mkdir,writeFile,readFile,rm}=await import('node:fs/promises')
 const {tmpdir}=await import('node:os'),{resolve}=await import('node:path')
 const {syncPublicRadar}=await import('../scripts/sync-public-radar.mjs')
 const root=await mkdtemp(resolve(tmpdir(),'collector-v6-'))
 try{const from=resolve(root,'from'),to=resolve(root,'to');await mkdir(from);await mkdir(to);await writeFile(resolve(from,'snapshot.json'),'new');await writeFile(resolve(to,'operations-config-v6.json'),'published-policy');await syncPublicRadar(from,to);assert.equal(await readFile(resolve(to,'operations-config-v6.json'),'utf8'),'published-policy')}finally{await rm(root,{recursive:true,force:true})}
})

test('verified automatic runs warn on recoverable source failures and fail on sustained degradation',()=>{
 const now=Date.parse('2026-11-21T08:00:00Z')
 const health={collection:{tasks:{media:{status:'ok'},research:{status:'stale',errorCode:'EVIDENCE_VERSION_MISMATCH'},catalog:{status:'skipped'}}},
  sourceHealth:{media:{qualityFailures:2,quality:{partial:true,errorCode:'METADATA_DOCUMENT_SCHEMA_CHANGED',boards:6,staleBoards:0,publicBenchmarkErrors:0}},
   research:{consecutiveFailures:1},catalog:{consecutiveFailures:7}}}
 const warning=collectionHealthReport(health,{automatic:true,now})
 assert.equal(warning.status,'degraded')
 assert.deepEqual(warning.issues.map(issue=>[issue.id,issue.code,issue.blocking]),[
  ['media','METADATA_DOCUMENT_SCHEMA_CHANGED',false],['research','EVIDENCE_VERSION_MISMATCH',false],
 ])
 assert.equal(collectionHealthReport(health,{now}).status,'failed')
 // Three degraded collections inside one refresh window are not a sustained degradation.
 health.sourceHealth.media.qualityFailures=3
 assert.equal(collectionHealthReport(health,{automatic:true,now}).status,'degraded')
 health.sourceHealth.media.sustainedFailures=2
 assert.equal(collectionHealthReport(health,{automatic:true,now}).status,'degraded')
 health.sourceHealth.media.sustainedFailures=3
 assert.equal(collectionHealthReport(health,{automatic:true,now}).status,'failed')
 health.sourceHealth.media.sustainedFailures=4
 assert.equal(collectionHealthReport(health,{automatic:true,now}).status,'degraded')
 health.sourceHealth.media.quality.errorCode='METADATA_TARGET_UNVERIFIED'
 health.sourceHealth.media.sustainedFailures=3
 assert.equal(collectionHealthReport(health,{automatic:true,now}).status,'failed')
 health.sourceHealth.media.sustainedFailures=4
 assert.equal(collectionHealthReport(health,{automatic:true,now}).status,'degraded')
 health.sourceHealth.media.quality.errorCode='METADATA_DOCUMENT_SCHEMA_CHANGED'
 health.sourceHealth.media.quality.staleBoards=1
 assert.equal(collectionHealthReport(health,{automatic:true,now}).status,'failed')
 health.sourceHealth.media.qualityFailures=0
 health.sourceHealth.media.sustainedFailures=0
 health.sourceHealth.research={consecutiveFailures:4,quality:{records:100,details:98}}
 assert.equal(collectionHealthReport(health,{automatic:true,now}).issues.find(issue=>issue.id==='research').blocking,false)
 health.sourceHealth.research.quality.details=89
 assert.equal(collectionHealthReport(health,{automatic:true,now}).issues.find(issue=>issue.id==='research').blocking,true)
 health.collection.tasks.intelligence={status:'stale'}
 health.sourceHealth.intelligence={lastSuccessAt:'2026-11-21T04:59:00Z',consecutiveFailures:1}
 assert.equal(collectionHealthReport(health,{automatic:true,now}).issues.find(issue=>issue.id==='intelligence').blocking,true)
})

test('transient upstream document differences do not escalate; sustained ones fail once',()=>{
 const boards=[{id:'text-to-image',status:'ok',rows:[{id:'a'}]},{id:'image-editing',status:'ok',rows:[{id:'b'}]}]
 const media=(code,stale=false)=>({boards:boards.map(b=>stale&&b.id==='image-editing'?{...b,status:'stale'}:b),metadata:{errors:code?[{key:'k',code,documentSource:'google'}]:[]}})
 const step=(previous,at,payload,status='ok')=>{
  const sourceHealth=buildSourceHealth({tasks:{media:{status,collectedAt:at,checkedAt:at,completedAt:at}},previousManifest:{sourceHealth:previous},payloads:{media:payload}})
  const report=collectionHealthReport({collection:{tasks:{media:{status,collectedAt:at}}},sourceHealth},{automatic:true,now:Date.parse(at)})
  return {state:sourceHealth.media,status:report.status,blocking:report.issues.some(issue=>issue.blocking)}
 }
 const minutes=n=>new Date(Date.parse('2026-12-14T04:03:27Z')+n*60000).toISOString()
 // The real 2026-12-14 episode: three degraded collections in 95 minutes, then upstream recovered.
 let state={}
 for(const [offset,code,status] of [[0,'METADATA_DOCUMENT_SCHEMA_CHANGED'],[30,'METADATA_DOCUMENT_SCHEMA_CHANGED','skipped'],[44,'METADATA_DOCUMENT_SCHEMA_CHANGED'],[95,'METADATA_DOCUMENT_SCHEMA_CHANGED'],[164,null]]){
  const result=step(state,minutes(offset),media(code),status)
  assert.equal(result.status,status==='skipped'?'healthy':code?'degraded':'healthy',`at +${offset}m`)
  assert.equal(result.blocking,false,`at +${offset}m`)
  // A run that does not collect media neither counts nor clears a strike.
  if(status==='skipped')assert.equal(result.state.sustainedFailures,1)
  state={media:result.state}
 }
 assert.deepEqual([state.media.qualityFailures,state.media.sustainedFailures],[0,0])
 // A real upstream change: only strikes a full refresh window apart count, and it fails exactly once.
 state={};const outcomes=[]
 for(const offset of [0,10,40,100,280,640,1000,1360]){
  const result=step(state,minutes(offset),media('METADATA_DOCUMENT_SCHEMA_CHANGED'))
  outcomes.push([result.state.qualityFailures,result.state.sustainedFailures,result.blocking])
  state={media:result.state}
 }
 assert.deepEqual(outcomes,[[1,1,false],[2,1,false],[3,1,false],[4,1,false],[5,1,false],[6,2,false],[7,3,true],[8,4,false]])
 // The window boundary is exact: a strike one minute early does not count.
 const early=step({media:step({},minutes(0),media('METADATA_DOCUMENT_SCHEMA_CHANGED')).state},minutes(359),media('METADATA_DOCUMENT_SCHEMA_CHANGED'))
 const onTime=step({media:early.state},minutes(360),media('METADATA_DOCUMENT_SCHEMA_CHANGED'))
 assert.deepEqual([early.state.sustainedFailures,onTime.state.sustainedFailures],[1,2])
 // Real data problems keep escalating on the third consecutive collection.
 for(const [code,stale] of [['METADATA_DOCUMENT_SCHEMA_CHANGED',true],['METADATA_REQUEST_FAILED',false]]){
  state={}
  for(const offset of [0,10,40,100]){
   const result=step(state,minutes(offset),media(code,stale))
   assert.equal(result.blocking,offset>=40,`${code} at +${offset}m`)
   state={media:result.state}
  }
 }
})

test('the public health summary keeps inherited partial sources visible',()=>{
 const snapshot={datasets:[{status:'ok',freshness:'fresh'}],sourceHealth:{media:{status:'ok',quality:{partial:true}}},
  collection:{tasks:{media:{status:'skipped'}}}}
 assert.equal(isPublicSnapshotHealthy(snapshot),false)
 assert.equal(collectionHealthReport(snapshot,{automatic:true}).status,'healthy')
 snapshot.sourceHealth.media.quality.partial=false
 assert.equal(isPublicSnapshotHealthy(snapshot),true)
 snapshot.intelligence={partial:true}
 assert.equal(isPublicSnapshotHealthy(snapshot),false)
})

test('AIHOT HTTP 567 reports degradation without failing automatic runs that retain usable research',()=>{
 const health={
  datasets:[{id:'research',status:'stale',freshness:'fresh'}],
  collection:{tasks:{research:{status:'stale',errorCode:'EVIDENCE_HTTP_567'}}},
  sourceHealth:{research:{consecutiveFailures:2,quality:{records:101,details:101}}},
 }
 const report=()=>collectionHealthReport(health,{automatic:true})
 const source=health.sourceHealth.research
 assert.equal(report().status,'degraded')
 source.consecutiveFailures=3
 assert.equal(report().status,'degraded')
 source.consecutiveFailures=4
 assert.deepEqual(report().issues,[{id:'research',label:'AIHOT 模型评测',code:'EVIDENCE_HTTP_567',blocking:false}])
 assert.equal(collectionHealthReport(health).status,'failed')
 health.datasets[0].freshness='stale'
 assert.equal(report().status,'failed')
 health.datasets[0].freshness='fresh'
 source.quality.details=20
 assert.equal(report().status,'failed')
})

test('scheduled full collection honors the research cooldown and preserves manual repair',()=>{
 const now='2026-12-01T03:03:00Z'
 const manifest={sourceHealth:{research:{
  status:'stale',errorCode:'EVIDENCE_HTTP_567',nextRetryAt:'2026-12-01T03:55:00Z',
 }}}
 const scheduled={eventName:'schedule',schedule:'37 0,12 * * *',manifest}
 const duringCooldown=chooseScope({...scheduled,now})
 assert.equal(duringCooldown.tasks,'catalog,intelligence,aa,livebench,media')
 assert.match(duringCooldown.reason,/等待重试/)
 assert.equal(chooseScope({...scheduled,now:'2026-12-01T03:55:00Z'}).tasks,'catalog,intelligence,aa,livebench,media,research')
 assert.equal(chooseScope({eventName:'workflow_dispatch',inputProfile:'research',manifest,now}).tasks,'research')
})

test('successive research outages increase the 567 cooldown and retain Retry-After',()=>{
 const retry=(consecutiveFailures,retryAfterAt)=>nextRetryTime({
  checkedAt:'2026-12-01T03:00:00Z',errorCode:'EVIDENCE_HTTP_567',consecutiveFailures,retryAfterAt,
 })
 assert.equal(retry(1),'2026-12-01T04:00:00.000Z')
 assert.equal(retry(4),'2026-12-01T06:00:00.000Z')
 assert.equal(retry(6),'2026-12-01T09:00:00.000Z')
 assert.equal(retry(1,'2026-12-01T11:00:00Z'),'2026-12-01T11:00:00.000Z')
})

test('practice delivery tracks listing schedules independently of the envelope timestamp',()=>{
 const now=Date.parse('2026-11-21T12:00:00Z')
 const data={checkedAt:new Date(now).toISOString(),skills:[{}],sources:['skills-trending:24h','trending:daily','trending:weekly'].map(id=>({id,status:'ok',checkedAt:new Date(now-3600000).toISOString()}))}
 assert.equal(practiceResourcesDue(data,{now}),false)
 data.sources[0].checkedAt=new Date(now-6*3600000).toISOString()
 assert.equal(practiceResourcesDue(data,{now}),true)
 data.sources[0].checkedAt=new Date(now-90*60_000).toISOString()
 data.sources[0].status='stale'
 assert.equal(practiceResourcesDue(data,{now}),true)
 data.sources[0].code='RATE_LIMIT'
 assert.equal(practiceResourcesDue(data,{now}),false)
})

test('future upstream publishedAt is clamped to discoveredAt or checkedAt without breaking validation',()=>{
 const now='2026-12-09T19:03:26.000Z'
 const base={id:'mit-1',title:'MIT study',summary:'summary',category:'paper',source:{name:'MIT News（RSS）'},links:{aihot:'https://aihot.news/items/mit-1',original:'https://news.mit.edu/mit-1'}}
 const clampedToDiscovered=aihotArticle({...base,publishedAt:'2026-12-09T19:20:00.000Z',discoveredAt:'2026-12-08T19:40:16.479Z'},now)
 assert.equal(clampedToDiscovered.sourcePublishedAt,'2026-12-09T19:20:00.000Z')
 assert.equal(clampedToDiscovered.publishedAt,'2026-12-08T19:40:16.479Z')
 assert.equal(clampedToDiscovered.datePrecision,'discovered')
 const clampedToChecked=aihotArticle({...base,publishedAt:'2026-12-09T19:20:00.000Z',discoveredAt:'2026-12-09T19:15:00.000Z'},now)
 assert.equal(clampedToChecked.publishedAt,now)
 assert.equal(clampedToChecked.datePrecision,'collected')
})
