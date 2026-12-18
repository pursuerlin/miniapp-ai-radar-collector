import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {normalizeOfficialDocument} from '../scripts/media-official-documents.mjs'
import {collectMediaMetadata} from '../scripts/collect-media-metadata.mjs'
const fixture=name=>readFile(new URL('./fixtures/media-official/'+name,import.meta.url),'utf8')

test('Wan pricing accepts both reviewed headers and explains combined input/output billing',async()=>{
 const old=await fixture('wan3-card.md'),current=await fixture('wan3-pricing-2026-11-19.md')
 const parse=body=>normalizeOfficialDocument(body,'alibaba','wan3.0-video-pricing')
 assert.equal(parse(current).fields.referencePrice,parse(old).fields.referencePrice)
 assert.equal(parse(current).fields.referencePrice,'480P：US$0.041256 / 秒；720P：US$0.082513 / 秒；1080P：US$0.165025 / 秒')
 assert.match(parse(current).sourceNote,/计费时长为输入与输出视频时长之和/)
 for(const body of [current.replaceAll('Per second','Per image'),current.replaceAll('(USD)','(CNY)'),current.replace('Billable duration = input video duration + output video duration.','Unknown duration.')])assert.throws(()=>parse(body),/DOCUMENT/)
})

test('Seedance pricing table layout preserves exact editions, three tiers and input conditions',async()=>{
 const old=await fixture('volc-pricing.md'),current=await fixture('volc-pricing-2026-11-19.md')
 for(const version of ['2.5','2.0']){
  const id='doubao-seedance-'+version+'-pricing',a=normalizeOfficialDocument(old,'volcengine',id),b=normalizeOfficialDocument(current,'volcengine',id)
  assert.deepEqual(b.fields,a.fields)
  assert.deepEqual(normalizeOfficialDocument(current.replace('**Seedance 1.x**',''), 'volcengine', id).fields,b.fields)
  assert.match(b.fields.videoOutputPrice,/4K：¥/)
  assert.match(b.fields.inputPrice,/含输入视频时/)
 }
 const parse=body=>normalizeOfficialDocument(body,'volcengine','doubao-seedance-2.5-pricing')
 for(const body of [current.replace('|Seedance 2.5 |','|Seedance 2.5 flash |'),current.replace('||4K |31.00 |19.00 |',''),current.replace('|70.00 |42.00 |','|70.00 |unknown |'),current.replaceAll('元/M token','元/秒')])assert.throws(()=>parse(body),/METADATA_/)
})

test('Qwen Image keeps its own size and count limits across reviewed document wording',async()=>{
 const previous=await fixture('qwen-api.md')
 const current=previous.replace('qwen-image-3.0 series, qwen-image-2.1 series</strong>','qwen-image-3.0 series and qwen-image-2.1 series</strong>')
  .replace('qwen-image-3.0 and qwen-image-2.1 series support 1 to 6 images','qwen-image-3.0 series and qwen-image-2.1 series support 1\\~6 images')
 for(const id of ['qwen-image-3.0','qwen-image-3.0-pro']){
  const parse=body=>normalizeOfficialDocument(body,'alibaba',id)
  assert.deepEqual(parse(current).fields,parse(previous).fields)
  assert.equal(parse(current).fields.imageCount,'1 – 6')
  assert.throws(()=>parse(current.replaceAll('qwen-image-3.0','qwen-image-4.0')),/METADATA_/)
 }
})

test('Seedream 5.5 accepts the exact official series sections without a dated model ID in the body',async()=>{
 const document=(await fixture('volc-images.md')).replaceAll('doubao-seedream-5-5-261028','')
 const parse=body=>normalizeOfficialDocument(body,'volcengine','doubao-seedream-5-5-261028')
 const {fields,sourceNote}=parse(document)
 assert.deepEqual(fields.dimensions,['1K','1.5K','2K'])
 assert.match(fields.referenceImages,/^10 张/)
 assert.match(sourceNote,/Seedream 5.5 系列/)
 assert.throws(()=>parse(document.replace('Seedream 5.5（图片生成场景）','Seedream 5.6（图片生成场景）')),/METADATA_/)
 const boldLabels=document.replace('总像素取值范围：','**总像素取值范围**：').replace('宽高比取值范围：','**宽高比取值范围**：')
 assert.deepEqual(parse(boldLabels).fields,fields)
})

