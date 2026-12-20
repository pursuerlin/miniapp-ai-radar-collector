import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {collectMediaMetadata,normalizeFal} from '../scripts/collect-media-metadata.mjs'
import {normalizeOfficialDocument} from '../scripts/media-official-documents.mjs'
const fixture=name=>readFile(new URL('./fixtures/media-official/'+name,import.meta.url),'utf8')
const fal=name=>readFile(new URL('./fixtures/media-metadata/'+name,import.meta.url),'utf8').then(JSON.parse)
const channelFields=fields=>({channelStatus:'在服务商目录中启用',channelLicense:'commercial（渠道分类，非权重许可证）',...fields})
const ratios=['auto','21:9','16:9','3:2','4:3','5:4','1:1','4:5','3:4','2:3','9:16','4:1','1:4','8:1','1:8']

test('fal edit inputs keep their parameters when the schema adds a presence-only anyOf',async()=>{
 const pro=await fal('fal-nano-banana-pro-edit-2026-12-19.json'),two=await fal('fal-nano-banana-2-edit-2026-12-19.json')
 const schemaOf=(body,name="NanoBananaProEditInput")=>body.models[0].openapi.components.schemas[name]
 // Since 2026-12-19 the edit inputs carry an anyOf that only says which input field must be present.
 assert.equal(schemaOf(pro).anyOf.length,3)
 assert.equal(schemaOf(two,"NanoBanana2EditInput").anyOf.length,6)
 assert.deepEqual(normalizeFal(pro,'fal-ai/nano-banana-pro/edit').fields,channelFields({dimensions:['1K','2K','4K'],aspectRatio:ratios,imageCount:'1 – 4；默认 1',imageInput:true,seedControl:true}))
 assert.deepEqual(normalizeFal(two,'fal-ai/nano-banana-2/edit').fields,channelFields({dimensions:['0.5K','1K','2K','4K'],aspectRatio:ratios,imageCount:'1 – 4；默认 1',imageInput:true,seedControl:true}))
 const withoutAnyOf=structuredClone(pro);delete schemaOf(withoutAnyOf).anyOf
 assert.deepEqual(normalizeFal(withoutAnyOf,'fal-ai/nano-banana-pro/edit').fields,normalizeFal(pro,'fal-ai/nano-banana-pro/edit').fields)
 // Only branches that refine presence are ignored. A branch that declares values or a field the base
 // schema does not define is not understood, so no parameter is read from the schema at all.
 const withAnyOf=anyOf=>{const body=structuredClone(pro);schemaOf(body).anyOf=anyOf;return normalizeFal(body,'fal-ai/nano-banana-pro/edit').fields}
 for(const anyOf of [
  [{properties:{resolution:{enum:['8K']}},required:['resolution']}],
  [{properties:{resolution:{const:'8K'}},required:['resolution']}],
  [{properties:{resolution:{$ref:'#/components/schemas/NanoBananaProEditOutput'}},required:['resolution']}],
  [{properties:{resolution:{type:'string',anyOf:[{const:'8K'}]}},required:['resolution']}],
  [{required:['image_url']}],
  [{required:['resolution'],not:{required:['prompt']}}],
  ['#/components/schemas/NanoBananaProEditInput'],
  [],
 ]){
  const fields=withAnyOf(anyOf)
  assert.notDeepStrictEqual(fields.dimensions,["1K","2K","4K"],JSON.stringify(anyOf))
  for(const key of ["aspectRatio","imageCount","imageInput","seedControl"])assert.equal(fields[key],undefined,key+" "+JSON.stringify(anyOf))
 }
 // A value-level anyOf on a single property keeps its existing meaning.
 const withResolutionChoice=structuredClone(pro);schemaOf(withResolutionChoice).properties.resolution={anyOf:[{enum:['1K','2K']},{type:'null'}]}
 assert.deepEqual(normalizeFal(withResolutionChoice,'fal-ai/nano-banana-pro/edit').fields.dimensions,['1K','2K'])
 assert.throws(()=>normalizeFal({...pro,models:[{...pro.models[0],endpoint_id:'fal-ai/nano-banana-2/edit'}]},'fal-ai/nano-banana-pro/edit'),error=>error.code==='METADATA_IDENTITY_INVALID')
})

