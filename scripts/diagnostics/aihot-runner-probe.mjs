// Diagnostic only: one request with the exact headers scripts/collect-aihot.mjs sends.
const url='https://aihot.news/api/v1/items?mode=all&window=7d&limit=1'
const started=Date.now()
try{
  const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mojing-AI-Radar/0.4 (+https://github.com/pursuerlin/miniapp-ai-radar)'},signal:AbortSignal.timeout(25000)})
  const text=await response.text()
  console.log(JSON.stringify({status:response.status,elapsedMs:Date.now()-started,headers:Object.fromEntries(response.headers),body:text.slice(0,300)}))
}catch(error){
  console.log(JSON.stringify({error:error.message,cause:error.cause?.message,code:error.cause?.code,elapsedMs:Date.now()-started}))
}
