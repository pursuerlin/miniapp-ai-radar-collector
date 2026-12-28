import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {parseSkillTrendDetail,parseSkillTrendingApi,collectSkillTrending,collectFeaturedInstallTotals} from '../scripts/collect-skill-trending.mjs'
import {validPracticeResources,filterResources} from '../src/domain/practice-resources.mjs'
import {collectPracticeResources,createResourceClient} from '../scripts/collect-practice-resources.mjs'
const data=JSON.parse(await readFile('tests/fixtures/skill-curation-2026-11-19.json','utf8')),trend=data.skillTrends[0],now=new Date(Date.parse(data.checkedAt)+60000).toISOString()
const api=(rows=[{source:trend.repo,skillId:trend.name,name:trend.name,installs:123}])=>JSON.stringify({skills:rows,total:rows.length,hasMore:false,page:0})
const html='<a>Trending (24h)</a><script>self.__next_f.push('+JSON.stringify([1,'1:'+JSON.stringify({initialSkills:[{source:trend.repo,skillId:trend.name,name:trend.name,installs:78}],totalSkills:1,view:'trending'})])+')</script>'
test('source pagination JSON is validated as page zero and cannot substitute HTML, malformed or another page',()=>{
 assert.deepEqual(parseSkillTrendingApi(api()),[{repo:trend.repo,name:trend.name,installs:123,rank:1}])
 for(const body of ['<html>200 OK</html>',api().replace('"page":0','"page":1'),api().replace('"installs":123','"installs":-1'),api().replace('"hasMore":false','"hasMore":"no"'),api([{source:'a/b',name:'x',skillId:'x',installs:1},{source:'a/b',name:'x',skillId:'x',installs:1}])])assert.throws(()=>parseSkillTrendingApi(body))
})
test('fresh JSON statistics do not depend on full HTML or repeat detail downloads and keep separate observation times',async()=>{
 const calls=[],editorial=[{repo:trend.repo,name:trend.name,sourceHash:trend.sourceHash,title:'视频入口',description:'短用途',introduction:'这是按作者原文整理的详细用途。',example:'制作产品视频。',category:'视频制作'}]
 const result=await collectSkillTrending({load:async url=>{calls.push(url);if(url.endsWith('/api/skills/trending/0'))return api();throw Error('HTML must not be needed')},previous:[{...trend,totalInstalls:{label:'81.2K',observedAt:trend.observedAt}}],now,editorial})
 assert.equal(calls.length,1);assert.equal(result.source.status,'ok');assert.equal(result.source.transport,'json');assert.equal(result.source.detailsReused,1)
 assert.equal(result.rows[0].trend.installs,123);assert.equal(result.rows[0].trend.observedAt,now);assert.equal(result.rows[0].observedAt,trend.observedAt);assert.equal(result.rows[0].introduction,editorial[0].introduction)
 assert.equal(result.rows[0].detailRetained,undefined)
})
test('bad JSON falls back to independently validated 24h HTML and reports a real timeout when both transports fail',async()=>{
 const result=await collectSkillTrending({load:async url=>url.endsWith('/trending')?html:'<html>Sign in</html>',previous:[{...trend,totalInstalls:{label:'81.2K',observedAt:trend.observedAt}}],now})
 assert.equal(result.source.transport,'html');assert.equal(result.source.status,'ok');assert.equal(result.rows[0].trend.installs,78)
 const delayed=await collectSkillTrending({load:async()=>{throw Object.assign(Error('connection timeout'),{name:'TimeoutError'})},previous:[trend],now})
 assert.equal(delayed.source.code,'TIMEOUT');assert.equal(delayed.rows[0].trend.observedAt,trend.trend.observedAt)
})
test('expired detail cache failures keep new statistics and flag only the description failure',async()=>{
 const result=await collectSkillTrending({load:async url=>url.includes('/api/')?api():Promise.reject(Error('detail unavailable')),previous:[trend],now,detailTtlMs:0})
 assert.equal(result.source.code,'DETAILS_PARTIAL');assert.equal(result.source.detailsFailed,1);assert.equal(result.rows[0].detailRetained,true)
 assert.equal(result.rows[0].trend.observedAt,now);assert.equal(result.rows[0].observedAt,trend.observedAt)
})
test('long introductions require a matching author-description hash and remain optional for older publishers',async()=>{
 const old=data.skills[0],registry={skills:[{...old,introduction:'详细说明',detailSourceHash:'wrong'}],projects:[]}
 const api=async path=>path===`repos/${old.repo}`?{full_name:old.repo,default_branch:'main',pushed_at:old.sourceUpdatedAt}:path.includes('/commits/')?{sha:old.revision}:Promise.reject(Error('offline'))
 const result=await collectPracticeResources({registry,previous:data,now,client:{api,trending:async()=>{throw Error('offline')}}})
 assert.equal(result.skills[0].introduction,undefined)
 const bad=structuredClone(data);bad.skillTrends[0].introduction={text:'wrong'};assert.equal(validPracticeResources(bad),false)
 const long=structuredClone(data);long.skills[0].introduction='x'.repeat(2001);assert.equal(validPracticeResources(long),false)
 assert.equal(validPracticeResources(data),true)
 const searchable=structuredClone(data);searchable.skillTrends[0].introduction='可用于口型同步与配音';assert.equal(filterResources(searchable,{kind:'skill',skillScope:'trending',query:'口型同步'}).length,1)
})
test('client uses canonical host and validates API route before sending requests',async()=>{
 const calls=[],client=createResourceClient({fetcher:async(url,options)=>{calls.push(url);assert.equal(options.headers.Accept,'application/json');return {ok:true,text:async()=>api()}},wait:async()=>{}})
 await client.skillTrending('https://www.skills.sh/api/skills/trending/0');assert.deepEqual(calls,['https://www.skills.sh/api/skills/trending/0'])
 await assert.rejects(()=>client.skillTrending('https://evil.com/api/skills/trending/0'),/URL_INVALID/)
 await assert.rejects(()=>client.skillTrending('https://www.skills.sh/api/skills/all-time/0'),/URL_INVALID/)
})

