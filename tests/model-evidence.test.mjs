import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parseEvidenceIndex,parseEvidenceDetail,collectModelEvidence,collectModelEvidenceFile,createEvidenceClient} from '../scripts/collect-model-evidence.mjs'
import {validModelEvidence,evidenceRows,mergeEvidence,evidenceComparisons,evidenceDelivery,evidenceDetailStates} from '../src/domain/model-evidence.mjs'
import {researchTask} from '../scripts/refresh-data.mjs'
import {buildSourceHealth} from '../scripts/collection-state.mjs'
import {collectionHealthReport} from '../scripts/check-collection-health.mjs'
import {parseGenEval,parseVBench,collectPublicBenchmarks} from '../scripts/collect-public-benchmarks.mjs'
import {validPublicBenchmarks,mergePublicBenchmarks} from '../src/domain/public-benchmarks.mjs'
const fixture=async name=>readFile(new URL('./fixtures/model-evidence/'+name,import.meta.url),'utf8')
const index=await fixture('index.md'),detail=await fixture('detail.md'),parsed=parseEvidenceIndex(index),row=parsed.models.find(r=>r.id==='gpt-6-1-sol'),facts=parseEvidenceDetail(detail,row)
const get=async path=>{if(path==='/leaderboard.md')return index;if(path==='/leaderboard/gpt-6-1-sol.md')return detail;throw Object.assign(Error(),{code:'EVIDENCE_ACCESS_CHALLENGE'})}
const data=await collectModelEvidence({get:async path=>path==='/leaderboard.md'?index:path.endsWith('/gpt-6-1-sol.md')?detail:Promise.reject(Object.assign(Error(),{code:'EVIDENCE_DETAILS_INVALID'}))})
test('official Markdown keeps original scores, configurations and conditional prices',()=>{
 assert.equal(parsed.models.length,98);assert.equal(facts.evaluations.length,56);assert.equal(facts.categoryRanks['科研'],5);assert.ok(facts.prices.some(p=>p.includes('272K')));assert.ok(facts.evaluations.some(e=>e.notes.includes('Max 推理')));assert.equal(facts.evaluations.filter(e=>e.evaluator==='Artificial Analysis').length,15);assert.ok(validModelEvidence(data))
})
test('the revised official scoring description is accepted; unsupported descriptions still fail',async()=>{
 const revised=index.replace(/^只用第三方[^\n]+/m,'只用第三方评测机构自己实测的成绩，厂商自报分数不计；各领域折算后按权重加总：编程 38%、科研 19%、专业办公 19%、知识问答 14%、真人盲选 10%。评分不是正确率。')
 assert.notEqual(revised,index)
 const read=source=>async path=>path==='/leaderboard.md'?source:get(path)
 assert.ok(validModelEvidence(await collectModelEvidence({get:read(revised)})))
 const unverified=revised.replace('各领域折算后按权重加总','各领域成绩直接相加')
 await assert.rejects(collectModelEvidence({get:read(unverified)}),/EVIDENCE_METHOD_UNVERIFIED/)
})
test('reject identity/version mismatch, truncated detail and numeric schema drift',()=>{
 assert.throws(()=>parseEvidenceDetail(detail,{...row,provider:'other'}),/IDENTITY/)
 assert.throws(()=>parseEvidenceDetail(detail,{...row,sourceUpdatedAt:'2026-11-16T12:10:00.000Z'}),/VERSION/)
 assert.throws(()=>parseEvidenceDetail(detail.replace('| 综合 | 9 | 70.1 | 56 |','| 综合 | 9 | 70.1 | 57 |'),row),/COVERAGE/)
 assert.throws(()=>parseEvidenceIndex(index.replace('共 93 个模型','共 94 个模型')),/COVERAGE/)
})
test('challenge stops requests and saves partial generation; old details are not relabeled',async()=>{
 let calls=0;const result=await collectModelEvidence({get:async path=>{calls++;return get(path)}})
 assert.equal(calls,2);assert.equal(result.status,'partial');assert.equal(result.models.filter(r=>r.detailStatus==='ok').length,0)
 const retained=await collectModelEvidence({previous:data,get});assert.ok(retained.models.find(r=>r.id===row.id).evaluations.length===56)
 assert.ok(retained.errors.some(e=>e.code==='EVIDENCE_FINAL_CHECK_DEFERRED'))
})
test('positively changed final index invalidates the run',async()=>{
 let reads=0;await assert.rejects(collectModelEvidence({get:async path=>path==='/leaderboard.md'?(++reads===1?index:index.replace('79.8','79.9')):Promise.reject(Object.assign(Error(),{code:'EVIDENCE_DETAILS_INVALID'}))}),/VERSION_CHANGED/)
})
test('http challenge, status and ETag are handled without executing scripts',async()=>{
 const challenge=createEvidenceClient({wait:async()=>{},fetcher:async()=>new Response('<script>blocked</script>')});await assert.rejects(challenge('/leaderboard.md'),/ACCESS_CHALLENGE/)
 let n=0;const client=createEvidenceClient({wait:async()=>{},fetcher:async(_,options)=>{if(n++){assert.equal(options.headers['If-None-Match'],'abc');return new Response(null,{status:304})}return new Response(index,{headers:{etag:'abc'}})}});assert.equal(await client('/leaderboard.md'),await client('/leaderboard.md',{revalidate:true}))
})
test('HTTP 567 stops detail requests and preserves the published snapshot and retry time',async()=>{
 const root=await mkdtemp(join(tmpdir(),'model-evidence-'))
 const retryAfterAt=new Date(Date.now()+4*3600000).toUTCString()
 try{
  await mkdir(join(root,'src/data'),{recursive:true})
  const file=join(root,'src/data/model-evidence.json')
  await writeFile(file,JSON.stringify(data))
  let requests=0
  const get=createEvidenceClient({wait:async()=>{},fetcher:async()=>
   ++requests===1?new Response(index):new Response(null,{status:567,headers:{'Retry-After':retryAfterAt}})})
  const stale=await collectModelEvidenceFile({root,get})
  assert.equal(requests,2)
  assert.equal(stale.status,'stale')
  assert.equal(stale.retryAfterAt,new Date(retryAfterAt).toISOString())
  assert.deepEqual(stale.errors,[{key:'aihot',code:'EVIDENCE_HTTP_567'}])
  assert.equal(stale.collectedAt,data.collectedAt)
  assert.deepEqual(stale.provenance,data.provenance)
  assert.deepEqual(stale.models,data.models)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),stale)
 }finally{
  await rm(root,{recursive:true,force:true})
 }
})
test('HTTP 567 during a detail retry or the final index check rejects the candidate',async()=>{
 const outage=Object.assign(Error('EVIDENCE_HTTP_567'),{code:'EVIDENCE_HTTP_567'})
 for(const duringRetry of [true,false]){
  let checked=false
  await assert.rejects(collectModelEvidence({get:async(path,{revalidate}={})=>{
   if(revalidate&&(duringRetry?path.endsWith('/gpt-6-1-sol.md'):path==='/leaderboard.md')){
    checked=true
    throw outage
   }
   if(path==='/leaderboard.md')return index
   if(!duringRetry&&path.endsWith('/gpt-6-1-sol.md'))return detail
   const code=path.endsWith('/gpt-6-1-sol.md')?'EVIDENCE_REQUEST_FAILED':'EVIDENCE_DETAILS_INVALID'
   throw Object.assign(Error(code),{code})
  }}),{code:'EVIDENCE_HTTP_567'})
  assert.equal(checked,true)
 }
})
test('categories preserve original ranks and missing data never becomes zero',()=>{
 const rows=evidenceRows(data,'科研');assert.equal(rows.length,1);assert.equal(rows[0].place,5);assert.equal(evidenceRows(data,'综合','',()=>false).length,0)
 const altered=structuredClone(data);altered.models[0].url='https://evil.example/model';assert.equal(validModelEvidence(altered),false)
 const older={...data,collectedAt:'2026-11-16T00:00:00.000Z'};assert.equal(mergeEvidence(data,older),data)
 const pairs=evidenceComparisons([{name:'a',evaluations:[facts.evaluations[0]]},{name:'b',evaluations:[{...facts.evaluations[0],evaluator:'other'}]}]);assert.equal(pairs.length,0)
})
test('public benchmark archives keep dimensions and real zero; failed source retains old observation time',async()=>{
 const geneval=await fixture('geneval.md'),vbench=await fixture('vbench.html');assert.equal(parseGenEval(geneval).length,6);assert.equal(parseGenEval(geneval)[0].scores['Color attribution'],0);assert.equal(Object.keys(parseVBench(vbench)[0].scores).length,16)
 const result=await collectPublicBenchmarks({fetcher:async url=>new Response(url.includes('geneval')?geneval:vbench)});assert.ok(validPublicBenchmarks(result));assert.ok(result.sources.every(s=>s.sourceUpdatedAt===null))
 const stale=await collectPublicBenchmarks({previous:result,fetcher:async()=>new Response('fail',{status:503})});assert.equal(stale.sources[0].status,'stale');assert.equal(stale.sources[0].observedAt,result.sources[0].observedAt);assert.deepEqual(mergePublicBenchmarks(stale,result).sources[0].rows,result.sources[0].rows)
 assert.throws(()=>parseVBench(vbench.replace('0.9141','9.141')),/SCORE_INVALID/)
})

