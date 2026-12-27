import {regions,interests,experiences,knowledge,filterExperiences,candidatesFor,makePlan} from "./nomad-data.mjs";
const $ = id => document.getElementById(id);
const el = (tag,text,cls) => {const n=document.createElement(tag); if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const key = "polaris_nomad_v1_";
function read(name,fallback){try{return JSON.parse(localStorage.getItem(key+name))??fallback;}catch{return fallback;}}
function write(name,value){try{localStorage.setItem(key+name,JSON.stringify(value));return true;}catch{return false;}}
function array(name){const v=read(name,[]);return Array.isArray(v)?v:[];}
function options(select,values){for(const [v,t] of values){const o=el("option",t);o.value=v;select.append(o);}}
function button(text,fn){const b=el("button",text,"secondary");b.type="button";b.addEventListener("click",fn);return b;}
const regionOptions=regions.map(r=>[r,r]), typeOptions=Object.entries(interests);
options($("region"),regionOptions);options($("type"),typeOptions);
options($("host").elements.region,regionOptions);options($("host").elements.type,typeOptions.slice(1));
options($("plan").elements.region,regionOptions);options($("plan").elements.interest,typeOptions);
function renderExperiences(){
  const list=$("experience-list");list.replaceChildren();
  const saved=array("favorites");
  for(const e of filterExperiences($("region").value,$("type").value,$("search").value)){
    const card=el("article",null,"item");
    card.append(el("span",e.region+" · "+interests[e.type]+" · Жишээ","tag"),el("h3",e.title),el("p",e.host),el("p",e.detail));
    const active=saved.includes(e.id);
    card.append(button(active?"✓ Хадгалсан · хасах":"Сонирхож буй аялалдаа хадгалах",()=>{
      const next=active?saved.filter(id=>id!==e.id):[...saved,e.id];
      if(write("favorites",next))renderExperiences();else $("saved").textContent="Төхөөрөмжид хадгалах боломжгүй байна.";
    }));list.append(card);
  }
  if(!list.children.length)list.append(el("p","Тохирох жишээ аялал олдсонгүй."));
  const titles=experiences.filter(e=>saved.includes(e.id)).map(e=>e.title);
  $("saved").textContent=titles.length?"Хадгалсан аялал: "+titles.join(" · "):"";
}
["region","type","search"].forEach(id=>$(id).addEventListener(id==="search"?"input":"change",renderExperiences));
function renderKnowledge(){const q=$("knowledge-search").value.trim().toLocaleLowerCase("mn"),list=$("knowledge-list");list.replaceChildren();
  for(const k of knowledge.filter(k=>(k.title+" "+k.text).toLocaleLowerCase("mn").includes(q))){
    const card=el("article",null,"item");card.append(el("span",interests[k.type],"tag"),el("h3",k.title),el("p",k.text));list.append(card);
  }if(!list.children.length)list.append(el("p","Тохирох мэдлэг олдсонгүй."));
}
$("knowledge-search").addEventListener("input",renderKnowledge);
function drafts(name,container){const root=$(container);root.replaceChildren();const items=array(name);
  for(const [i,item] of items.entries()){const row=el("div",null,"draft"),content=el("div");content.append(el("strong",item.title),el("p",item.detail||item.text,"note"));row.append(content,button("Устгах",()=>{if(write(name,items.filter((_,j)=>i!==j)))drafts(name,container);else alert("Устгаж чадсангүй.");}));root.append(row);}
}
function draftForm(id,name,container,fields){$(id).addEventListener("submit",e=>{e.preventDefault();const data=new FormData(e.currentTarget);const item=Object.fromEntries(fields.map(f=>[f,String(data.get(f)||"").trim()]));
  const status=$(id+"-status");if(fields.some(f=>!item[f])){status.textContent="Хоосон утга оруулахгүй.";return;}
  const items=array(name);if(items.length>=50){status.textContent="50 ноорог хадгалах хязгаарт хүрсэн. Хуучин ноорог устгана уу.";return;}
  if(write(name,[...items,item])){e.currentTarget.reset();drafts(name,container);status.textContent="Ноорог хадгаллаа. Нийтэд илгээгээгүй.";}else status.textContent="Хадгалж чадсангүй.";
});drafts(name,container);}
draftForm("host","hosts","host-drafts",["region","title","type","detail"]);draftForm("story","stories","story-drafts",["title","text"]);
let plan=null;
function renderPlan(root,p){root.replaceChildren();root.append(el("h3",p.input.region+" · "+p.input.days+" хоног"),el("p",p.source==="gemini"?"Gemini зөвлөмж (жишээ хөтөлбөр)":"Дүрэмд суурилсан зөвлөмж (AI холбогдоогүй)","status"));const days=el("div",null,"plan-days");
  makePlan(p.input,p.ids).forEach((item,i)=>{const row=el("div",null,"day"),info=el("div");row.append(el("strong",(i+1)+" дэх өдөр"));
    info.append(el("h3",item?.title||"Чөлөөт өдөр / өрхтэй тохиролцох"),el("p",item?.detail||"Тохирох жишээ үйл ажиллагаа хангалтгүй. Нэмэлт хөтөлбөрийг өрхтэй урьдчилан тохирно уу."));
    row.append(info);days.append(row);});root.append(days);
}
$("plan").addEventListener("submit",async e=>{
  e.preventDefault();const data=new FormData(e.currentTarget),input={region:data.get("region"),days:Number(data.get("days")),interest:data.get("interest"),conditions:data.get("conditions")};
  const generate=$("generate");generate.disabled=true;$("save-plan").hidden=true;$("plan-status").textContent="Төлөвлөгөө боловсруулж байна…";
  let ids=[],source="rules";
  try{if(navigator.onLine){const res=await fetch("/api/nomad-plan",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),signal:AbortSignal.timeout(30000),cache:"no-store"});if(!res.ok)throw new Error();const value=await res.json();const allowed=new Set(candidatesFor(input).map(x=>x.id));
    if(value.source==="gemini"&&Array.isArray(value.ids)&&value.ids.length&&value.ids.every(x=>allowed.has(x))&&new Set(value.ids).size===value.ids.length){ids=value.ids;source="gemini";}
  }}catch{}
  plan={input,ids,source};renderPlan($("plan-result"),plan);
  $("plan-status").textContent=source==="gemini"?"AI зөвлөмж бэлэн.":"AI холболт байхгүй эсвэл ашиглах боломжгүй тул офлайн дүрмээр гаргав.";
  $("save-plan").hidden=false;generate.disabled=false;
});
function renderStored(){const p=read("plan",null),root=$("stored-plan");root.replaceChildren();if(!p)return;try{const section=el("section",null,"item");section.append(el("strong","Өмнө хадгалсан төлөвлөгөө"));const content=el("div");renderPlan(content,p);section.append(content,button("Хадгалсан төлөвлөгөө устгах",()=>{if(write("plan",null))renderStored();else $("plan-status").textContent="Устгаж чадсангүй.";}));root.append(section);}catch{}}
$("save-plan").addEventListener("click",()=>{if(plan&&write("plan",plan)){renderStored();$("plan-status").textContent="Төлөвлөгөөг энэ төхөөрөмжид хадгаллаа.";}else $("plan-status").textContent="Хадгалж чадсангүй.";});
function network(){$("network").textContent=navigator.onLine?"Онлайн":"Офлайн · хадгалсан мэдээлэл";}
window.addEventListener("online",network);window.addEventListener("offline",network);
if("serviceWorker" in navigator&&window.isSecureContext)navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"}).catch(()=>{});
network();renderExperiences();renderKnowledge();renderStored();
