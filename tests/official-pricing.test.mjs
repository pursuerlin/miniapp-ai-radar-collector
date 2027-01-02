import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {normalizeOfficialDocument} from '../scripts/media-official-documents.mjs'
import {collectMediaMetadata} from '../scripts/collect-media-metadata.mjs'
import {officialSourceSpec} from '../src/domain/media-official-sources.mjs'
const fixture=name=>readFile(new URL('./fixtures/media-official/'+name,import.meta.url),'utf8')

test('Wan pricing accepts both reviewed headers and explains combined input/output billing',async()=>{
 const old=await fixture('wan3-card.md'),current=await fixture('wan3-pricing-2026-11-19.md')
 const parse=body=>normalizeOfficialDocument(body,'alibaba','wan3.0-video-pricing')
 assert.equal(parse(current).fields.referencePrice,parse(old).fields.referencePrice)
 assert.equal(parse(current).fields.referencePrice,'480P：US$0.041256 / 秒；720P：US$0.082513 / 秒；1080P：US$0.165025 / 秒')
 assert.match(parse(current).sourceNote,/计费时长为输入与输出视频时长之和/)
 for(const body of [current.replaceAll('Per second','Per image'),current.replaceAll('(USD)','(CNY)'),current.replace('Billable duration = input video duration + output video duration.','Unknown duration.')])assert.throws(()=>parse(body),/DOCUMENT/)
})