test('Seedream 5.5 pricing reads the new third band with the exact preceding boundary',async()=>{
 const previous=await fixture('volc-pricing.md')
 const document=previous.replace('2.61M < P ≤ 4.63M：0.23 |','2.61M < P ≤ 4.63M：0.23<br><br>* 4.63M < P ≤ 8.30M：0.52 |')
 const parse=body=>normalizeOfficialDocument(body,'volcengine','doubao-seedream-5-5-pricing')
 const {fields}=parse(document)
 assert.equal(fields.imageInputPrice,'¥0.05 / 张')
 assert.equal(fields.referencePrice,parse(previous).fields.referencePrice+'；4.63M–8.30M（不含下限）：¥0.52 / 张')
 assert.throws(()=>parse(document.replace('4.63M < P ≤ 8.30M','4.83M < P ≤ 8.30M')),/METADATA_DOCUMENT_SCHEMA_CHANGED/)
})

test('both Seedance editions recognize the revised capability mark',async()=>{
 for(const [name,id] of [['seedance20.md','doubao-seedance-2-0-260128'],['seedance25.md','doubao-seedance-2-5-260628']]){
  const previous=await fixture(name)
  const withNewMark=previous.replaceAll('✓','●')
  const parse=body=>normalizeOfficialDocument(body,'volcengine',id)
  assert.notEqual(withNewMark,previous)
  assert.deepEqual(parse(withNewMark).fields,parse(previous).fields)
  assert.throws(()=>parse(withNewMark.replace(/(\|\[生成有声视频\][^\n]*?\| +\|)●/, '$1—')),/METADATA_DOCUMENT_SCHEMA_CHANGED/)
 }
})

test('Grok metadata fetches its migrated official host and keeps the published source URL compatible',async()=>{
 const document=await fixture('xai-image.md')
 const source={source:'xai',id:'grok-imagine-image-2.0',scope:'endpoint'}
 const target={id:'grok',name:'Grok Imagine Image 2.0',provider:'xAI',boards:['text-to-image']}
 const registry={schemaVersion:1,revision:1,models:[{id:'grok',reviewedAt:'2026-11-20T00:00:00.000Z',targets:[target],sources:[source]}]}
 const result=await collectMediaMetadata({
  registry,media:{boards:[{id:'text-to-image',rows:[target]}]},
  fetcher:async(url,options)=>{
   assert.equal(url,'https://docs.grok.com/developers/model-capabilities/images/generation.md')
   assert.equal(options.redirect,'error')
   return new Response(document.replace('### Aspect Ratio','### Aspect ratio'),{headers:{'Content-Type':'text/markdown'}})
  },
 })
 assert.deepEqual(result.errors,[])
 assert.equal(result.documentRecords[0].url,'https://docs.x.ai/developers/model-capabilities/images/generation.md')
 assert.deepEqual(result.documentRecords[0].fields,normalizeOfficialDocument(document,'xai',source.id).fields)
 const video=await fixture('xai-video.md')
 const parse=body=>normalizeOfficialDocument(body,'xai','grok-imagine-video-1.5')
 assert.deepEqual(parse(video.replace('### Aspect Ratio','### Aspect ratio')).fields,parse(video).fields)
})