test('client fusion preserves newest descriptions and newest cohort statistics independently, including successful absence',async()=>{
 const {mergePracticeResources}=await import('../src/domain/practice-resources.mjs')
 const previous=structuredClone(data),next=structuredClone(data),later=new Date(Date.parse(data.checkedAt)+120000).toISOString()
 previous.skills[0].introduction='本机较新的介绍';previous.skillTrends[0].introduction='本机较新的趋势介绍'
 next.checkedAt=later;next.skills[0].observedAt='2026-11-18T10:00:00Z';next.skills[0].checkedAt=later;next.skills[0].popularity={period:'24h',rank:1,installs:321,observedAt:later}
 next.skillTrends[0].observedAt='2026-11-18T10:00:00Z';next.skillTrends[0].checkedAt=later;next.skillTrends[0].trend={period:'24h',rank:1,installs:321,observedAt:later}
 const source=next.sources.find(s=>s.id==='skills-trending:24h');source.observedAt=source.checkedAt=later;source.status='ok';delete source.code
 const merged=mergePracticeResources(previous,next);assert.equal(validPracticeResources(merged),true)
 assert.equal(merged.skills[0].introduction,'本机较新的介绍');assert.equal(merged.skills[0].popularity.installs,321)
 assert.equal(merged.skillTrends[0].introduction,'本机较新的趋势介绍');assert.equal(merged.skillTrends[0].trend.installs,321)
 delete next.skills[0].popularity;assert.equal(mergePracticeResources(previous,next).skills[0].popularity,undefined)
})

test('Skill totals come from the matching detail card and keep the original precision',async()=>{
 const detail=card=>'<script type="application/ld+json">'+JSON.stringify({'@type':'SoftwareApplication',url:trend.url,name:trend.name,description:'Verified Skill description'})+'</script>'+`npx skills add https://github.com/${trend.repo} --skill ${trend.name}`+card
 const card='<div class="label"><span>Installs</span></div><div class="stat">108.1K</div><svg aria-label="Weekly installs: 200"></svg>'
 assert.equal(parseSkillTrendDetail(detail(card),trend).totalInstalls,'108.1K')
 assert.equal(parseSkillTrendDetail(detail(card+card),trend).totalInstalls,undefined)
 assert.equal(parseSkillTrendDetail(detail(card.replace('>Installs<','>Weekly Installs<')),trend).totalInstalls,undefined)
 const result=await collectSkillTrending({load:async url=>url.includes('/api/')?api():detail(card),previous:[trend],now})
 assert.equal(result.rows[0].trend.installs,123)
 assert.deepEqual(result.rows[0].totalInstalls,{label:'108.1K',observedAt:now})
})

