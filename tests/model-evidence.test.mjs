import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parseEvidenceIndex,parseEvidenceDetail,collectModelEvidence,collectModelEvidenceFile,createEvidenceClient} from '../scripts/collect-model-evidence.mjs'
import {validModelEvidence,evidenceRows,mergeEvidence,evidenceComparisons,evidenceDelivery} from '../src/domain/model-evidence.mjs'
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
