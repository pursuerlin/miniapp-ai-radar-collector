import {buildChangesFiles} from './build-changes.mjs'
import {writeFile,readFile,appendFile} from 'node:fs/promises'
import {hasMatchingAaArchive} from './aa-source-proof.mjs'
import {chooseScope} from './choose-collection-scope.mjs'
import {refreshAll} from './refresh-data.mjs'
import {collectPracticeResources,createResourceClient,writePracticeResources,practiceResourcesDue} from './collect-practice-resources.mjs'
import {readPublicPayloads,validateCandidate,validatePublicPayloads} from './validate-public-data.mjs'
import {refreshQuotaCandidate} from './refresh-quota.mjs'
import {QUOTA_PRODUCTS,quotaSourceFresh} from '../src/domain/quota-monitor.mjs'
import {failedCollectedSources} from './check-collection-health.mjs'
import {probeAaIndex} from './probe-aa-index.mjs'
const env=process.env
const quotaSchedule=env.EVENT_NAME==='schedule'&&env.EVENT_SCHEDULE==='25,55 * * * *'
const requested=quotaSchedule?'quota':env.INPUT_PROFILE||'news'
if(requested==='quota'){
 const {skipped,snapshot}=await refreshQuotaCandidate({force:!quotaSchedule})
 const products=QUOTA_PRODUCTS.map(({id,name})=>{
  const data=snapshot.products[id]
  return {name,checkedAt:data?.checkedAt||null,available:data?.events.length??null,status:quotaSourceFresh(data)?'正常':data?.health==='retained'?'保留上次数据':'待核实'}
 })
 await writeFile('.collection-result.json',JSON.stringify({requested,skipped,products})+'\n')
 if(!skipped){
  const report=validatePublicPayloads(await readPublicPayloads('public/radar'))
  await writeFile('.candidate-verification.json',JSON.stringify({...report,quota:snapshot.checkedAt},null,2)+'\n')
 }
 const summary=['## 额度公告','',skipped?'最近核对仍在更新窗口内，未重新采集。':'完成额度文件校验，等待公开地址核验。','',...products.map(row=>`- ${row.name} · ${row.status} · ${row.checkedAt||'暂无核对'}`)].join('\n')
 console.log(summary)
 if(env.GITHUB_STEP_SUMMARY)await appendFile(env.GITHUB_STEP_SUMMARY,'\n'+summary+'\n')
 if(env.GITHUB_OUTPUT)await appendFile(env.GITHUB_OUTPUT,`publish=${!skipped}\nquota_only=true\n`)
 process.exit(0)
}
const manifest=JSON.parse(await readFile('src/data/manifest.json','utf8'))
if(!['all','catalog','news','aa','livebench','media','research','evaluation','skills'].includes(requested))throw Error('COLLECTION_PROFILE_INVALID')
let decision=requested==='skills'?{profile:'news',skip:true,tasks:'',reason:'仅刷新 Skill 与 GitHub'}:chooseScope({eventName:env.EVENT_NAME,schedule:env.EVENT_SCHEDULE,inputProfile:requested,heartbeat:env.HEARTBEAT,manifest})
let aaProbe=null
const aaHeartbeat=env.EVENT_NAME==='workflow_dispatch'&&['true','1'].includes(String(env.HEARTBEAT).toLowerCase())&&requested==='news'
if(aaHeartbeat){
 let baselineRows
 try{baselineRows=JSON.parse(await readFile('src/data/latest-benchmark.json','utf8')).rows}catch{}
 try{
  aaProbe=await probeAaIndex({baselineRows})
  console.log(`AA 轻量检查 ${aaProbe.status}：当前 ${aaProbe.currentCount??'—'}，已发布 ${aaProbe.baselineCount}，新增 ${aaProbe.addedCount??'—'}，移除 ${aaProbe.removedCount??'—'}`)
  if(aaProbe.changed)decision={profile:'aa',skip:false,tasks:'aa',reason:`AA 榜单配置变化（新增 ${aaProbe.addedCount??'未知'}、移除 ${aaProbe.removedCount??'未知'}），启动专项采集`}
 }catch(error){
  aaProbe={status:'error',changed:false,errorCode:/^AA_INDEX_PROBE_[A-Z0-9_]+$/.test(error.code||'')?error.code:'AA_INDEX_PROBE_FAILED'}
  console.warn(`AA 轻量检查失败：${aaProbe.errorCode}；沿用原采集计划`)
 }
 if(env.GITHUB_STEP_SUMMARY)await appendFile(env.GITHUB_STEP_SUMMARY,`\nAA 榜单轻量检查：${aaProbe.status}${aaProbe.changed?'；将执行 AA 专项采集':''}${aaProbe.errorCode?`（${aaProbe.errorCode}）`:''}\n`)
}
const automatic=env.EVENT_NAME==='schedule'||['true','1'].includes(String(env.HEARTBEAT).toLowerCase())
const refreshResources=requested==='skills'||automatic||['all','news','catalog'].includes(decision.profile)
const previousResources=refreshResources?JSON.parse(await readFile('src/practice-resources/resources.json','utf8')):null
const resourcesDue=refreshResources&&(requested==='skills'||practiceResourcesDue(previousResources,{
 expectedSkills:JSON.parse(await readFile('scripts/config/practice-resources.json','utf8')).skills.length,
}))
console.log(`采集范围 ${requested}：${decision.reason}`)
if(decision.skip&&!resourcesDue){
 await writeFile('.collection-result.json',JSON.stringify({requested,skipped:true,aaProbe,checkedAt:new Date().toISOString()})+'\n')
 if(env.GITHUB_OUTPUT)await appendFile(env.GITHUB_OUTPUT,'publish=false\n')
 process.exit(0)
}
if(decision.skip&&resourcesDue){
 if(!await hasMatchingAaArchive())decision={profile:'aa',skip:false,tasks:'aa',reason:'冷启动补齐 AA 来源证据'}
}
if(!decision.skip){
 const tasks=decision.tasks?decision.tasks.split(','):[]
 // Fresh snapshots must retain their original AA source proof. A cold cache widens
 // to AA rather than accepting unverified retained scores or inventing timestamps.
 if(!await hasMatchingAaArchive()&&!tasks.includes('aa'))tasks.push('aa')
 if(tasks.includes('media')&&!env.AA_API_KEY)throw Error('AA_API_KEY_MISSING: configure the collector repository Secret before media collection')
 await refreshAll({profile:decision.profile,taskIds:tasks,trigger:env.HEARTBEAT==='true'?'heartbeat':env.EVENT_NAME||'manual'})
}
if(resourcesDue){
 const resources=await collectPracticeResources({client:createResourceClient(),previous:previousResources})
 await writePracticeResources('.',resources)
 const boards=resources.sources.filter(s=>s.id==='skills-trending:24h'||s.id.startsWith('trending:'))
 const status=boards.map(s=>`${s.id} ${s.status} ${s.observedAt||'暂无统计'}`).join(' · ')
 console.log(status)
 if(env.GITHUB_STEP_SUMMARY)await appendFile(env.GITHUB_STEP_SUMMARY,`\nSkill 与 GitHub 榜单 · ${status}\n`)
}
await buildChangesFiles()
const report=await validateCandidate();await writeFile('.candidate-verification.json',JSON.stringify(report,null,2)+'\n')
const health=JSON.parse(await readFile('public/radar/health.json','utf8')),failed=failedCollectedSources(health)
await writeFile('.collection-result.json',JSON.stringify({requested,skipped:false,aaProbe,resourcesRefreshed:resourcesDue,checkedAt:new Date().toISOString(),failedSources:failed,generatedAt:report.generatedAt},null,2)+'\n')
if(env.GITHUB_STEP_SUMMARY)await appendFile(env.GITHUB_STEP_SUMMARY,`\n采集与数据校验完成。异常来源：${failed.join(', ')||'无'}。公开发布仍需后续核验。\n`)

if(env.GITHUB_OUTPUT)await appendFile(env.GITHUB_OUTPUT,'publish=true\n')