test('native evidence validation does not require the browser URL constructor',()=>{
 const saved=globalThis.URL;try{globalThis.URL=undefined;assert.equal(validModelEvidence(data),true)}finally{globalThis.URL=saved}
})
test('official no-paid-API title and zero-test category retain unknown scores',async()=>{
 const unranked=parsed.models.find(r=>r.id==='ember-1'),facts=parseEvidenceDetail(await fixture('unranked.md'),unranked)
 assert.equal(facts.evaluations.length,9);assert.equal(facts.categories['知识问答'],undefined);assert.equal(facts.categoryRanks['编程'],null)
 const open=parseEvidenceDetail(await fixture('open-weight.md'),parsed.models.find(r=>r.id==='muse-spark-open'))
 assert.equal(open.openWeight,true);assert.ok(open.prices.includes('厂商没有提供付费 API'));assert.ok(open.evaluations.length)
})
test('a withheld category score stays unknown even when its section has tests and a provisional heading',async()=>{
 const facts=parseEvidenceDetail(await fixture('missing-category.md'),parsed.models.find(r=>r.id==='ling-3-1-flash'))
 assert.equal(facts.categories['编程'],undefined);assert.equal(facts.evaluations.filter(e=>e.category==='编程').length,2);assert.equal(facts.evaluations.length,13)
})


