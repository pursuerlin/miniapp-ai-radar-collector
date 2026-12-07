export const QUOTA_FILE = 'radar-quota.json'
export const QUOTA_PRODUCTS = [
  { id: 'codex', name: 'Codex', calendar: 'https://aihot.news/codex-reset' },
  { id: 'antigravity', name: 'Antigravity', calendar: 'https://aihot.news/antigravity-reset' },
  { id: 'claude', name: 'Claude', calendar: 'https://aihot.news/claude-reset' },
  { id: 'grok-bot', name: 'Grok Bot', calendar: 'https://aihot.news/grok-bot-reset' },
]

export const QUOTA_STATUS = {
  announced: '待生效', in_progress: '生效中', confirmed: '已确认',
  expired_unconfirmed: '已过预计时段', likely_completed: '历史推算',
}

const healthValues = ['healthy', 'delayed', 'attention', 'unknown', 'retained']
const freshnessMs = 3600e3
const BEIJING_OFFSET = 8 * 60 * 60 * 1000
const idPattern = /^[a-zA-Z0-9-]{1,100}$/
const dayPattern = /^\d{4}-\d{2}-\d{2}$/
const postPattern = /^https:\/\/x\.com\/[a-zA-Z0-9_]+\/status\/\d+$/
const iso = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))
const time = value => iso(value) ? new Date(value).toISOString() : null
const text = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 160) : ''
const isDay = value => typeof value === 'string' && dayPattern.test(value) && time(value + 'T00:00:00Z')?.slice(0, 10) === value
const sourcePost = value => typeof value === 'string' && postPattern.test(value)

function quotaEvent(source) {
  if (!idPattern.test(source?.id || '') || !['direct_reset', 'reset_credit'].includes(source.type) || !['announced', 'confirmed'].includes(source.status)) throw Error('QUOTA_EVENT_INVALID')
  const presentation = source.presentation
  const status = source.status === 'confirmed' ? 'confirmed' : ['announced', 'in_progress', 'expired_unconfirmed', 'likely_completed'].includes(presentation?.status) ? presentation.status : 'announced'
  const confirmedAt = status === 'confirmed' ? time(source.confirmedAt) : null
  const confirmedBy = status === 'confirmed' && ['source_post', 'receipt_review'].includes(source.confirmationBasis) ? source.confirmationBasis : null
  const occurredOn = status === 'confirmed' && isDay(source.occurredOn) ? source.occurredOn : null
  const announcedAt = time(source.createdAt)
  const announcedWindow = time(source.schedule?.from) ? source.schedule : source.estimate
  const calendarWindow = status === 'confirmed' ? source.schedule : announcedWindow
  const from = time(calendarWindow?.from)
  const through = from ? time(calendarWindow?.through) : null
  const posts = Array.isArray(source.posts) ? source.posts.filter(post => sourcePost(post?.url)) : []
  const post = posts.find(post => (confirmedAt && time(post.publishedAt) === confirmedAt)) || posts[0]
  return {
    id: source.id, kind: source.type, status, confirmedAt, confirmedBy, occurredOn, announcedAt,
    audience: presentation?.scopeKnown ? text(presentation.audienceZh || presentation.scopeLabel) : '',
    appliesTo: text(presentation?.productsZh),
    window: from ? { from, through: through && through > from ? through : null, estimated: status !== 'confirmed' && (announcedWindow === source.estimate || !!presentation?.timeInferred), dayOnly: calendarWindow?.precision === 'date', deadline: calendarWindow?.precision === 'deadline' } : null,
    postUrl: post?.url || '',
  }
}

export function quotaCalendarEntry(event) {
  if (event?.occurredOn && isDay(event.occurredOn)) return { day: event.occurredOn, basis: 'occurred' }
  if (event?.status === 'confirmed' && iso(event.confirmedAt)) return { day: beijingDay(event.confirmedAt), basis: 'confirmation' }
  if (iso(event?.window?.from)) {
    const day = beijingDay(event.window.from)
    if (day) return { day, basis: event.window.estimated ? 'estimated' : 'scheduled' }
  }
  if (iso(event?.announcedAt)) return { day: beijingDay(event.announcedAt), basis: 'announced' }
  return null
}

export function beijingDay(value = Date.now()) {
  const time = typeof value === 'number' ? value : Date.parse(value)
  return new Date(time + BEIJING_OFFSET).toISOString().slice(0, 10)
}