test('featured totals look up exact Skill identities independently of the 24h leaderboard',async()=>{
 const entries=[{id:'first',repo:'Owner/Repo',name:'first'},{id:'other',repo:'owner/repo',name:'other'},{id:'gone',repo:'owner/repo',name:'gone'}]
 const {totals,unlisted,failed}=await collectFeaturedInstallTotals({entries,now,load:async(url,options)=>{
  assert.deepEqual(options,{attempts:2,timeout:60000})
  if(url.endsWith('/gone'))throw Error('SKILL_HTTP_404')
  const id=url.split('/').at(-1)
  const repo=id==='first'?'owner/repo':'different/repo'
  const json=JSON.stringify({'@type':'SoftwareApplication',url:'https://skills.sh/'+repo+'/'+id,name:id,description:'A verified description'})
  return '<script type="application/ld+json">'+json+'</script> npx skills add https://github.com/'+repo+' --skill '+id+
   '<div><span>Installs</span></div><div>108.1K</div>'
 }})
 assert.deepEqual([...totals],[['first',{label:'108.1K',observedAt:now}]])
 assert.equal(unlisted,1)
 assert.equal(failed,1)
})
test('featured totals stop at their deadline and count unread entries as failed',async()=>{
 const untouched=await collectFeaturedInstallTotals({entries:[{id:'a',repo:'o/r',name:'a'},{id:'b',repo:'o/r',name:'b'}],now,deadlineMs:-1,load:async()=>{throw Error('must not be read')}})
 assert.deepEqual([...untouched.totals],[]);assert.equal(untouched.failed,2)
})

test('only slow or overloaded reads are repeated; a refused view, a moved page and a missing Skill are final',async()=>{
 const removed=JSON.parse(await readFile('tests/fixtures/skills-sh-trending-removed-2026-12-28.json','utf8'))
 const ok=body=>({ok:true,text:async()=>body}),status=(code,body='')=>({ok:false,status:code,text:async()=>body})
 const run=async(url,responses,options)=>{const seen=[],queue=responses.slice();const client=createResourceClient({wait:async()=>{},fetcher:async()=>{seen.push(url);const next=queue.length>1?queue.shift():queue[0];if(next instanceof Error)throw next;return next}});return {seen,result:await client.skillTrending(url,options).then(body=>({body}),error=>({error:error.message}))}}
 const apiUrl=removed.api.url,pageUrl=removed.page.url,detailUrl='https://skills.sh/Owner/Repo/Name'
 assert.deepEqual(await run(apiUrl,[status(400,removed.api.body)],{attempts:3}),{seen:[apiUrl],result:{error:'SKILL_API_VIEW_CHANGED'}})
 assert.deepEqual(await run(apiUrl,[status(400,'{"error":"Bad request"}')],{attempts:3}),{seen:[apiUrl],result:{error:'SKILL_HTTP_400'}})
 assert.deepEqual(await run(apiUrl,[status(500),ok(api())],{attempts:3}),{seen:[apiUrl,apiUrl],result:{body:api()}})
 assert.deepEqual(await run(apiUrl,[status(429),ok(api())],{attempts:3}),{seen:[apiUrl,apiUrl],result:{body:api()}})
 assert.deepEqual(await run(apiUrl,[Object.assign(Error('timeout'),{name:'TimeoutError'}),ok(api())],{attempts:3}),{seen:[apiUrl,apiUrl],result:{body:api()}})
 assert.deepEqual(await run(apiUrl,[status(503),status(503),status(503)],{attempts:3}),{seen:[apiUrl,apiUrl,apiUrl],result:{error:'SKILL_HTTP_503'}})
 let cancelled=0
 assert.deepEqual(await run(pageUrl,[{ok:true,url:removed.page.location,body:{cancel:async()=>{cancelled++}},text:async()=>{throw Error('the replacement must not be downloaded')}}],{attempts:3}),{seen:[pageUrl],result:{error:'SKILL_SOURCE_MOVED'}})
 assert.equal(cancelled,1)
 assert.deepEqual(await run(detailUrl,[{ok:true,url:'https://www.skills.sh/owner/repo/name/',text:async()=>'detail'}],{attempts:2}),{seen:[detailUrl],result:{body:'detail'}})
 assert.deepEqual(await run(detailUrl,[ok('detail')],{attempts:2}),{seen:[detailUrl],result:{body:'detail'}})
 assert.deepEqual(await run(detailUrl,[status(404),ok('detail')],{attempts:2}),{seen:[detailUrl],result:{error:'SKILL_HTTP_404'}})
 assert.deepEqual(await run(detailUrl,[ok('x'.repeat(6000001)),ok('detail')],{attempts:2}),{seen:[detailUrl],result:{error:'SKILL_BODY_TOO_LARGE'}})
})