test('repeated successful evidence is unchanged; real rollback remains protected',()=>{
 const repeat=JSON.parse(JSON.stringify(data))
 assert.equal(evidenceDelivery(data,repeat).outcome,'unchanged')
 assert.equal(evidenceDelivery(data,repeat).data,data)
 const older=structuredClone(data)
 const checkedLater={...data,checkedAt:new Date(Date.parse(data.checkedAt)+60000).toISOString()}
 // Identical facts checked earlier are not an older source generation.
 assert.equal(evidenceDelivery(checkedLater,older).outcome,'unchanged')
 const rollback=structuredClone(data)
 rollback.provenance.sourceUpdatedAt=new Date(Date.parse(data.provenance.sourceUpdatedAt)-60000).toISOString()
 rollback.models.forEach(row=>row.sourceUpdatedAt=rollback.provenance.sourceUpdatedAt)
 assert.equal(evidenceDelivery(data,rollback).outcome,'older')
 assert.equal(evidenceDelivery(data,rollback).data,data)
 const newer=structuredClone(data)
 newer.checkedAt=new Date(Date.parse(data.checkedAt)+1000).toISOString()
 newer.models[0].rankingNote+=' Updated'
 assert.equal(evidenceDelivery(data,newer).outcome,'updated')
 assert.equal(evidenceDelivery(data,null).outcome,'invalid')
})


