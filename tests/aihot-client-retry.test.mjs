import test from 'node:test'
import assert from 'node:assert/strict'
import {AIHOT_RETRY_BUDGET_MS,createAihotClient} from '../scripts/collect-aihot.mjs'

const ok=body=>({status:200,ok:true,headers:{get:()=>null},text:async()=>JSON.stringify({schemaVersion:1,...body})})
const fail=(status,headers={})=>({status,ok:false,headers:{get:name=>headers[name.toLowerCase()]??null}})
const timeout=()=>Object.assign(new Error('The operation was aborted due to timeout'),{name:'TimeoutError'})

// Every response is consumed once; the last one repeats. `costMs` is what the fake
// clock advances per request, so a slow 522 can be told apart from a fast one.
function harness(responses,{retryBudgetMs=0,costMs=0}={}){
 const calls=[],waits=[];let index=0,time=0
 const client=createAihotClient({retryBudgetMs,clock:()=>time,wait:async ms=>{waits.push(ms)},
  fetcher:async url=>{calls.push(url);time+=costMs;const next=responses[Math.min(index,responses.length-1)];index++;if(next instanceof Error)throw next;return next}})
 return {client,calls,waits,spent:()=>waits.reduce((sum,ms)=>sum+ms,0)+time}
}
// assert.rejects matches a RegExp against String(error), which is prefixed with 'Error: '.
const hasMessage=code=>error=>error.message===code
const sum=values=>values.reduce((total,value)=>total+value,0)

test('the default client keeps its three quick tries and the 8 second Retry-After ceiling',async()=>{
 const outage=harness([fail(522)])
 await assert.rejects(outage.client.get('/items'),hasMessage('AIHOT_HTTP_522'))
 assert.equal(outage.calls.length,3)
 assert.deepEqual(outage.waits,[800,1600])
 const throttled=harness([fail(429,{'retry-after':'9'})])
 await assert.rejects(throttled.client.get('/items'),hasMessage('AIHOT_HTTP_429'))
 assert.equal(throttled.calls.length,1)
 assert.deepEqual(throttled.waits,[])
})

test('a patient client recovers when the upstream answers after two 522s',async()=>{
 const run=harness([fail(522),fail(522),ok({items:[]})],{retryBudgetMs:AIHOT_RETRY_BUDGET_MS})
 assert.deepEqual(await run.client.get('/items'),{schemaVersion:1,items:[]})
 assert.equal(run.calls.length,3)
 assert.deepEqual(run.waits,[800,1600])
})

test('a patient client retries timeouts and rethrows the original error when they persist',async()=>{
 const recovered=harness([timeout(),timeout(),ok({items:[]})],{retryBudgetMs:AIHOT_RETRY_BUDGET_MS})
 assert.deepEqual(await recovered.client.get('/items'),{schemaVersion:1,items:[]})
 assert.deepEqual(recovered.waits,[800,1600])
 const last=timeout()
 const outage=harness([timeout(),last],{retryBudgetMs:5000})
 await assert.rejects(outage.client.get('/items'),error=>error===last)
 assert.equal(outage.calls.length,3)
 assert.deepEqual(outage.waits,[800,1600])
})

test('a patient client retries a request timeout status that the default client rejects',async()=>{
 const run=harness([fail(408),ok({items:[]})],{retryBudgetMs:AIHOT_RETRY_BUDGET_MS})
 assert.deepEqual(await run.client.get('/items'),{schemaVersion:1,items:[]})
 assert.deepEqual(run.waits,[800])
})

test('a patient client honours Retry-After inside its budget and gives up on one it cannot afford',async()=>{
 const short=harness([fail(429,{'retry-after':'5'}),ok({items:[]})],{retryBudgetMs:AIHOT_RETRY_BUDGET_MS})
 assert.deepEqual(await short.client.get('/items'),{schemaVersion:1,items:[]})
 assert.deepEqual(short.waits,[5000])
 const long=harness([fail(429,{'retry-after':'600'})],{retryBudgetMs:AIHOT_RETRY_BUDGET_MS})
 await assert.rejects(long.client.get('/items'),hasMessage('AIHOT_HTTP_429'))
 assert.equal(long.calls.length,1)
 assert.deepEqual(long.waits,[])
})

test('a patient client waits no longer than its budget and stops waiting for later requests',async()=>{
 const budget=60000
 const run=harness([fail(522)],{retryBudgetMs:budget,costMs:11000})
 await assert.rejects(run.client.get('/items'),hasMessage('AIHOT_HTTP_522'))
 assert.ok(sum(run.waits)<=budget)
 // One attempt may overrun the budget by its own duration; the waits never do.
 assert.ok(run.spent()<=budget+11000)
 assert.deepEqual(run.waits,[800,1600,3200,6400])
 const callsBefore=run.calls.length,waitsBefore=run.waits.length
 await assert.rejects(run.client.get('/dailies'),hasMessage('AIHOT_HTTP_522'))
 assert.equal(run.calls.length,callsBefore+1)
 assert.equal(run.waits.length,waitsBefore)
})

test('a patient client does not extend a Web Protection block',async()=>{
 const run=harness([fail(567)],{retryBudgetMs:AIHOT_RETRY_BUDGET_MS})
 await assert.rejects(run.client.get('/items'),hasMessage('AIHOT_HTTP_567'))
 assert.equal(run.calls.length,3)
 assert.deepEqual(run.waits,[800,1600])
})

test('the retry budget stays within a few minutes',()=>{
 assert.ok(AIHOT_RETRY_BUDGET_MS>=60000&&AIHOT_RETRY_BUDGET_MS<=5*60000)
})

test('a patient client still validates the endpoint and the payload',async()=>{
 const run=harness([{status:200,ok:true,headers:{get:()=>null},text:async()=>'{"schemaVersion":2}'}],{retryBudgetMs:AIHOT_RETRY_BUDGET_MS})
 await assert.rejects(run.client.get('https://example.com/api/v1/items'),hasMessage('AIHOT_ENDPOINT_INVALID'))
 await assert.rejects(run.client.get('/items?mode=all'),hasMessage('AIHOT_SCHEMA_CHANGED'))
})