test('MiniMax H3 Max supports the current pricing table and keeps the original units',async()=>{
 const document=await fixture('minimax-pricing-2026-11-24.md')
 const parse=raw=>normalizeOfficialDocument(raw,'minimax','MiniMax-H3-Max-pricing')
 const result=parse(document)
 assert.deepEqual(result.fields,parse(await fixture('minimax-pricing.md')).fields)
 assert.equal(result.fields.videoOutputPrice,'768P：US$0.08 / 秒；480P：US$0.05 / 秒')
 assert.equal(result.fields.inputPrice,'768P 视频：US$0.143 / 秒；480P 视频：US$0.0553 / 秒')
 assert.equal(result.fields.imageInputPrice,'每任务前 2 张免费；额外每张 US$0.074')
 assert.match(result.sourceNote,/AA 此模型由 Fal 提供/)
 assert.match(parse(document.replace('first 2 free','first 3 free')).fields.imageInputPrice,/前 3 张免费/)
 for(const [before,after] of [
  ['<td>768P</td>','<td>1080P</td>'],
  ['<th>Task Type</th>','<th>Other</th>'],
  ['first 2 free','first unknown free'],
  ['\\$0.074','unknown']
 ]){
  const changed=document.replace(before,after)
  assert.notEqual(changed,document)
  assert.throws(()=>parse(changed),/METADATA_DOCUMENT_SCHEMA_CHANGED/)
 }
})


test('Seedream Pro spec still parses when the next section is 4.0 instead of Lite',async()=>{
 const document=await fixture('volc-images.md')
 const updated=document.replace('* **Seedream 5.0 lite','* **Seedream 4.0')
 assert.notEqual(updated,document)
 const parse=body=>normalizeOfficialDocument(body,'volcengine','seedream-5.0-pro')
 assert.deepEqual(parse(updated).fields,parse(document).fields)
})