test('an old detail generation is revalidated once; a still-mismatched result stays missing',async()=>{
 for(const recovers of [true,false]){
  const stale=detail.replace('2026-11-17 20:10','2026-11-16 20:10')
  assert.notEqual(stale,detail)
  let calls=0,revalidated=false,otherDetails=0
  const result=await collectModelEvidence({get:async(path,options={})=>{
   if(path==='/leaderboard.md')return index
   if(!path.endsWith('/gpt-6-1-sol.md')){
    otherDetails++
    throw Object.assign(Error(),{code:'EVIDENCE_DETAILS_INVALID'})
   }
   calls++
   if(options.revalidate){revalidated=true;return recovers&&otherDetails>0?detail:stale}
   return stale
  }})
  const model=result.models.find(r=>r.id===row.id)
  assert.equal(calls,2);assert.equal(revalidated,true)
  assert.equal(model.detailStatus,recovers?'ok':'missing')
 }
})


test('one failed detail read may recover, while persistent transport errors remain bounded',async()=>{
 for(const recovers of [true,false]){
  let calls=0
  const result=await collectModelEvidence({get:async(path)=>{
   if(path==='/leaderboard.md')return index
   if(!path.endsWith('/gpt-6-1-sol.md'))throw Object.assign(Error(),{code:'EVIDENCE_DETAILS_INVALID'})
   calls++;if(calls===1||!recovers)throw Object.assign(Error(),{code:'EVIDENCE_REQUEST_FAILED'})
   return detail
  }})
  assert.equal(calls,2)
  assert.equal(result.models.find(r=>r.id===row.id).detailStatus,recovers?'ok':'missing')
 }
})


// A newer index generation with a new score for the one model that had verified details.
const nextIndex=index.replace('2026-11-17 20:10','2026-11-18 20:10').replace('| [GPT-6.1 Sol](https://aihot.news/leaderboard/gpt-6-1-sol) | OpenAI | 70.1 |','| [GPT-6.1 Sol](https://aihot.news/leaderboard/gpt-6-1-sol) | OpenAI | 70.2 |')
const nextDetail=detail.replace('2026-11-17 20:10','2026-11-18 20:10').replace('| 综合 | 9 | 70.1 | 56 |','| 综合 | 9 | 70.2 | 56 |')
const prior=data.models.find(r=>r.id===row.id)
const failedCheck=code=>async path=>{if(path==='/leaderboard.md')return nextIndex;throw Object.assign(Error(code),{code})}
const later=()=>new Date(Date.parse(prior.observedAt)+60000).toISOString()

test('a failed detail check keeps the last verified details with their own times and still reports degradation',async()=>{
 assert.notEqual(nextIndex,index);assert.equal(parseEvidenceIndex(nextIndex).models.find(r=>r.id===row.id).score,70.2)
 const result=await collectModelEvidence({previous:data,now:later,get:failedCheck('EVIDENCE_HTTP_522')})
 const model=result.models.find(r=>r.id===row.id)
 assert.equal(result.status,'partial')
 assert.ok(result.errors.some(e=>e.key===row.id&&e.code==='EVIDENCE_HTTP_522'))
 assert.ok(validModelEvidence(result))
 assert.equal(model.detailStatus,'stale')
 // The leaderboard index still updates; the details stay the verified ones.
 assert.equal(model.score,70.2)
 assert.equal(model.sourceUpdatedAt,result.provenance.sourceUpdatedAt)
 assert.equal(model.detailSourceUpdatedAt,prior.sourceUpdatedAt)
 assert.equal(model.observedAt,prior.observedAt)
 for(const key of ['categories','categoryRanks','evaluations','prices','context','openWeight'])assert.deepEqual(model[key],prior[key])
 // Models without verified details are never invented.
 const other=result.models.find(r=>r.id!==row.id)
 assert.equal(other.detailStatus,'missing');assert.deepEqual(other.evaluations,[]);assert.deepEqual(other.prices,[])
 // The detail generation is only claimed for a retained record, never ahead of the index.
 const forged=structuredClone(result);forged.models.find(r=>r.id===row.id).detailSourceUpdatedAt=new Date(Date.parse(result.provenance.sourceUpdatedAt)+60000).toISOString()
 assert.equal(validModelEvidence(forged),false)
 const relabeled=structuredClone(result);relabeled.models.find(r=>r.id===row.id).detailStatus='ok'
 assert.equal(validModelEvidence(relabeled),false)
 // A degraded source stays degraded even though the details are usable.
 const task=researchTask(result)
 assert.equal(task.status,'stale');assert.equal(task.errorCode,'EVIDENCE_HTTP_522')
 const source=buildSourceHealth({tasks:{research:task},payloads:{research:result}}).research
 assert.equal(source.status,'stale')
 assert.deepEqual(source.quality.retainedModels,[row.id])
 assert.deepEqual(source.quality.verifiedModels,[])
 assert.equal(source.quality.retained,1);assert.equal(source.quality.verified,0);assert.equal(source.quality.missing,97)
 const report=collectionHealthReport({collection:{tasks:{research:task}},sourceHealth:{research:source},datasets:[{id:'research',status:'partial',freshness:'fresh'}]},{automatic:true})
 assert.equal(report.status,'degraded')
 assert.deepEqual(report.issues.map(issue=>[issue.id,issue.code,issue.blocking]),[['research','EVIDENCE_HTTP_522',false]])
})

