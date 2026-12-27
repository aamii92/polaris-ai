// Fixed backend endpoint, verified enumerations, no client-supplied URL or credentials.
const regions = ["Архангай","Өвөрхангай","Хөвсгөл"];
const respond = (data,status=200) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function relayNomad(request, env=process.env, fetcher=fetch) {
  if(request.headers.get("sec-fetch-site")==="cross-site")return respond({detail:"Зөвшөөрөгдөөгүй хүсэлт."},403);
  if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return respond({detail:"JSON шаардлагатай."},415);
  try {
    const reader=request.body?.getReader(); if(!reader)return respond({detail:"Хоосон хүсэлт."},400);
    let bytes=0; const decoder=new TextDecoder(); let raw="";
    while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2048){await reader.cancel();return respond({detail:"Хэт урт хүсэлт."},413);}raw+=decoder.decode(value,{stream:true});}
    const {region,days,interest,conditions}=JSON.parse(raw+decoder.decode());
    if(!regions.includes(region)||![1,2,3].includes(days)||!["all","food","craft","life"].includes(interest)||!["unknown","normal","caution"].includes(conditions))return respond({detail:"Буруу сонголт."},400);
    let base, headers={"Content-Type":"application/json"};
    const preview=env.VERCEL_ENV==="preview" && env.NEXT_PUBLIC_VOICE_API_URL;
    base=new URL(preview || env.NEXT_PUBLIC_API_URL || env.BACKEND_URL || "http://127.0.0.1:8000");
    if(base.username||base.password||!["http:","https:"].includes(base.protocol))throw new Error();
    if(preview){
      if(base.protocol!=="https:"||!base.hostname.endsWith(".vercel.app")||!env.VOICE_BACKEND_BYPASS_SECRET)throw new Error();
      headers["x-vercel-protection-bypass"]=env.VOICE_BACKEND_BYPASS_SECRET;
    }
    const upstream=await fetcher(new URL("/api/nomad/plan",base),{method:"POST",headers,body:JSON.stringify({region,days,interest,conditions}),cache:"no-store",redirect:"error",signal:AbortSignal.any([request.signal,AbortSignal.timeout(26000)])});
    if(!upstream.ok)throw new Error();
    const value=await upstream.json();
    if(!["gemini","rules"].includes(value.source)||!Array.isArray(value.ids)||value.ids.length>3||!value.ids.every(x=>typeof x==="string"&&x.length<40))throw new Error();
    return respond({source:value.source,ids:value.ids});
  } catch {return respond({detail:"AI зөвлөмж одоогоор боломжгүй."},503);}
}
