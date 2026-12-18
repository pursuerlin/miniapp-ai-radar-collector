import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile,writeFile,rename,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {validModelEvidence} from '../src/domain/model-evidence.mjs'
import {collectionTasks} from './collection-profiles.mjs'

const SNAPSHOT_PATH='public/radar/model-evidence.json'
const runFile=promisify(execFile)
// What a verified detail page contributes. Everything else on the record (score,
// rank, rankingNote, releaseDate, priceSummary, sourceUpdatedAt) belongs to the
// current leaderboard index and is never taken from the snapshot.
const DETAIL_FIELDS=['categories','categoryRanks','evaluations','prices','context','openWeight']
// Same rule as the collector's retention: details count as verified only when a
// previous check actually returned evaluations.
const verifiedDetails=entry=>!!entry&&['ok','stale'].includes(entry.detailStatus)&&Array.isArray(entry.evaluations)&&entry.evaluations.length>0

// Bring verified details from an older published generation back onto the models
// that currently have none. The restored record is marked stale and says which
// generation its details came from; the leaderboard fields keep following the
// current index, so sourceUpdatedAt still equals provenance.sourceUpdatedAt.
export function restoreEvidenceDetails(current,snapshot){
 const restored=[],skipped={unmatched:[],identityMismatch:[],noVerifiedDetails:[],newerThanCurrent:[]}
 const models=current.models.map(row=>{
  if(row.detailStatus!=='missing')return row
  const prior=snapshot.models.find(r=>r.id===row.id)
  if(!prior){skipped.unmatched.push(row.id);return row}
  if(prior.name!==row.name||prior.provider!==row.provider){skipped.identityMismatch.push(row.id);return row}
  if(!verifiedDetails(prior)){skipped.noVerifiedDetails.push(row.id);return row}
  const detailSourceUpdatedAt=prior.detailSourceUpdatedAt||prior.sourceUpdatedAt
  // A record may only claim details from its own generation or an earlier one.
  if(Date.parse(detailSourceUpdatedAt)>Date.parse(row.sourceUpdatedAt)){skipped.newerThanCurrent.push(row.id);return row}
  const details=Object.fromEntries(DETAIL_FIELDS.filter(key=>key in prior).map(key=>[key,prior[key]]))
  restored.push(row.id)
  return {...row,...details,observedAt:prior.observedAt,detailStatus:'stale',detailSourceUpdatedAt}
 })
 return {data:{...current,models},restored,skipped}
}

// The checkout authenticates through its own local config: actions/checkout
// writes core.sshCommand for a deploy key and http.<url>.extraheader for a
// token. Keys are matched lowercased, as git reports them for --get-regexp.
const CREDENTIAL_KEYS='^(core\\.sshcommand|http\\..*\\.extraheader)$'
export async function checkoutCredentials(site){
 let stdout=''
 try{({stdout}=await runFile('git',['-C',site,'config','--local','-z','--get-regexp',CREDENTIAL_KEYS]))}
 // No match is not a failure: the remote may be public.
 catch(error){if(error.code!==1)throw error}
 return stdout.split('\0').filter(Boolean).map(entry=>{const end=entry.indexOf('\n');return end<0?[entry,null]:[entry.slice(0,end),entry.slice(end+1)]})
}
// Git says why on stderr, and execFile keeps it on the error. A remote URL or a
// header can carry a secret, so userinfo and authorization values are masked.
const gitDetail=error=>{
 const text=String(error?.stderr??error?.message??error).trim()
 const detail=text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi,'$1<redacted>@').replace(/((?:proxy-)?authorization\s*:\s*).*$/gim,'$1<redacted>')
 return detail||'git reported no error output'
}
// The published state is checked out shallow, and fetching a historical commit
// into it would move its shallow boundary right before the publish step rebases.
// Read the snapshot through a throwaway bare repository instead, using the
// checkout's own remote and credentials. The revision must be a full object
// name: a server cannot resolve an abbreviated one, and an abbreviation can
// become ambiguous.
export async function readEvidenceSnapshot(revision,{site='state/data-site'}={}){
 if(typeof revision!=='string'||!/^[0-9a-f]{40}$/.test(revision))throw Error('EVIDENCE_RESTORE_REVISION_INVALID')
 const remote=(await runFile('git',['-C',site,'remote','get-url','origin'])).stdout.trim()
 const credentials=(await checkoutCredentials(site)).flatMap(([key,value])=>value===null?[]:['-c',key+'='+value])
 const store=await mkdtemp(join(tmpdir(),'evidence-snapshot-'))
 try{
  await runFile('git',['-C',store,'init','--bare','--quiet'])
  try{await runFile('git',['-C',store,...credentials,'fetch','--quiet','--depth=1',remote,revision])}
  catch(error){throw Error('EVIDENCE_RESTORE_REVISION_UNAVAILABLE: '+gitDetail(error))}
  const {stdout}=await runFile('git',['-C',store,'show',revision+':'+SNAPSHOT_PATH],{maxBuffer:64*1024*1024})
  try{return JSON.parse(stdout)}catch{throw Error('EVIDENCE_RESTORE_SNAPSHOT_UNREADABLE')}
 }finally{await rm(store,{recursive:true,force:true})}
}

// An empty input is the normal state of the workflow: nothing is read, nothing
// is written, and the collection behaves exactly as it does without this script.
export async function restoreEvidenceFromSnapshot({root=process.cwd(),site='state/data-site',revision,snapshot,profile,dryRun=false}={}){
 if(revision===undefined||revision===null||String(revision).trim()==='')return {skipped:true,reason:'no revision given',restored:[]}
 const sha=String(revision).trim()
 if(!/^[0-9a-f]{40}$/.test(sha))throw Error('EVIDENCE_RESTORE_REVISION_INVALID')
 if(profile!==undefined&&profile!==null&&!collectionTasks(profile).includes('research'))throw Error('EVIDENCE_RESTORE_PROFILE_INVALID')
 const file=resolve(root,'src/data/model-evidence.json')
 const current=JSON.parse(await readFile(file,'utf8'))
 if(!validModelEvidence(current))throw Error('EVIDENCE_RESTORE_CURRENT_INVALID')
 const history=snapshot??await readEvidenceSnapshot(sha,{site:resolve(root,site)})
 if(!validModelEvidence(history))throw Error('EVIDENCE_RESTORE_SNAPSHOT_INVALID')
 const {data,restored,skipped}=restoreEvidenceDetails(current,history)
 if(!validModelEvidence(data))throw Error('EVIDENCE_RESTORE_RESULT_INVALID')
 const summary={snapshot:sha,snapshotCollectedAt:history.collectedAt,snapshotSourceUpdatedAt:history.provenance.sourceUpdatedAt,
  models:data.models.length,missingBefore:current.models.filter(r=>r.detailStatus==='missing').length,restored,skipped,
  missingAfter:data.models.filter(r=>r.detailStatus==='missing').length,dryRun}
 // An empty result leaves the file untouched rather than rewriting identical bytes.
 if(!dryRun&&restored.length){await writeFile(file+'.next',JSON.stringify(data)+'\n');await rename(file+'.next',file)}
 console.log(JSON.stringify(summary))
 return summary
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [revision,...flags]=process.argv.slice(2)
 const value=name=>{const i=flags.indexOf(name);return i<0?undefined:flags[i+1]}
 try{await restoreEvidenceFromSnapshot({revision,profile:process.env.INPUT_PROFILE||undefined,dryRun:flags.includes('--dry-run'),site:value('--site')||'state/data-site'})}
 catch(error){console.error(error.message);process.exitCode=1}
}