test('OpenAI image edit page parses the 2026-12-20 layout where images follows prompt',async()=>{
 const previous=await fixture('openai-edit-2026-12-18.md'),current=await fixture('openai-edit-2026-12-20.md')
 assert.ok(previous.indexOf('- `images:')<previous.indexOf('- `prompt:'))
 assert.ok(current.indexOf('- `images:')>current.indexOf('- `prompt:'))
 const parse=(body,id)=>normalizeOfficialDocument(body,'openai',id)
 for(const model of ['gpt-image-2','gpt-image-2.5-sunburst','gpt-image-2.5-flare','gpt-image-2.6-sunburst','gpt-image-2.6-flare']){
  const id=model+'-edit',before=parse(previous,id),after=parse(current,id)
  assert.deepEqual(after.fields,before.fields,id)
  const {referenceImages:oldImages,imageInput:oldInput,...oldEvidence}=before.fieldEvidence,{referenceImages:newImages,imageInput:newInput,...newEvidence}=after.fieldEvidence
  assert.deepEqual(newEvidence,oldEvidence,id)
  assert.match(newImages,/maxItems: 16/,id);assert.match(newInput,/maxItems: 16/,id)
  assert.equal(after.sourceNote,before.sourceNote,id)
  assert.equal(after.fields.referenceImages,'最多 16 张',id)
  assert.equal(after.fields.imageInput,true,id)
 }
 // The block is read by its own top-level heading: a missing limit, a renamed parameter or a second
 // parameter with the same name is an error rather than a count taken from somewhere else.
 for(const body of [
  current.replace('`minItems: 1`, `maxItems: 16`','`minItems: 1`'),
  current.replace('- `images: optional array','- `image: optional array'),
  current+'\n- `images: optional array of object { file_id, image_url }`\n\n  `minItems: 1`, `maxItems: 32`\n',
 ]){
  assert.notEqual(body,current)
  assert.throws(()=>parse(body,'gpt-image-2.6-sunburst-edit'),error=>error.code==='METADATA_DOCUMENT_SCHEMA_CHANGED')
 }
 assert.equal(parse(current.replace('`minItems: 1`, `maxItems: 16`','`minItems: 1`, `maxItems: 12`'),'gpt-image-2-edit').fields.referenceImages,'最多 12 张')
})

test('metadata collection keeps every field across the 2026-12-19 fal and 2026-12-20 OpenAI changes',async()=>{
 const registry=JSON.parse(await readFile(new URL('../scripts/config/media-metadata-registry.json',import.meta.url),'utf8'))
 const keys=['nano-banana-pro-image-editing:fal:fal-ai/nano-banana-pro/edit','fal-fal-ai-nano-banana-2-edit:fal:fal-ai/nano-banana-2/edit',
  ...['gpt-image-2.6-sunburst','gpt-image-2.6-flare','gpt-image-2.5-sunburst','gpt-image-2.5-flare','gpt-image-2'].map(id=>'official-openai-'+id.replaceAll('.','-')+'-edit:openai:'+id+'-edit')]
 const models=registry.models.filter(m=>m.sources.some(s=>keys.includes(m.id+':'+s.source+':'+s.id)))
 assert.equal(models.length,7)
 const targets=models.flatMap(m=>m.targets),media={boards:[...new Set(targets.flatMap(t=>t.boards))].map(id=>({id,rows:targets.filter(t=>t.boards.includes(id)).map(t=>({id:t.id,name:t.name,provider:t.provider}))}))}
 const pro=await fal('fal-nano-banana-pro-edit-2026-12-19.json'),two=await fal('fal-nano-banana-2-edit-2026-12-19.json')
 const before=structuredClone(pro);delete before.models[0].openapi.components.schemas.NanoBananaProEditInput.anyOf
 const pages={
  'https://api.fal.ai/v1/models?endpoint_id=fal-ai%2Fnano-banana-pro%2Fedit&expand=openapi-3.0':before,
  'https://api.fal.ai/v1/models?endpoint_id=fal-ai%2Fnano-banana-2%2Fedit&expand=openapi-3.0':two,
  'https://developers.openai.com/api/reference/resources/images/methods/edit.md':await fixture('openai-edit-2026-12-18.md'),
 }
 const after={
  'https://api.fal.ai/v1/models?endpoint_id=fal-ai%2Fnano-banana-pro%2Fedit&expand=openapi-3.0':pro,
  'https://api.fal.ai/v1/models?endpoint_id=fal-ai%2Fnano-banana-2%2Fedit&expand=openapi-3.0':two,
  'https://developers.openai.com/api/reference/resources/images/methods/edit.md':await fixture('openai-edit-2026-12-20.md'),
 }
 const collect=table=>collectMediaMetadata({registry:{...registry,models},media,fetcher:async url=>{
  assert.ok(Object.hasOwn(table,url),url)
  const body=table[url]
  return typeof body==='string'?new Response(body,{headers:{'Content-Type':'text/markdown'}}):new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}})
 }})
 const old=await collect(pages)
 assert.deepEqual(old.errors,[])
 const result=await collect(after)
 assert.deepEqual(result.errors,[])
 const records=[...result.records,...result.documentRecords]
 assert.equal(records.length,7)
 assert.deepEqual(records.map(r=>r.key).sort(),[...keys].sort())
 for(const record of records){
  const previous=[...old.records,...old.documentRecords].find(r=>r.key===record.key)
  assert.equal(record.status,'ok',record.key)
  assert.deepEqual(record.fields,previous.fields,record.key)
  if(record.source==='openai'){
   assert.deepEqual({...record.fieldEvidence,referenceImages:0,imageInput:0},{...previous.fieldEvidence,referenceImages:0,imageInput:0},record.key)
   assert.match(record.fieldEvidence.referenceImages,/maxItems: 16/,record.key)
  }
 }
 assert.ok(records.filter(r=>r.source==='fal').every(r=>r.sourceUpdatedAt==='2026-12-19T03:23:31.307Z'||r.sourceUpdatedAt==='2026-12-19T03:23:31.200Z'))
})
