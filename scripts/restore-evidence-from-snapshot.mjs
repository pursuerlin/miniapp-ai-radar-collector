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

// An SSH remote, either a URL or the scp-like form. Anything else (https, git,
// file) does not go through ssh and needs no key.
const sshRemote=url=>{
 if(/^[a-z][a-z0-9+.-]*:\/\//i.test(url))return /^(?:ssh|git\+ssh):\/\//i.test(url)
 return /^[^/]+@[^/]+:/.test(url)
}
// GIT_SSH_COMMAND takes precedence over core.sshCommand, so a value inherited
// from the environment would silently replace the checkout's own configuration.
const envWithoutSshCommand=()=>{const env={...process.env};delete env.GIT_SSH_COMMAND;return env}
const siteSshCommand=async site=>{
 try{return (await runFile('git',['-C',site,'config','--get','core.sshCommand'])).stdout.trim()}
 catch{return ''}
}

// The published state is checked out shallow, and fetching a historical commit
// into it would move its shallow boundary right before the publish step rebases.
// Read the snapshot through a throwaway bare repository instead, using the
// checkout's own remote. The revision must be a full object name: a server
// cannot resolve an abbreviated one, and an abbreviation can become ambiguous.
// The checkout's deploy key is configured on the checkout alone (actions/checkout
// writes it to that repository's core.sshCommand), so the fetch is given the
// same command; without it an SSH remote fails on publickey.
export async function readEvidenceSnapshot(revision,{site='state/data-site'}={}){
 if(typeof revision!=='string'||!/^[0-9a-f]{40}$/.test(revision))throw Error('EVIDENCE_RESTORE_REVISION_INVALID')
 const remote=(await runFile('git',['-C',site,'remote','get-url','origin'])).stdout.trim()
 const sshCommand=await siteSshCommand(site)
 if(sshRemote(remote)&&!sshCommand)throw Error('EVIDENCE_RESTORE_SSH_CONFIG_MISSING: '+site+' has an SSH origin but no core.sshCommand')
 const store=await mkdtemp(join(tmpdir(),'evidence-snapshot-'))
 try{
  try{
   await runFile('git',['-C',store,'init','--bare','--quiet'])
   const fetch=['-C',store,'fetch','--quiet','--depth=1',remote,revision]
   // Only a configured command is passed on; an empty one would be an override too.
   await runFile('git',[...(sshCommand?['-c','core.sshCommand='+sshCommand]:[]),...fetch],{env:envWithoutSshCommand()})
  }catch{throw Error('EVIDENCE_RESTORE_REVISION_UNAVAILABLE')}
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