test('the recorded removal of the public 24h list is reported as a source change, not as slowness',async()=>{
 const removed=JSON.parse(await readFile('tests/fixtures/skills-sh-trending-removed-2026-12-28.json','utf8'))
 const fetcher=async url=>url.includes('/api/')?{ok:false,status:removed.api.status,text:async()=>removed.api.body}:{ok:true,url:removed.page.location,body:{cancel:async()=>{}},text:async()=>{throw Error('the home page must not be downloaded')}}
 const live=await collectSkillTrending({load:url=>createResourceClient({fetcher,wait:async()=>{}}).skillTrending(url),previous:[trend],now})
 assert.equal(live.source.code,'SOURCE_CHANGED');assert.equal(live.source.status,'stale');assert.equal(live.source.observedAt,trend.trend.observedAt)
 assert.equal(live.rows[0].trend.observedAt,trend.trend.observedAt);assert.equal(live.rows[0].checkedAt,now)
 const refused=await collectSkillTrending({load:async url=>{throw url.includes('/api/')?Error('SKILL_API_VIEW_CHANGED'):Object.assign(Error('timeout'),{name:'TimeoutError'})},previous:[trend],now})
 assert.equal(refused.source.code,'SOURCE_CHANGED')
 const moved=await collectSkillTrending({load:async url=>{throw url.includes('/api/')?Error('SKILL_HTTP_400'):Error('SKILL_SOURCE_MOVED')},previous:[trend],now})
 assert.equal(moved.source.code,'SOURCE_CHANGED')
 const expired=await collectSkillTrending({load:async url=>{throw url.includes('/api/')?Error('SKILL_API_VIEW_CHANGED'):Error('SKILL_SOURCE_MOVED')},previous:[trend],now:new Date(Date.parse(now)+8*86400000).toISOString()})
 assert.equal(expired.source.status,'error');assert.deepEqual(expired.rows,[])
 // A sign-in page or a timeout alone is not evidence of a redesign.
 const timeout=()=>Object.assign(Error('timeout'),{name:'TimeoutError'})
 const slow=await collectSkillTrending({load:async url=>url.includes('/api/')?'<html>Sign in</html>':Promise.reject(timeout()),previous:[trend],now})
 assert.equal(slow.source.code,'TIMEOUT')
})

test('slow reads get long timeouts with retries, and a slow listing does not consume the detail budget',async()=>{
 const detail='<script type="application/ld+json">'+JSON.stringify({'@type':'SoftwareApplication',url:`https://www.skills.sh/${trend.repo}/${trend.name}`,name:trend.name,description:trend.originalDescription})+'</script>'+`npx skills add https://github.com/${trend.repo} --skill ${trend.name}`
 const seen=[]
 const result=await collectSkillTrending({load:async(url,options)=>{seen.push([url,options]);return url.includes('/api/')?api():detail},now,detailTtlMs:0})
 assert.deepEqual(seen,[['https://www.skills.sh/api/skills/trending/0',{attempts:3,timeout:60000}],['https://skills.sh/'+trend.repo+'/'+trend.name,{attempts:2,timeout:60000}]])
 assert.equal(result.source.status,'ok');assert.equal(result.source.detailsVerified,1)
 const fallback=[]
 await collectSkillTrending({load:async(url,options)=>{fallback.push([url,options]);if(url.includes('/api/'))throw Error('SKILL_HTTP_503');return html},now,detailTtlMs:0})
 assert.deepEqual(fallback[1],['https://skills.sh/trending',{attempts:2,timeout:60000}])
 const slow=await collectSkillTrending({load:async url=>{if(url.includes('/api/')){await new Promise(resolve=>setTimeout(resolve,40));return api()}return detail},now,detailTtlMs:0,detailDeadlineMs:25})
 assert.equal(slow.source.status,'ok');assert.equal(slow.source.detailsVerified,1)
 const budget=await collectSkillTrending({load:async url=>url.includes('/api/')?api():detail,previous:[trend],now,detailTtlMs:0,detailDeadlineMs:-1})
 assert.equal(budget.source.code,'DETAILS_PARTIAL');assert.equal(budget.source.detailsFailed,1);assert.equal(budget.rows[0].detailRetained,true)
})
