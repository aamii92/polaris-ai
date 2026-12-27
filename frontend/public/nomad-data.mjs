export const regions = ["Архангай", "Өвөрхангай", "Хөвсгөл"];
export const interests = { all: "Бүгд", food: "Цагаан идээ", craft: "Гар урлал", life: "Нүүдлийн ахуй" };
export const experiences = [
  {id:"ark-dairy", region:"Архангай", title:"Цагаан идээний өдөр", host:"Сүүний аж ахуйн жишээ өрх", type:"food", indoor:true, detail:"Сүү боловсруулах, ааруул хийх талаар өрхийн эзнээс суралцах."},
  {id:"ark-ger", region:"Архангай", title:"Монгол гэрийн бүтэц", host:"Нүүдлийн ахуйн жишээ өрх", type:"life", indoor:true, detail:"Гэрийн эд анги, угсрах арга, гэрийн ёс заншилтай танилцах."},
  {id:"ark-pasture", region:"Архангай", title:"Бэлчээрийн ажиглалт", host:"Малчин жишээ өрх", type:"life", indoor:false, detail:"Өрхийн зөвшөөрөлтэйгөөр бэлчээр, малын өдөр тутмын ахуйг ажиглах."},
  {id:"uv-felt", region:"Өвөрхангай", title:"Эсгий урлал", host:"Гар урлалын жишээ өрх", type:"craft", indoor:true, detail:"Ноос, эсгийтэй ажиллах энгийн аргыг сурч, эзний бүтээлтэй танилцах."},
  {id:"uv-ger", region:"Өвөрхангай", title:"Гэрт зочлох ёс", host:"Нүүдлийн ахуйн жишээ өрх", type:"life", indoor:true, detail:"Мэндлэх, цай барих, гэр доторх хүндэтгэлийн дэгийг ярилцах."},
  {id:"uv-steppe", region:"Өвөрхангай", title:"Тал нутгийн танин мэдэхүй", host:"Малчин жишээ өрх", type:"life", indoor:false, detail:"Өрхийн хөтөчтэйгөөр мал аж ахуйн улирлын онцлогийг ажиглах."},
  {id:"kh-story", region:"Хөвсгөл", title:"Үе дамжсан түүх", host:"Өв соёлын жишээ өрх", type:"life", indoor:true, detail:"Өв тээгчийн зөвшөөрөлтэй ахуй, нутаг усны тухай түүх сонсох."},
  {id:"kh-craft", region:"Хөвсгөл", title:"Ноосон гар урлал", host:"Гар урлалын жишээ өрх", type:"craft", indoor:true, detail:"Ноосон материал, ахуйн хэрэглээний талаар суралцах."},
  {id:"kh-dairy", region:"Хөвсгөл", title:"Уламжлалт сүүн идээ", host:"Малчин жишээ өрх", type:"food", indoor:true, detail:"Цагаан идээний төрөл, улирлын бэлтгэлтэй танилцах."},
];
export const knowledge = [
  {title:"Монгол гэрийн ёс", type:"life", text:"Айлд орохдоо эзний урилгыг хүлээж, мэндчилж, суух газраа асуугаарай. Гэрийн ёс өрх, нутаг бүрд ялгаатай байж болно."},
  {title:"Цагаан идээний уламжлал", type:"food", text:"Сүүг боловсруулж ааруул, өрөм, тараг зэрэг бүтээгдэхүүн хийдэг. Арга барил нь айл болон улирлаас хамааран өөр өөр."},
  {title:"Ноос ба эсгий урлал", type:"craft", text:"Малын ноосыг ангилан бэлтгэж, эсгий болон ахуйн хэрэглээний эдлэл хийдэг. Урлаачийн зөвшөөрөлгүй бичлэг хийхгүй."},
  {title:"Улирлын нүүдэл", type:"life", text:"Малчид улирал, ус, өвс ургамал, нутгийн нөхцөлөө харгалзаж бууриа сонгодог. Аялал нь өрхийн нүүдэл, малын тайван байдалд саад болох ёсгүй."},
  {title:"Байгаль шинжих уламжлал", type:"life", text:"Үүл, салхи, малын зан төлөвийг ажиглан уламжлалт мэдлэгээ ашигладаг. Энэ нь орчин үеийн баталгаажсан цаг уурын таамаглал биш."},
];
export function filterExperiences(region="all", type="all", query="") {
  const q = query.trim().toLocaleLowerCase("mn");
  return experiences.filter(e => (region==="all" || e.region===region) && (type==="all" || e.type===type) && (!q || [e.title,e.region,e.detail,e.host].join(" ").toLocaleLowerCase("mn").includes(q)));
}
export function candidatesFor({region, interest, conditions}) {
  return filterExperiences(region).filter(e => conditions !== "caution" || e.indoor)
    .sort((a,b) => Number(b.type===interest)-Number(a.type===interest) || (conditions==="unknown" ? Number(b.indoor)-Number(a.indoor) : 0));
}
export function makePlan(input, orderedIds=[]) {
  if (!regions.includes(input.region) || !Object.hasOwn(interests,input.interest) || !["unknown","normal","caution"].includes(input.conditions) || ![1,2,3].includes(input.days)) throw new Error("Сонголт буруу байна.");
  const candidates=candidatesFor(input), allowed=new Map(candidates.map(e=>[e.id,e]));
  const ids=[...new Set([...orderedIds,...candidates.map(e=>e.id)])].filter(id=>allowed.has(id));
  return Array.from({length:input.days},(_,i)=> allowed.get(ids[i]) || null);
}