test('a later successful check replaces retained details with the newly verified values',async()=>{
 const retained=await collectModelEvidence({previous:data,now:later,get:failedCheck('EVIDENCE_HTTP_522')})
 const again=await collectModelEvidence({previous:retained,now:later,get:failedCheck('EVIDENCE_HTTP_522')})
 const kept=again.models.find(r=>r.id===row.id)
 // Repeated failures do not drift the retained times or details.
 assert.equal(kept.observedAt,prior.observedAt);assert.equal(kept.detailSourceUpdatedAt,prior.sourceUpdatedAt)
 assert.deepEqual(kept.evaluations,prior.evaluations)
 const verified=await collectModelEvidence({previous:again,now:later,get:async path=>path==='/leaderboard.md'?nextIndex:path.endsWith('/gpt-6-1-sol.md')?nextDetail:Promise.reject(Object.assign(Error(),{code:'EVIDENCE_HTTP_522'}))})
 const fresh=verified.models.find(r=>r.id===row.id)
 assert.equal(fresh.detailStatus,'ok');assert.equal(fresh.categories['综合'],70.2);assert.equal(fresh.evaluations.length,56)
 assert.equal(fresh.sourceUpdatedAt,verified.provenance.sourceUpdatedAt)
 assert.equal(fresh.detailSourceUpdatedAt,undefined)
 assert.equal(fresh.observedAt,later())
 assert.deepEqual(evidenceDetailStates(verified),{verified:[row.id],retained:[],reused:[],missing:verified.models.filter(r=>r.id!==row.id).map(r=>r.id)})
 // A cached generation within its window is reused, not counted as verified this run.
 const cached=await collectModelEvidence({previous:data,now:later,get:async path=>path==='/leaderboard.md'?index:detail})
 assert.deepEqual(evidenceDetailStates(cached),{verified:[],retained:[],reused:[row.id],missing:cached.models.filter(r=>r.id!==row.id).map(r=>r.id)})
})

test('the file collector logs which models were verified, retained or left missing',async()=>{
 const root=await mkdtemp(join(tmpdir(),'model-evidence-'))
 const lines=[],saved=console.log;console.log=line=>lines.push(line)
 try{
  await mkdir(join(root,'src/data'),{recursive:true})
  await writeFile(join(root,'src/data/model-evidence.json'),JSON.stringify(data))
  const get=createEvidenceClient({wait:async()=>{},fetcher:async url=>url.endsWith('/leaderboard.md')?new Response(nextIndex):new Response(null,{status:522})})
  const result=await collectModelEvidenceFile({root,get})
  assert.equal(result.models.find(r=>r.id===row.id).detailStatus,'stale')
 }finally{console.log=saved;await rm(root,{recursive:true,force:true})}
 const summary=JSON.parse(lines.at(-1))
 assert.deepEqual(summary.retained,[row.id]);assert.deepEqual(summary.verified,[]);assert.deepEqual(summary.reused,[])
 assert.equal(summary.missing.length,97);assert.equal(summary.errors,98)
})
