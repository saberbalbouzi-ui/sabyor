/* فحص قدرات (قراءة فقط): يركّب مستنداً تجريبياً في الذاكرة بمفتاح تصميم واحد في كل مرة، ويقارن ناتج المُصرِّف الخفيف (compile.mjs)
   وناتج مُصرِّف Builder (pb.mjs) بناتج المستند الأساسي ويطبع مقاطع CSS الجديدة فقط. لا يكتب ملفات ولا يغيّر كوداً ولا يلمس الشبكة.
   تشغيل: node docs/architecture/sabyor-gateway/evidence/architect-8i/<this>.mjs > out.json   (دليل توثيقي لا يُشغَّل في CI) */
const R=new URL("../../../../../platform/core/src/siteengine/",import.meta.url).href;
const A=await import(R+"architect/index.mjs"), {blueprintToDocument}=await import(R+"blueprint.mjs"), {renderPbPage}=await import(R+"pb.mjs"), {compileSite}=await import(R+"compile.mjs");
const sec=(kind,extra={})=>({kind,heading:"H "+kind,text:"T "+kind,items:[],cta:null,image:null,...extra});
const bp={site:{name:"N",tagline:"",lang:"ar",contact:{}},theme:{primary:"#157a55",accent:"#c8963e",dark:"#173f35"},pages:[{title:"P",slug:"index",desc:"d",sections:[sec("hero")]}]};
const design=A.resolveDesign({direction:"modern"}); const base=blueprintToDocument(A.composeBlueprintV3(bp,{design}),{rng:()=>0.5,design});
const IMG="/assets/img/pages/m0123456789abcdef.png";

const mk=(type,set)=>({id:"pr"+type.slice(0,6)+"1",type,set});
const P=[
 ["image","ratio","16/9"],["image","fit","cover"],["image","rad",24],["image","w",420],["image","mh",360],["image","mar",[0,0,0,-40]],["image","shadow","lg"],
 ["gallery","cells",[{c:1,r:1,cs:2,rs:2}]],["gallery","gcols",4],["gallery","grows",3],["gallery","gfit","cover"],["gallery","rad",0],
 ["button","rad",0],["button","fs",15],["button","ls",2],["button","tt","uppercase"],["button","bw",1],
 ["divider","bw",1],["heading","tt","uppercase"],
];
const src={image:{src:IMG,alt:"a"},gallery:{imgs:IMG+"\n"+IMG+"\n"+IMG+"\n"+IMG},button:{text:"Go",link:"tel:+10000000"},divider:{},heading:{text:"T",tag:"h2"}};
const out=[];
const secOv=[["grad1","rgba(0,0,0,.5)"]];
const allText=(doc)=>{const r=compileSite(doc); return [...r.files.values()].map(b=>new TextDecoder().decode(b)).join("\n");};
const pbText=(doc)=>{const p=structuredClone(doc.pages[0]); p.pb=true; return renderPbPage(p,{base:"/",path:"",site:{name:"N",domain:"",wa:""},tally:{}});};
const norm=(t)=>t.replace(/\s+/g," ");
const baseL=norm(allText(base)), baseB=norm(pbText(base));
const newBits=(a,b)=>{ // مقاطع CSS/HTML الجديدة: قطع مفصولة بـ { } ; موجودة في b وغائبة عن a
  const sa=new Set(a.split(/[{};]/)); return b.split(/[{};]/).filter(x=>x.trim()&&!sa.has(x)).slice(0,4).map(x=>x.trim().slice(0,70));};

for(const [type,key,val] of P){
  const doc=structuredClone(base); const sc=doc.pages[0].sections[0]; const w=mk(type,{...src[type]}); sc.cols[0].widgets=[w];
  const b0=norm(allText(doc)), bp0=norm(pbText(doc));
  w.set={...w.set,[key]:val};
  let L=[],B=[],note="";
  try{ L=newBits(b0,norm(allText(doc))); }catch(e){note+="light:"+String(e.message).slice(0,50);}
  try{ B=newBits(bp0,norm(pbText(doc))); }catch(e){note+=" pb:"+String(e.message).slice(0,50);}
  out.push({lvl:type,k:key,light:L,builder:B,note});
}
/* تراكب بتدرّج شفاف في المُصرِّف الخفيف: grad1/grad2 بألوان rgba؟ */
{ const doc=structuredClone(base); doc.pages[0].sections[0].set={...(doc.pages[0].sections[0].set||{}),grad1:"rgba(0,0,0,.6)",grad2:"rgba(0,0,0,.2)",gradAng:180}; const L=newBits(norm(allText(base)),norm(allText(doc))); out.push({lvl:"section",k:"grad1/2 rgba",light:L,builder:[],note:""}); }
console.log(JSON.stringify(out));
