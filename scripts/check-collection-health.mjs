import {appendFile, readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {SOURCE_LABELS} from './collection-state.mjs'

const REPEATED_FAILURES = 3
const MAX_NEWS_AGE_MS = 3 * 3600000

export function isPublicSnapshotHealthy({datasets, sourceHealth, intelligence}) {
 return datasets.every(dataset => dataset.status === 'ok' && dataset.freshness === 'fresh') &&
  !intelligence?.partial &&
  !Object.values(sourceHealth || {}).some(source =>
   source.status === 'stale' || source.quality?.regressed || source.quality?.partial)
}

export function failedCollectedSources(health) {
 return Object.entries(health?.collection?.tasks || {}).filter(([id, task]) => {
  if (task.status === 'skipped') return false
  const quality = health.sourceHealth?.[id]?.quality
  return task.status !== 'ok' || quality?.regressed ||
   (id === 'media' && quality?.partial) || (id === 'intelligence' && health.intelligence?.partial)
 }).map(([id]) => id)
}

export function collectionHealthReport(health, {automatic = false, now = Date.now()} = {}) {
 const issues = failedCollectedSources(health).map(id => {
  const task = health.collection.tasks[id]
  const source = health.sourceHealth?.[id]
  const newsAge = now - Date.parse(source?.lastSuccessAt ?? task.collectedAt)
  const critical = id === 'intelligence' && (!Number.isFinite(newsAge) || newsAge > MAX_NEWS_AGE_MS)
  const count = Math.max(source?.consecutiveFailures || 0, source?.qualityFailures || 0)
  const quality = source?.quality
  const code = task.errorCode || quality?.errorCode || (quality?.regressed ? 'QUALITY_REGRESSION' : 'SOURCE_DEGRADED')
  const usableResearch = id === 'research' && quality?.records > 0 && quality.details >= .9 * quality.records
  // 567 retains the previous validated payload. Keep the degraded source
  // visible without failing automatic publication while that payload is usable.
  const retainedResearch = usableResearch && code === 'EVIDENCE_HTTP_567' &&
   health.datasets?.some(dataset => dataset.id === 'research' && dataset.freshness === 'fresh')
  // The other known source degradations still escalate once at the threshold.
  // Boards intact and only official document or registry drift: a transient upstream
  // difference must not accumulate, so it escalates only once it is sustained.
  const boundedMedia = id === 'media' && /^METADATA_(DOCUMENT_SCHEMA_CHANGED|IDENTITY_INVALID|TARGET_UNVERIFIED)$/.test(code) &&
   task.status === 'ok' && quality?.boards > 0 && quality.staleBoards === 0 && quality.publicBenchmarkErrors === 0
  const limitedDegradation = (usableResearch && code === 'EVIDENCE_VERSION_MISMATCH') || boundedMedia
  const repeated = boundedMedia ? source?.sustainedFailures === REPEATED_FAILURES : limitedDegradation ? count === REPEATED_FAILURES : count >= REPEATED_FAILURES
  return {
   id,
   label: SOURCE_LABELS[id] || id,
   code,
   blocking: !automatic || critical || (!retainedResearch && repeated),
  }
 })
 return {status: issues.some(issue => issue.blocking) ? 'failed' : issues.length ? 'degraded' : 'healthy', issues}
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
 const health = JSON.parse(await readFile('public/radar/health.json', 'utf8'))
 const {status, issues} = collectionHealthReport(health, {automatic: process.env.AUTOMATIC_COLLECTION === 'true'})
 const heading = {
  healthy: '本轮所选来源已通过健康检查。',
  degraded: '本轮公开快照已核验，部分来源降级，将按来源重试计划恢复。',
  failed: '本轮公开快照已核验，所选来源存在需要处理的异常。',
 }[status]
 console.log(heading)
 for (const issue of issues) {
  console.log(`::${issue.blocking ? 'error' : 'warning'}::${issue.label}（${issue.code}）`)
 }
 if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = issues.map(issue => `- ${issue.label}（${issue.code}）${issue.blocking ? '，需要处理' : '，降级'}`)
  await appendFile(process.env.GITHUB_STEP_SUMMARY, ['\n## 来源健康检查\n', heading, '', ...rows, ''].join('\n'))
 }
 if (status === 'failed') process.exitCode = 1
}
