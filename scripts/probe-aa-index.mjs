import {isAaModelSlug,isAaReleaseRanking,parseAaModels,source} from './collect-benchmark.mjs'

const fail=code=>Object.assign(Error(code),{code})

function currentKey(model,releaseRanking){
 if(releaseRanking)return typeof model.id==='string'&&model.id.trim()?model.id:null
 return isAaModelSlug(model.slug)?`slug:${model.slug}`:null
}

function previousKey(row,releaseRanking){
 if(!row||typeof row!=='object')return null
 if(releaseRanking){
  if(typeof row.sourceModelId==='string'&&row.sourceModelId.trim())return row.sourceModelId
  if(typeof row.configurationId==='string'&&row.configurationId.trim())return row.configurationId
  return null
 }
 const slug=row.slug||(()=>{try{return new URL(row.sourceUrl).pathname.split('/').filter(Boolean).at(-1)}catch{return ''}})()
 if(isAaModelSlug(slug))return `slug:${slug}`
 return null
}

export async function probeAaIndex({baselineRows,fetcher=fetch}={}){
 if(!Array.isArray(baselineRows)||baselineRows.filter(row=>row?.rankingScope!=='detail').length<30){
  return {status:'baseline-missing',changed:true,currentCount:null,baselineCount:baselineRows?.length||0,addedCount:null,removedCount:null}
 }
 const baseline=baselineRows.filter(row=>row?.rankingScope!=='detail')
 let response
 try{
  response=await fetcher(source,{headers:{'User-Agent':'Mozilla/5.0 (compatible; ModelRadar/1.0)','Accept':'text/html'},redirect:'follow',signal:AbortSignal.timeout(20000)})
 }catch{throw fail('AA_INDEX_PROBE_REQUEST_FAILED')}
 if(!response.ok)throw fail(`AA_INDEX_PROBE_HTTP_${response.status}`)
 let html
 try{html=await response.text()}catch{throw fail('AA_INDEX_PROBE_BODY_FAILED')}
 const models=parseAaModels(html)
 if(models.length<30)throw fail('AA_INDEX_PROBE_SCHEMA_INVALID')
 const releaseRanking=isAaReleaseRanking(models)
 if(releaseRanking){
  if(models.some(model=>!isAaModelSlug(model.release?.slug)))throw fail('AA_INDEX_PROBE_IDENTITY_INVALID')
 }else if(models.some(model=>!isAaModelSlug(model.slug)))throw fail('AA_INDEX_PROBE_IDENTITY_INVALID')
 const currentKeys=models.map(model=>currentKey(model,releaseRanking))
 if(currentKeys.some(key=>!key)||new Set(currentKeys).size!==currentKeys.length)throw fail('AA_INDEX_PROBE_IDENTITY_INVALID')
 const baselineKeys=baseline.map(row=>previousKey(row,releaseRanking))
 if(baselineKeys.some(key=>!key)||new Set(baselineKeys).size!==baselineKeys.length){
  return {status:'baseline-unmatchable',changed:true,currentCount:null,baselineCount:baseline.length,addedCount:null,removedCount:null}
 }
 const before=new Set(baselineKeys),current=new Set(currentKeys)
 const addedCount=[...current].filter(key=>!before.has(key)).length
 const removedCount=[...before].filter(key=>!current.has(key)).length
 const changed=addedCount>0||removedCount>0
 return {status:changed?'changed':'unchanged',changed,currentCount:current.size,baselineCount:before.size,addedCount,removedCount}
}