test('Google official documents parse the plain Markdown rendering with the reviewed values',async()=>{
 const previous={omni:await fixture('google-omni.md'),guide:await fixture('google-image-guide.md'),pricing:await fixture('google-pricing.md'),nano21:await fixture('google-nano21.md'),lite:await fixture('google-lite.md')}
 const current={omni:await fixture('google-omni-2026-12-16.md'),guide:await fixture('google-image-guide-2026-12-16.md'),pricing:await fixture('google-pricing-2026-12-16.md'),nano21:await fixture('google-nano21-2026-12-16.md'),lite:await fixture('google-lite-2026-12-16.md')}
 const parse=(body,id)=>normalizeOfficialDocument(body,'google',id)
 const cases=[
  ['omni','gemini-omni-1.2-flash'],['guide','gemini-3.1-flash-image'],['guide','gemini-3-pro-image'],['guide','gemini-2.5-flash-image'],
  ['nano21','gemini-nano-banana-2.1'],['lite','gemini-3.1-flash-lite-image'],
  ['pricing','gemini-nano-banana-2.1-pricing'],['pricing','gemini-3.1-flash-image-pricing'],['pricing','gemini-3.1-flash-lite-image-pricing'],
  ['pricing','gemini-3-pro-image-pricing'],['pricing','gemini-2.5-flash-image-pricing'],['pricing','gemini-omni-1.2-flash-pricing'],
 ]
 for(const [page,id] of cases){
  const before=parse(previous[page],id),after=parse(current[page],id)
  assert.deepEqual(after.fields,before.fields,id)
  assert.equal(after.sourceNote,before.sourceNote,id)
 }
 assert.equal(parse(current.pricing,'gemini-3.1-flash-image-pricing').fields.referencePrice,'0.5K：US$0.045 / 张（仅图片输出）；1K：US$0.067 / 张（仅图片输出）；2K：US$0.101 / 张（仅图片输出）；4K：US$0.151 / 张（仅图片输出）')
 assert.deepEqual(parse(current.guide,'gemini-3.1-flash-image').fields.dimensions,['512px','1K','2K','4K'])
 assert.deepEqual(parse(current.omni,'gemini-omni-1.2-flash').fields.dimensions,['360p','720p','1080p（升采样）','4k（升采样）'])
 // Mutate only the model's own section so that a neighbouring model cannot satisfy the check.
 const block=(page,model,from,to)=>{const start=current[page].indexOf('{#'+model+'}');const changed=current[page].slice(start,current[page].indexOf('\n## ',start)).replace(from,to);assert.notEqual(changed,current[page].slice(start,current[page].indexOf('\n## ',start)));return current[page].slice(0,start)+changed+current[page].slice(current[page].indexOf('\n## ',start))}
 for(const [body,id,code] of [
  [block('pricing','gemini-2.5-flash-image','{#gemini-2.5-flash-image}','{#gemini-2.5-flash-image-preview}'),'gemini-2.5-flash-image-pricing','METADATA_IDENTITY_INVALID'],
  [block('pricing','gemini-2.5-flash-image','<th>\n\nNot available\n\n</th>\n<th>\n\n$0.30','<th>\n\nUnknown\n\n</th>\n<th>\n\n$0.30'),'gemini-2.5-flash-image-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [block('pricing','gemini-2.5-flash-image','\nStandard\n\n<table>','\nStandard tier\n\n<table>'),'gemini-2.5-flash-image-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [block('pricing','gemini-2.5-flash-image','<th>\n\nPaid Tier, per 1M tokens in USD','<th>\n\nPaid Tier'),'gemini-2.5-flash-image-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [block('pricing','gemini-2.5-flash-image','$0.039 per image','see billing'),'gemini-2.5-flash-image-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [block('pricing','gemini-omni-1.2-flash','$12.00 (video)','$12.00 (audio)'),'gemini-omni-1.2-flash-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [current.guide.replace('\n3.1 Flash Image\n\n| Aspect ratio','\n3.1 Flash Image Pro\n\n| Aspect ratio'),'gemini-3.1-flash-image','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [current.guide.replace('| Aspect ratio | 512px resolution','| Ratio | 512px resolution'),'gemini-3.1-flash-image','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [current.guide.replace(/^\| (\d+:\d+) \| \d+x\d+ \| 1290 \|$/gm,'| $1 | 1024 px | 1290 |'),'gemini-2.5-flash-image','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [current.omni.replace('### Output resolution {#output-resolution}','### Resolutions {#resolutions}'),'gemini-omni-1.2-flash','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [current.omni.replace(/^\| `(?:360p|720p|1080p|4k)` \|[^\n]*\n/gm,''),'gemini-omni-1.2-flash','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [current.omni.replace('from 3 to 10\n> seconds','from 3 to 12\n> seconds'),'gemini-omni-1.2-flash','METADATA_DOCUMENT_SCHEMA_CHANGED'],
 ]){
  assert.throws(()=>parse(body,id),error=>error.code===code,id+' '+code)
 }
})

test('Google metadata collection reads every registry source from the plain Markdown pages',async()=>{
 const registry=JSON.parse(await readFile(new URL('../scripts/config/media-metadata-registry.json',import.meta.url),'utf8'))
 const models=registry.models.filter(m=>m.sources.some(s=>s.source==='google')).map(m=>({...m,sources:m.sources.filter(s=>s.source==='google')}))
 const pages={
  'https://aistudio.google.com/docs/omni.md':await fixture('google-omni-2026-12-16.md'),
  'https://aistudio.google.com/docs/image-generation.md':await fixture('google-image-guide-2026-12-16.md'),
  'https://aistudio.google.com/docs/pricing.md':await fixture('google-pricing-2026-12-16.md'),
  'https://aistudio.google.com/docs/models/gemini-nano-banana-2.1.md':await fixture('google-nano21-2026-12-16.md'),
  'https://aistudio.google.com/docs/models/gemini-3.1-flash-lite-image.md':await fixture('google-lite-2026-12-16.md'),
 }
 const targets=models.flatMap(m=>m.targets),media={boards:[...new Set(targets.flatMap(t=>t.boards))].map(id=>({id,rows:targets.filter(t=>t.boards.includes(id)).map(t=>({id:t.id,name:t.name,provider:t.provider}))}))}
 const result=await collectMediaMetadata({registry:{...registry,models},media,fetcher:async url=>{
  assert.ok(Object.hasOwn(pages,url),url)
  return new Response(pages[url],{headers:{'Content-Type':'text/markdown'}})
 }})
 assert.deepEqual(result.errors,[])
 assert.equal(result.documentRecords.length,12)
 assert.ok(result.documentRecords.every(r=>r.status==='ok'))
})