test('Wan 3.0 reads the 2027-01-01 revision that spaces the frame rate unit',async()=>{
 const previous=await fixture('wan3.md'),current=await fixture('wan3-2027-01-01.md')
 const parse=body=>normalizeOfficialDocument(body,'alibaba','wan3.0-video')
 const before=parse(previous),after=parse(current)
 // The revision rewrites the summary sentence; every value it supplies is unchanged and only the fps quote differs.
 assert.deepEqual(after.fields,before.fields)
 assert.equal(after.fields.fps,'30')
 assert.equal(after.fieldEvidence.fps,'up to 30 seconds long at 30 fps')
 assert.equal(after.sourceNote,before.sourceNote)
 for(const key of Object.keys(after.fields))if(key!=='fps')assert.equal(after.fieldEvidence[key],before.fieldEvidence[key],key)
 // The value is read, not assumed, and only the two reviewed spellings of the unit are accepted.
 assert.equal(parse(current.replace('at 30 fps','at 24 fps')).fields.fps,'24')
 for(const body of [current.replace('at 30 fps','at 30 frames per second'),current.replace('up to 30 seconds long at 30 fps','up to 30 seconds long'),current.replaceAll('"model": "wan3.0-video"','"model": "wan3.0-video-prime"')]){
  assert.notEqual(body,current)
  assert.throws(()=>parse(body),/METADATA_DOCUMENT_SCHEMA_CHANGED/)
 }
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

test('Qwen Image reads the API reference that replaced the redirected text-to-image page',async()=>{
 const previous=await fixture('qwen-api.md'),current=await fixture('qwen-api-2026-12-27.md'),overview=await fixture('qwen-overview-2026-12-27.md')
 for(const id of ['qwen-image-3.0','qwen-image-3.0-pro']){
  const parse=body=>normalizeOfficialDocument(body,'alibaba',id)
  const before=parse(previous),after=parse(current)
  assert.deepEqual(after.fields,before.fields,id)
  assert.match(after.fieldEvidence.dimensions,/^<strong>Text-to-image \(T2I\)<\/strong>: The total number of pixels must be between 512\\\*512 and 2048\\\*2048\.$/,id)
  assert.match(after.fieldEvidence.aspectRatio,/aspect ratio ranges from 1:8 to 8:1\.$/,id)
  assert.match(after.fieldEvidence.imageCount,/^The number of output images\. 1 to 6 images can be output/,id)
  // The overview page the old path redirects to does not state the limits and is not a replacement document.
  assert.throws(()=>parse(overview),/METADATA_DOCUMENT_SCHEMA_CHANGED/,id)
  // Only the rows the specification cell spans may supply its values, and only the reviewed wording is read.
  for(const [body,code] of [
   [current.replace('rowSpan={4}','rowSpan={3}'),'METADATA_IDENTITY_INVALID'],
   [current.replace('between 512\\*512 and 2048\\*2048.','between 512\\*512 and 4096\\*4096.'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
   [current.replace('and the aspect ratio ranges from 1:8 to 8:1.','with the aspect ratio limited from 1:8 to 8:1.'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
   [current.replace('1 to 6 images can be output','1 to six images can be output'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
   [current.replaceAll('<strong>n</strong> `integer` (optional)','<strong>count</strong> `integer` (optional)'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
  ]){
   assert.notEqual(body,current)
   assert.throws(()=>parse(body),error=>error.code===code,id)
  }
 }
 // The values are read, not assumed: a revised range is reported as the document states it.
 assert.equal(normalizeOfficialDocument(current.replace('and the aspect ratio ranges from 1:8 to 8:1.','and the aspect ratio ranges from 1:4 to 4:1.'),'alibaba','qwen-image-3.0').fields.aspectRatio,'1:4 – 4:1')
 // Renaming the standard model's own row leaves the Pro model covered, but 3.0 must not read the shared cell.
 const renamed=current.replace('<p>qwen-image-3.0</p>','<p>qwen-image-3.1</p>')
 assert.throws(()=>normalizeOfficialDocument(renamed,'alibaba','qwen-image-3.0'),error=>error.code==='METADATA_IDENTITY_INVALID')
 assert.deepEqual(normalizeOfficialDocument(renamed,'alibaba','qwen-image-3.0-pro').fields,normalizeOfficialDocument(current,'alibaba','qwen-image-3.0-pro').fields)
})

test('Qwen Image reads the 2026-12-31 revision that adds 3.5 and removes the overview table',async()=>{
 const previous=await fixture('qwen-api-2026-12-27.md'),current=await fixture('qwen-api-2026-12-31.md')
 assert.ok(!current.includes('## Model Overview'))
 for(const id of ['qwen-image-3.0','qwen-image-3.0-pro']){
  const parse=body=>normalizeOfficialDocument(body,'alibaba',id)
  const before=parse(previous),after=parse(current)
  assert.deepEqual(after.fields,before.fields,id)
  assert.equal(after.sourceNote,before.sourceNote,id)
  // The pixel range is no longer in an overview table: the synchronous size bullet states it for every listed model.
  assert.equal(after.fieldEvidence.dimensions,after.fieldEvidence.aspectRatio,id)
  assert.match(after.fieldEvidence.dimensions,/^<strong>Text-to-image \(T2I\)<\/strong>: The pixel area ranges from 512\\\*512 to 2048\\\*2048, and the aspect ratio ranges from 1:8 to 8:1\.$/,id)
  assert.match(after.fieldEvidence.imageCount,/^The number of images to generate\. Specify an integer from `1` to `6`\. The default is `1`\.$/,id)
  // Only the reviewed wording is read.
  for(const [body,code] of [
   [current.replaceAll('The model ID. Valid values are','The model. Valid values are'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
   [current.replaceAll('The pixel area ranges from 512\\*512 to 2048\\*2048, and the aspect ratio ranges from 1:8 to 8:1.','The pixel area ranges from 512\\*512 to 4096\\*4096, and the aspect ratio ranges from 1:8 to 8:1.'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
   [current.replaceAll('and the aspect ratio ranges from 1:8 to 8:1.','with the aspect ratio limited from 1:8 to 8:1.'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
   [current.replaceAll('Specify an integer from `1` to `6`.','Specify an integer from `1` to six`.'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
   [current.replaceAll('<strong>n</strong> `integer` (Optional)','<strong>count</strong> `integer` (Optional)'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
  ]){
   assert.notEqual(body,current)
   assert.throws(()=>parse(body),error=>error.code===code,id)
  }
 }
 // The values are read, not assumed: a revised range is reported as the document states it.
 assert.equal(normalizeOfficialDocument(current.replaceAll('and the aspect ratio ranges from 1:8 to 8:1.','and the aspect ratio ranges from 1:4 to 4:1.'),'alibaba','qwen-image-3.0').fields.aspectRatio,'1:4 – 4:1')
 assert.equal(normalizeOfficialDocument(current.replaceAll('Specify an integer from `1` to `6`.','Specify an integer from `1` to `4`.'),'alibaba','qwen-image-3.0').fields.imageCount,'1 – 4')
 // The shared parameters are only read for a model ID the synchronous endpoint itself lists.
 const renamed=current.replaceAll('qwen-image-3.5, qwen-image-3.0-pro, qwen-image-3.0,','qwen-image-3.5, qwen-image-3.0-pro, qwen-image-3.1,')
 assert.notEqual(renamed,current)
 assert.throws(()=>normalizeOfficialDocument(renamed,'alibaba','qwen-image-3.0'),error=>error.code==='METADATA_IDENTITY_INVALID')
 assert.deepEqual(normalizeOfficialDocument(renamed,'alibaba','qwen-image-3.0-pro').fields,normalizeOfficialDocument(current,'alibaba','qwen-image-3.0-pro').fields)
})

test('Qwen Image metadata reads the 2026-12-31 revision without errors and keeps the published source URL',async()=>{
 const registry=JSON.parse(await readFile(new URL('../scripts/config/media-metadata-registry.json',import.meta.url),'utf8'))
 const pages={
  'https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference.md':await fixture('qwen-api-2026-12-31.md'),
  'https://www.alibabacloud.com/help/en/model-studio/qwen-image-3-0.md':await fixture('qwen3.md'),
  'https://www.alibabacloud.com/help/en/model-studio/qwen-image-3-0-pro.md':await fixture('qwen3pro.md'),
 }
 const models=registry.models.filter(m=>m.id.includes('alibaba-qwen-image-3.0'))
 const targets=models.flatMap(m=>m.targets),media={boards:[...new Set(targets.flatMap(t=>t.boards))].map(id=>({id,rows:targets.filter(t=>t.boards.includes(id)).map(t=>({id:t.id,name:t.name,provider:t.provider}))}))}
 const result=await collectMediaMetadata({registry:{...registry,models},media,fetcher:async url=>{
  assert.ok(Object.hasOwn(pages,url),url)
  return new Response(pages[url],{headers:{'Content-Type':'text/markdown'}})
 }})
 assert.deepEqual(result.errors,[])
 assert.equal(result.documentRecords.length,4)
 assert.ok(result.documentRecords.every(r=>r.status==='ok'))
 for(const key of ['official-alibaba-qwen-image-3.0:alibaba:qwen-image-3.0','official-alibaba-qwen-image-3.0-pro:alibaba:qwen-image-3.0-pro']){
  const record=result.documentRecords.find(r=>r.key===key)
  assert.equal(record?.url,'https://www.alibabacloud.com/help/en/model-studio/text-to-image.md',key)
  assert.deepEqual(record?.fields,{dimensions:'512×512 – 2048×2048 像素档位；非方形尺寸见原文',aspectRatio:'1:8 – 8:1',imageCount:'1 – 6'},key)
 }
})

test('a redirected metadata source is reported as its HTTP status, not as a request failure',async()=>{
 const target={id:'wan',name:'Wan 3.0 Video',provider:'Alibaba',boards:['text-to-video']}
 const registry={schemaVersion:1,revision:1,models:[{id:'wan',reviewedAt:'2026-11-18T07:48:40.487Z',targets:[target],sources:[{source:'alibaba',id:'wan3.0-video',scope:'endpoint'}]}]}
 let requests=0
 const result=await collectMediaMetadata({registry,media:{boards:[{id:'text-to-video',rows:[target]}]},fetcher:async(url,options)=>{
  requests++
  assert.equal(url,'https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference.md')
  assert.equal(options.redirect,'manual')
  return new Response(null,{status:301,headers:{Location:'https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation.md'}})
 }})
 // A moved document is not transient: it is requested once and never followed.
 assert.equal(requests,1)
 assert.deepEqual(result.errors,[{key:'wan:alibaba:wan3.0-video',code:'METADATA_HTTP_301',documentSource:'alibaba'}])
 assert.deepEqual(result.documentRecords,[])
})

test('Qwen Image metadata fetches the moved API reference and keeps the published source URL compatible',async()=>{
 const registry=JSON.parse(await readFile(new URL('../scripts/config/media-metadata-registry.json',import.meta.url),'utf8'))
 const pages={
  'https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference.md':await fixture('qwen-api-2026-12-27.md'),
  'https://www.alibabacloud.com/help/en/model-studio/qwen-image-3-0.md':await fixture('qwen3.md'),
  'https://www.alibabacloud.com/help/en/model-studio/qwen-image-3-0-pro.md':await fixture('qwen3pro.md'),
 }
 const models=registry.models.filter(m=>m.id.includes('alibaba-qwen-image-3.0'))
 const targets=models.flatMap(m=>m.targets),media={boards:[...new Set(targets.flatMap(t=>t.boards))].map(id=>({id,rows:targets.filter(t=>t.boards.includes(id)).map(t=>({id:t.id,name:t.name,provider:t.provider}))}))}
 const result=await collectMediaMetadata({registry:{...registry,models},media,fetcher:async url=>{
  assert.ok(Object.hasOwn(pages,url),url)
  return new Response(pages[url],{headers:{'Content-Type':'text/markdown'}})
 }})
 assert.deepEqual(result.errors,[])
 assert.equal(result.documentRecords.length,4)
 assert.ok(result.documentRecords.every(r=>r.status==='ok'))
 for(const key of ['official-alibaba-qwen-image-3.0:alibaba:qwen-image-3.0','official-alibaba-qwen-image-3.0-pro:alibaba:qwen-image-3.0-pro'])assert.equal(result.documentRecords.find(r=>r.key===key)?.url,'https://www.alibabacloud.com/help/en/model-studio/text-to-image.md',key)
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
   assert.equal(options.redirect,'manual')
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

test('OpenAI image reference pages parse the 2026-12-18 layout with the reviewed values',async()=>{
 const generate=await fixture('openai-generate-2026-12-18.md'),edit=await fixture('openai-edit-2026-12-18.md')
 const parse=(body,id)=>normalizeOfficialDocument(body,'openai',id)
 const sizes=['1024x1024','1536x1024','1024x1536'],limits='自定义尺寸宽高均为 16 的倍数，单边不超过 3840 像素；比例 1:3–3:1；总像素 655,360–8,294,400'
 for(const page of [generate,edit]){
  const editing=page===edit,suffix=editing?'-edit':''
  for(const model of ['gpt-image-2','gpt-image-2.5-sunburst','gpt-image-2.5-flare','gpt-image-2.6-sunburst','gpt-image-2.6-flare']){
   const id=model+suffix+(model.includes('2.6')&&!editing?'-generate':'')
   const {fields,sourceNote}=parse(page,id)
   const extended=model.includes('2.5')||model.includes('2.6')
   assert.deepEqual(fields.quality,extended?['low','medium','high','xhigh','max','auto']:['low','medium','high','auto'],id)
   assert.deepEqual(fields.dimensions,sizes,id)
   assert.equal(fields.imageCount,'1 – 10',id)
   if(model.includes('2.6'))assert.equal(fields.constraints,undefined,id)
   else assert.equal(fields.constraints,limits+(model.includes('2.5')?'；超过 2560x1440 为实验性':'')+'。',id)
   if(editing){assert.equal(fields.referenceImages,'最多 16 张',id);assert.equal(fields.imageInput,true,id)}else assert.equal(fields.referenceImages,undefined,id)
   // gpt-image-2 is no longer selectable; the page only documents it as deprecated.
   assert.equal(/2027-02-10/.test(sourceNote),model==='gpt-image-2',id)
  }
 }
 assert.match(parse(edit,'gpt-image-2-edit').sourceNote,/计划关闭日 2027-02-10/)
 for(const [body,id,code] of [
  [generate.replaceAll('"gpt-image-2.5-sunburst"','"gpt-image-2.5-sunburst-pro"'),'gpt-image-2.5-sunburst','METADATA_IDENTITY_INVALID'],
  [generate.replaceAll('"gpt-image-2.6-sunburst"','"gpt-image-2.6-sunburst-pro"'),'gpt-image-2.6-sunburst-generate','METADATA_IDENTITY_INVALID'],
  [edit.replaceAll('The deprecated `gpt-image-2` and `gpt-image-2-2026-04-21` models','The deprecated `gpt-image-1` and `gpt-image-1-2026-04-21` models'),'gpt-image-2-edit','METADATA_IDENTITY_INVALID'],
  [generate.replace('Choose `low`, `medium`, or `high`.','Choose `low` or `high`.'),'gpt-image-2','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [generate.replaceAll('Both edges must be multiples of 16 and at most 3840 pixels.','Both edges must be multiples of 16 and at most 3840px.'),'gpt-image-2','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [generate.replaceAll('resolutions above `2560x1440` are experimental.','larger resolutions are experimental.'),'gpt-image-2.5-flare','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [generate.replaceAll('a standard size such as `1024x1024`, `1536x1024` or `1024x1536`','a standard size such as `1024x1024` or `1536x1024`'),'gpt-image-2','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [generate.replace('    - `"gpt-image-2.5-flare"`\n',''),'gpt-image-2.5-flare','METADATA_IDENTITY_INVALID'],
 ]){
  assert.notEqual(body,id.endsWith('-edit')?edit:generate)
  assert.throws(()=>parse(body,id),error=>error.code===code,id+' '+code)
 }
 // The page names the model families that accept xhigh and max; a narrower sentence narrows the values.
 const narrowed=generate.replace('GPT Image 2.6 and 2.5 Sunburst and Flare also support','GPT Image 2.5 Sunburst and Flare also support')
 assert.deepEqual(parse(narrowed,'gpt-image-2.6-flare-generate').fields.quality,['low','medium','high','auto'])
 assert.deepEqual(parse(narrowed,'gpt-image-2.5-flare').fields.quality,['low','medium','high','xhigh','max','auto'])
 assert.equal(parse(edit.replace('`maxItems: 16`','`maxItems: 32`'),'gpt-image-2.6-sunburst-edit').fields.referenceImages,'最多 32 张')
})

test('Volcengine pricing and Seedance 2.5 spec parse the 2026-12-18 layout',async()=>{
 const pricing=await fixture('volc-pricing-2026-12-18.md'),previous=await fixture('volc-pricing-2026-11-19.md'),spec=await fixture('seedance25-2026-12-18.md')
 const parse=(body,id)=>normalizeOfficialDocument(body,'volcengine',id)
 for(const version of ['2.5','2.0'])assert.deepEqual(parse(pricing,'doubao-seedance-'+version+'-pricing').fields,parse(previous,'doubao-seedance-'+version+'-pricing').fields)
 const five5=parse(pricing,'doubao-seedream-5-5-pricing').fields
 assert.equal(five5.imageInputPrice,'¥0.05 / 张')
 assert.equal(five5.referencePrice,'总像素 ≤ 2.61M：¥0.13 / 张；2.61M–4.63M（不含下限）：¥0.23 / 张；4.63M–8.30M（不含下限）：¥0.52 / 张')
 assert.deepEqual(parse(pricing,'doubao-seedream-5-0-pro-pricing').fields,parse(previous,'doubao-seedream-5-0-pro-pricing').fields)
 for(const [body,id,code] of [
  [pricing.replace('#### 计费单价\n\n|模型 |输出视频分辨率','#### 单价\n\n|模型 |输出视频分辨率'),'doubao-seedance-2.5-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [pricing.replace('|<br>70.00<br> |<br>42.00<br> |','|<br>70.00<br> |<br>unknown<br> |'),'doubao-seedance-2.5-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [pricing.replace('4.63M < P ≤ 8.30M：0.52','4.83M < P ≤ 8.30M：0.52'),'doubao-seedream-5-5-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [pricing.replace('2.61M < P ≤ 4.63M：0.23','2.61M < P ≤ 4.83M：0.23'),'doubao-seedream-5-5-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [pricing.replace('首张免费<br><br>第 2 张起：0.02','首张免费<br><br>第 2 张起：免费'),'doubao-seedream-5-0-pro-pricing','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [pricing.replace('|Doubao\\-Seedream\\-5.5 |','|Doubao\\-Seedream\\-5.5\\-pro |'),'doubao-seedream-5-5-pricing','METADATA_IDENTITY_INVALID'],
 ]){
  assert.notEqual(body,pricing)
  assert.throws(()=>parse(body,id),error=>error.code===code,id+' '+code)
 }
 // The 2.5 capability table moved the model IDs into a row and relabelled the output rows; the 2.0 page keeps the earlier table.
 const before=parse(await fixture('seedance25.md'),'doubao-seedance-2-5-260628')
 assert.deepEqual(parse(spec,'doubao-seedance-2-5-260628').fields,before.fields)
 assert.deepEqual(parse(await fixture('seedance20.md'),'doubao-seedance-2-0-260128').fields,parse((await fixture('seedance20.md')).replaceAll('◉','✓'),'doubao-seedance-2-0-260128').fields)
 assert.deepEqual(parse(spec.replaceAll('◉','●'),'doubao-seedance-2-5-260628').fields,before.fields)
 for(const [body,id,code] of [
  [spec.replace('|**模型 ID** |doubao\\-seedance\\-2\\-5\\-260628 |','|**模型 ID** |doubao\\-seedance\\-2\\-5\\-flash\\-261115 |'),'doubao-seedance-2-5-260628','METADATA_IDENTITY_INVALID'],
  [spec.replace(/(\|\[原生多语言视频\][^\n]*?\|)◉/,'$1—'),'doubao-seedance-2-5-260628','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [spec.replace('Seedance\\-2.5 系列原生支持多种语言的提示词输入和有声视频生成','Seedance\\-2.5 系列原生支持多种语言的提示词输入'),'doubao-seedance-2-5-260628','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [spec.replace(/(\|\[首帧生视频\][^\n]*?\|)◉/,'$1—'),'doubao-seedance-2-5-260628','METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [spec.replace('[时长](https://docs.volcengine.com/docs/82379/2607688#2.5_duration)','[时长范围](https://docs.volcengine.com/docs/82379/2607688#2.5_duration)'),'doubao-seedance-2-5-260628','METADATA_DOCUMENT_SCHEMA_CHANGED'],
 ]){
  assert.notEqual(body,spec)
  assert.throws(()=>parse(body,id),error=>error.code===code,id+' '+code)
 }
 assert.deepEqual(parse(spec.replace('|mp4<br><br>mov |mp4<br><br>mov |','|mp4 |mp4 |'),'doubao-seedance-2-5-260628').fields.outputFormat,['mp4'])
 assert.equal(parse(spec.replace('4~30 秒；<br><br>\\-1','4~15 秒；<br><br>\\-1'),'doubao-seedance-2-5-260628').fields.duration,'4 – 15 秒')
 assert.equal(parse(spec.replace('30 张图','20 张图'),'doubao-seedance-2-5-260628').fields.referenceImages,'全模态参考最多 20 张；首帧 1 张、首尾帧 2 张')
})

test('Seedance 2.5 reads its merged 2.6 page from the 2.5 column only',async()=>{
 const merged=await fixture('seedance25-26-2026-12-19.md')
 const parse=body=>normalizeOfficialDocument(body,'volcengine','doubao-seedance-2-5-260628')
 const before=parse(await fixture('seedance25.md'))
 const {fields,fieldEvidence}=parse(merged)
 assert.deepEqual(fields,before.fields)
 assert.match(fieldEvidence.nativeAudio,/Seedance-2\.6 和 Seedance-2\.5 系列均支持多语言提示词输入和有声视频生成/)
 assert.match(fieldEvidence.constraints,/Seedance-2\.6 和 Seedance-2\.5 输出的 1080p、4K 视频均采用 10bit 位深与 H\.265\/HEVC 编码/)
 // The merged page is fetched from its new path while the published attribution URL stays the reviewed one.
 assert.equal(officialSourceSpec('volcengine','doubao-seedance-2-5-260628').url,'https://docs.volcengine.com/docs/zh/ark/seedance-2-5.md')
 assert.equal(officialSourceSpec('volcengine','doubao-seedance-2-0-260128').url,'https://docs.volcengine.com/docs/zh/ark/seedance-2-0.md')
 // Edit one table row in place so that only that row of the capability table changes.
 const inRow=(name,from,to)=>{const lines=merged.split('\n'),i=lines.findIndex(l=>l.startsWith('|')&&l.includes(name));assert.ok(i>=0,name);const changed=lines[i].replace(from,to);assert.notEqual(changed,lines[i],name+' '+from);lines[i]=changed;return lines.join('\n')}
 // The neighbouring 2.6 and 2.5-flash columns never leak into the 2.5 record.
 assert.deepEqual(parse(inRow('[分辨率](','|720p（8bit 位深）<br><br>1080p（10bit 位深）<br><br>4K（10bit 位深） |480p','|8K |480p')).fields,before.fields)
 assert.deepEqual(parse(inRow('**参考素材数量上限**','|20<br><br>10 张图','|20<br><br>9 张图')).fields,before.fields)
 // The 2.5 column itself is the one that is read.
 assert.equal(parse(inRow('**参考素材数量上限**','|50<br><br>30 张图<br><br>10 个视频<br><br>10 个音频 |50<br><br>30 张图','|50<br><br>30 张图<br><br>10 个视频<br><br>10 个音频 |50<br><br>31 张图')).fields.referenceImages,'全模态参考最多 31 张；首帧 1 张、首尾帧 2 张')
 for(const [body,code] of [
  [inRow('**模型 ID**','|doubao\\-seedance\\-2\\-5\\-260628 |','|doubao\\-seedance\\-2\\-6\\-261215 |'),'METADATA_IDENTITY_INVALID'],
  [inRow('|模型 / 能力 |','|[Seedance-2.5](','|[Seedance-2.6]('),'METADATA_IDENTITY_INVALID'],
  [merged+'\n|模型 / 能力 |[Seedance-2.5](https://ark.volcengine.com/region:cn-beijing/model/detail?Id=doubao-seedance-2-5&projectName=default) |\n|---|---|\n|**模型 ID** |doubao\\-seedance\\-2\\-5\\-260628 |\n','METADATA_IDENTITY_INVALID'],
  [inRow('[时长](',' |4~30 秒；<br><br>\\-1 |4~30 秒；<br><br>\\-1 |4~30 秒；<br><br>\\-1 |',' |4~30 秒；<br><br>\\-1 |4~30 秒；<br><br>\\-1 |'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [merged.replace('**Seedance\\-2.6 和 Seedance\\-2.5 输出的 1080p、4K 视频均采用 10bit 位深与 H.265/HEVC 编码**','**Seedance\\-2.6 输出的 1080p、4K 视频均采用 10bit 位深与 H.265/HEVC 编码**'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [merged.replace('Seedance\\-2.6 和 Seedance\\-2.5 系列均支持多语言提示词输入和有声视频生成','Seedance\\-2.6 系列支持多语言提示词输入和有声视频生成'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
 ])assert.throws(()=>parse(body),error=>error.code===code,code)
 // Collection fetches the merged page from its new path and keeps the published URL.
 const target={id:'57913d03-a959-4752-8027-8991612448ed',name:'Dreamina Seedance 2.5',provider:'ByteDance Seed',boards:['text-to-video']}
 const registry={schemaVersion:1,revision:1,models:[{id:'official-volcengine-doubao-seedance-2-5-260628',reviewedAt:'2026-11-18T06:46:34.565Z',targets:[target],sources:[{source:'volcengine',id:'doubao-seedance-2-5-260628',scope:'endpoint'}]}]}
 const collected=await collectMediaMetadata({registry,media:{boards:[{id:'text-to-video',rows:[target]}]},fetcher:async url=>{
  assert.equal(url,'https://docs.volcengine.com/docs/zh/ark/seedance-2-5-and-2-6.md')
  return new Response(merged,{headers:{'Content-Type':'text/markdown'}})
 }})
 assert.deepEqual(collected.errors,[])
 assert.equal(collected.documentRecords[0].url,'https://docs.volcengine.com/docs/zh/ark/seedance-2-5.md')
 assert.deepEqual(collected.documentRecords[0].fields,before.fields)
})

test('Seedance 2.5 reads the 2026-12-22 revision that adds a 2.6-flash column and rewords the 10bit sentence',async()=>{
 const revised=await fixture('seedance25-26-2026-12-22.md')
 const parse=body=>normalizeOfficialDocument(body,'volcengine','doubao-seedance-2-5-260628')
 const before=parse(await fixture('seedance25.md'))
 const {fields,fieldEvidence}=parse(revised)
 assert.deepEqual(fields,before.fields)
 assert.match(fieldEvidence.constraints,/Seedance-2\.6 和 Seedance-2\.5 输出的 1080p、4K 视频，以及 Seedance-2\.6-flash 输出的 1080p 视频，均采用 10bit 位深与 H\.265\/HEVC 编码/)
 assert.match(fieldEvidence.nativeAudio,/生成有声视频：◉；Model ID：doubao-seedance-2-5-260628/)
 // Edit one table row in place so that only that row of the capability table changes.
 const inRow=(name,from,to)=>{const lines=revised.split('\n'),i=lines.findIndex(l=>l.startsWith('|')&&l.includes(name));assert.ok(i>=0,name);const changed=lines[i].replace(from,to);assert.notEqual(changed,lines[i],name+' '+from);lines[i]=changed;return lines.join('\n')}
 // The neighbouring 2.6, 2.6-flash and 2.5-flash columns never leak into the 2.5 record.
 assert.deepEqual(parse(inRow('[分辨率](','1080p（10bit 位深） |480p','8K |480p')).fields,before.fields)
 assert.deepEqual(parse(inRow('**参考素材数量上限**','|20<br><br>10 张图','|20<br><br>9 张图')).fields,before.fields)
 // The 2.5 column itself is the one that is read.
 assert.equal(parse(inRow('**参考素材数量上限**','|20<br><br>10 张图<br><br>5 个视频<br><br>5 个音频 |50<br><br>30 张图','|20<br><br>10 张图<br><br>5 个视频<br><br>5 个音频 |50<br><br>31 张图')).fields.referenceImages,'全模态参考最多 31 张；首帧 1 张、首尾帧 2 张')
 for(const [body,code] of [
  [inRow('**模型 ID**','|doubao\\-seedance\\-2\\-5\\-260628 |','|doubao\\-seedance\\-2\\-6\\-261215 |'),'METADATA_IDENTITY_INVALID'],
  [inRow('|模型 / 能力 |','|[Seedance-2.5](','|[Seedance-2.6]('),'METADATA_IDENTITY_INVALID'],
  [inRow('[时长](',' |4~30 秒；<br><br>\\-1 |4~30 秒；<br><br>\\-1 |4~30 秒；<br><br>\\-1 |4~30 秒；<br><br>\\-1 |',' |4~30 秒；<br><br>\\-1 |4~30 秒；<br><br>\\-1 |4~30 秒；<br><br>\\-1 |'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [inRow('[生成有声视频]',' |◉ |◉ |◉ |◉ |',' |◉ |◉ |— |◉ |'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
  [revised.replace('**Seedance\\-2.6 和 Seedance\\-2.5 输出的 1080p、4K 视频，以及 Seedance\\-2.6\\-flash 输出的 1080p 视频，均采用 10bit 位深与 H.265/HEVC 编码**','**Seedance\\-2.6 和 Seedance\\-2.6\\-flash 输出的 1080p、4K 视频，均采用 10bit 位深与 H.265/HEVC 编码**'),'METADATA_DOCUMENT_SCHEMA_CHANGED'],
 ])assert.throws(()=>parse(body),error=>error.code===code,code)
 // Collection still fetches the merged page from its new path, keeps the published URL and reports no error.
 const target={id:'57913d03-a959-4752-8027-8991612448ed',name:'Dreamina Seedance 2.5',provider:'ByteDance Seed',boards:['text-to-video']}
 const registry={schemaVersion:1,revision:1,models:[{id:'official-volcengine-doubao-seedance-2-5-260628',reviewedAt:'2026-11-18T06:46:34.565Z',targets:[target],sources:[{source:'volcengine',id:'doubao-seedance-2-5-260628',scope:'endpoint'}]}]}
 const collected=await collectMediaMetadata({registry,media:{boards:[{id:'text-to-video',rows:[target]}]},fetcher:async url=>{
  assert.equal(url,'https://docs.volcengine.com/docs/zh/ark/seedance-2-5-and-2-6.md')
  return new Response(revised,{headers:{'Content-Type':'text/markdown'}})
 }})
 assert.deepEqual(collected.errors,[])
 assert.equal(collected.documentRecords[0].url,'https://docs.volcengine.com/docs/zh/ark/seedance-2-5.md')
 assert.deepEqual(collected.documentRecords[0].fields,before.fields)
})

test('MiniMax H3 Max pricing reads the added 1080P tier and keeps the two-tier table',async()=>{
 const document=await fixture('minimax-pricing-2026-12-18.md')
 const parse=raw=>normalizeOfficialDocument(raw,'minimax','MiniMax-H3-Max-pricing')
 const result=parse(document)
 assert.equal(result.fields.videoOutputPrice,'1080P：US$0.16 / 秒；768P：US$0.08 / 秒；480P：US$0.05 / 秒')
 assert.equal(result.fields.inputPrice,'1080P 视频：US$0.143 / 秒；768P 视频：US$0.143 / 秒；480P 视频：US$0.0553 / 秒')
 assert.equal(result.fields.imageInputPrice,'每任务前 2 张免费；额外每张 US$0.074')
 assert.equal(result.fields.billingBasis,'MiniMax 标准 API · 美元')
 assert.match(result.sourceNote,/AA 此模型由 Fal 提供/)
 assert.equal(parse(await fixture('minimax-pricing-2026-11-24.md')).fields.videoOutputPrice,'768P：US$0.08 / 秒；480P：US$0.05 / 秒')
 for(const [before,after] of [
  ['<td rowSpan="3">**MiniMax-H3-Max**\\','<td rowSpan="2">**MiniMax-H3-Max**\\'],
  ['<td>1080P</td>','<td>2K</td>'],
  ['<td rowSpan="3">\\$0.074\\','<td rowSpan="2">\\$0.074\\'],
  ['<td>1080P</td>\n      <td>All</td>','<td>1080P</td>\n      <td>t2v</td>'],
  ['first 2 free','first unknown free'],
 ]){
  const changed=document.replace(before,after)
  assert.notEqual(changed,document)
  assert.throws(()=>parse(changed),/METADATA_DOCUMENT_SCHEMA_CHANGED/)
 }
})

test('OpenAI, Volcengine and MiniMax metadata collection reads every registry source from the 2026-12-18 pages',async()=>{
 const registry=JSON.parse(await readFile(new URL('../scripts/config/media-metadata-registry.json',import.meta.url),'utf8'))
 const pages={
  'https://developers.openai.com/api/reference/resources/images/methods/generate.md':await fixture('openai-generate-2026-12-18.md'),
  'https://developers.openai.com/api/reference/resources/images/methods/edit.md':await fixture('openai-edit-2026-12-18.md'),
  'https://developers.openai.com/api/docs/guides/image-generation.md':await fixture('openai-guide.md'),
  'https://developers.openai.com/api/docs/pricing.md':await fixture('openai-pricing.md'),
  'https://docs.volcengine.com/docs/zh/ark/seedance-2-5-and-2-6.md':await fixture('seedance25-26-2026-12-19.md'),
  'https://docs.volcengine.com/docs/zh/ark/seedance-2-0.md':await fixture('seedance20.md'),
  'https://docs.volcengine.com/docs/zh/ark/image-generation-api.md':await fixture('volc-images.md'),
  'https://docs.volcengine.com/docs/zh/ark/model-pricing.md':await fixture('volc-pricing-2026-12-18.md'),
  'https://platform.minimax.io/docs/api-reference/video-generation-v2-create.md':await fixture('minimax-video.md'),
  'https://platform.minimax.io/docs/api-reference/image-generation-h3-edits.md':await fixture('minimax-edits.md'),
  'https://platform.minimax.io/docs/pricing/overview.md':await fixture('minimax-pricing-2026-12-18.md'),
 }
 const models=registry.models.map(m=>({...m,sources:m.sources.filter(s=>['openai','volcengine','minimax'].includes(s.source))})).filter(m=>m.sources.length)
 const targets=models.flatMap(m=>m.targets),media={boards:[...new Set(targets.flatMap(t=>t.boards))].map(id=>({id,rows:targets.filter(t=>t.boards.includes(id)).map(t=>({id:t.id,name:t.name,provider:t.provider}))}))}
 const result=await collectMediaMetadata({registry:{...registry,models},media,fetcher:async url=>{
  assert.ok(Object.hasOwn(pages,url),url)
  return new Response(pages[url],{headers:{'Content-Type':'text/markdown'}})
 }})
 assert.deepEqual(result.errors,[])
 assert.equal(result.documentRecords.length,models.reduce((sum,m)=>sum+m.sources.length,0))
 assert.ok(result.documentRecords.every(r=>r.status==='ok'))
 for(const key of [
  'official-openai-gpt-image-2-5-sunburst:openai:gpt-image-2.5-sunburst','official-openai-gpt-image-2-5-flare:openai:gpt-image-2.5-flare','official-openai-gpt-image-2:openai:gpt-image-2',
  'official-gpt-image-2.6-sunburst-generate:openai:gpt-image-2.6-sunburst-generate','official-gpt-image-2.6-flare-generate:openai:gpt-image-2.6-flare-generate',
  'official-openai-gpt-image-2-6-sunburst-edit:openai:gpt-image-2.6-sunburst-edit','official-openai-gpt-image-2-6-flare-edit:openai:gpt-image-2.6-flare-edit',
  'official-openai-gpt-image-2-5-sunburst-edit:openai:gpt-image-2.5-sunburst-edit','official-openai-gpt-image-2-5-flare-edit:openai:gpt-image-2.5-flare-edit','official-openai-gpt-image-2-edit:openai:gpt-image-2-edit',
  'official-volcengine-doubao-seedance-2-5-260628:volcengine:doubao-seedance-2-5-260628',
  'pricing-volcengine-doubao-seedream-5-5-pricing:volcengine:doubao-seedream-5-5-pricing','pricing-volcengine-doubao-seedream-5-0-pro-pricing:volcengine:doubao-seedream-5-0-pro-pricing',
  'pricing-volcengine-doubao-seedance-2.5-pricing:volcengine:doubao-seedance-2.5-pricing','pricing-volcengine-doubao-seedance-2.0-pricing:volcengine:doubao-seedance-2.0-pricing',
  'pricing-minimax-MiniMax-H3-Max-pricing:minimax:MiniMax-H3-Max-pricing',
 ])assert.equal(result.documentRecords.find(r=>r.key===key)?.status,'ok',key)
})