export function quotaDisplayStatus(event, now = Date.now()) {
  if (event.status !== 'announced' && event.status !== 'in_progress') return event.status
  const window = event.window
  if (!window) return event.status
  if (window.through ? Date.parse(window.through) <= now :
    window.dayOnly ? beijingDay(window.from) < beijingDay(now) :
    (window.deadline || event.status === 'announced') && Date.parse(window.from) <= now) return 'expired_unconfirmed'
  return event.status
}

export function quotaSpotlight(event, now = Date.now(), checkedAt = '') {
  const status = quotaDisplayStatus(event, now)
  if (status !== 'announced' && status !== 'in_progress') return null
  const window = event.window
  if (status === 'in_progress' && !window?.estimated && (!window || window.deadline || Date.parse(window.from) <= now)) {
    return quotaSourceFresh({ checkedAt, health: 'healthy' }, now) ? '生效中' : null
  }
  if (!window) return null
  return window.estimated ? '预计生效' : '已预告'
}

export function quotaSourceFresh(product, now = Date.now()) {
  if (product?.health !== 'healthy' || !iso(product.checkedAt)) return false
  const age = now - Date.parse(product.checkedAt)
  return age >= -300000 && age <= freshnessMs
}

export function quotaProductSnapshot(raw) {
  if (raw?.schemaVersion !== 1 || raw.timezone !== 'Asia/Shanghai' || !iso(raw.checkedAt) || !Array.isArray(raw.events) || raw.count !== raw.events.length) throw Error('QUOTA_SNAPSHOT_INVALID')
  const checkedAt = Object.hasOwn(raw.monitor || {}, 'lastVerifiedAt') ? time(raw.monitor.lastVerifiedAt) : time(raw.checkedAt)
  if (!checkedAt || checkedAt > time(raw.checkedAt)) throw Error('QUOTA_UNVERIFIED')
  const events = (/** @type {unknown[]} */ (raw.events)).map(quotaEvent)
  if (new Set(events.map(event => event.id)).size !== events.length) throw Error('QUOTA_EVENT_DUPLICATE')
  events.sort((a, b) => eventSortTime(b).localeCompare(eventSortTime(a)))
  return { checkedAt, health: healthValues.slice(0, -1).includes(raw.monitor?.status) ? raw.monitor.status : 'unknown', events: events.slice(0, 120) }
}

function eventSortTime(event) {
  return event.occurredOn || event.confirmedAt || event.announcedAt || event.window?.from || ''
}

export function validQuotaSnapshot(value) {
  if (value?.type !== 'quota' || value.schemaVersion !== 1 || !iso(value.checkedAt) || !value.products || Array.isArray(value.products)) return false
  const products = Object.entries(value.products)
  return products.length > 0 && products.every(([id, product]) => QUOTA_PRODUCTS.some(item => item.id === id) && iso(product?.checkedAt) && healthValues.includes(product.health) && Array.isArray(product.events) && product.events.length <= 150 && new Set(product.events.map(event => event?.id)).size === product.events.length && product.events.every(validQuotaEvent))
}

function validQuotaEvent(event) {
  return typeof event?.id === 'string' && idPattern.test(event.id) && Object.hasOwn(QUOTA_STATUS, event.status) && ['direct_reset', 'reset_credit'].includes(event.kind) && [null, 'source_post', 'receipt_review'].includes(event.confirmedBy)
    && [event.announcedAt, event.confirmedAt].every(value => value === null || iso(value))
    && (event.occurredOn === null || isDay(event.occurredOn)) && (event.postUrl === '' || sourcePost(event.postUrl))
    && [event.audience, event.appliesTo].every(value => typeof value === 'string' && value.length <= 160)
    && (event.window === null || (iso(event.window?.from) && (event.window.through === null || iso(event.window.through)) && [event.window.estimated, event.window.dayOnly, event.window.deadline].every(value => typeof value === 'boolean')))
}

export function compactQuotaSnapshot(snapshot) {
  if (!validQuotaSnapshot(snapshot)) return null
  const products = Object.fromEntries(Object.entries(snapshot.products).map(([id, product]) => [id, { ...product, events: product.events.slice(0, 8) }]))
  return { ...snapshot, products, preview: true }
}
