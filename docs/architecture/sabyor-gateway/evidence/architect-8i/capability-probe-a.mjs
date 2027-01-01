/* فحص قدرات (قراءة فقط): يركّب مستنداً تجريبياً في الذاكرة بمفتاح تصميم واحد في كل مرة، ويقارن ناتج المُصرِّف الخفيف (compile.mjs)
   وناتج مُصرِّف Builder (pb.mjs) بناتج المستند الأساسي ويطبع مقاطع CSS الجديدة فقط. لا يكتب ملفات ولا يغيّر كوداً ولا يلمس الشبكة.
   تشغيل: node docs/architecture/sabyor-gateway/evidence/architect-8i/<this>.mjs > out.json   (دليل توثيقي لا يُشغَّل في CI) */
const R=new URL("../../../../../platform/core/src/siteengine/",import.meta.url).href;
const A=await import(R+"architect/index.mjs"), {blueprintToDocument}=await import(R+"blueprint.mjs"), {renderPbPage}=await import(R+"pb.mjs"), {compileSite}=await import(R+"compile.mjs");
const sec=(kind,extra={})=>({kind,heading:"H "+kind,text:"T "+kind,items:[],cta:null,image:null,...extra});
const bp={site:{name:"N",tagline:"",lang:"ar",contact:{}},theme:{primary:"#157a55",accent:"#c8963e",dark:"#173f35"},pages:[{title:"P",slug:"index",desc:"d",sections:[sec("hero")]}]};
const design=A.resolveDesign({direction:"modern"}); const base=blueprintToDocument(A.composeBlueprintV3(bp,{design}),{rng:()=>0.5,design});
const IMG="/assets/img/pages/m0123456789abcdef.png";
/* (جدول الفحص) مستوى، مفتاح، قيمة، ما يُتوقَّع ظهوره في CSS */
const P=[
["section","bg","#112233",/background:#112233/],["section","bgImg",IMG,/url\(/],["section","gr",{t:"linear",a:180,s:[{c:"#000000",p:0,o:0.6},{c:"#000000",p:100,o:0.2}]},/linear-gradient/],
["section","op",0.5,/opacity:0?\.5/],["section","mh",520,/min-height:520px/],["section","mar",[10,0,10,0],/margin:/],["section","bw",2,/outline:2px|border(-width)?:2px/],["section","radc",[0,0,30,30],/border-radius:0px 0px 30px 30px/],
["section","z",3,/z-index:3/],["section","shadow","md",/box-shadow/],["section","pad",[40,20,40,20],/padding:40px 20px 40px 20px/],["section","gap",40,/gap:40px/],["section","va","center",/align-items:center/],["section","cw",900,/max-width:900px/],["section","rev",true,/row-reverse/],
["widget","fs",31,/font-size:31px/],["widget","fw",300,/font-weight:300/],["widget","ls",3,/letter-spacing:3px/],["widget","tt","uppercase",/text-transform:uppercase/],["widget","ff","Georgia, serif",/font-family:Georgia/],["widget","fst","italic",/font-style:italic/],["widget","tsh","soft",/text-shadow/],["widget","mar",[0,0,20,0],/margin:/],["widget","bw",1,/outline:1px|border(-width)?:1px/],["widget","op",0.7,/opacity:0?\.7/],
["column","w",40,/flex:0 1 calc\(40%/],["column","bg","#abcdef",/background:#abcdef/],["column","pad",[20,20,20,20],/padding:20px 20px 20px 20px/],["column","mar",[0,0,0,30],/margin:/],
];

const allText=(doc)=>{const r=compileSite(doc); return [...r.files.values()].map(b=>new TextDecoder().decode(b)).join("\n");};
const pbText=(doc)=>{const p=structuredClone(doc.pages[0]); p.pb=true; return renderPbPage(p,{base:"/",path:"",site:{name:"N",domain:"",wa:""},tally:{}});};
const norm=(t)=>t.replace(/\s+/g," ");
const baseL=norm(allText(base)), baseB=norm(pbText(base));
const newBits=(a,b)=>{ // مقاطع CSS/HTML الجديدة: قطع مفصولة بـ { } ; موجودة في b وغائبة عن a
  const sa=new Set(a.split(/[{};]/)); return b.split(/[{};]/).filter(x=>x.trim()&&!sa.has(x)).slice(0,4).map(x=>x.trim().slice(0,70));};
const out=[];
for(const [lvl,k,v,re] of P){
  const doc=structuredClone(base); const s0=doc.pages[0].sections[0];
  if(lvl==="section") s0.set={...(s0.set||{}),[k]:v};
  else if(lvl==="column") s0.cols[0].set={...(s0.cols[0].set||{}),[k]:v};
  else { const w=s0.cols.flatMap(c=>c.widgets||[]).find(w=>w.type==="heading")||s0.cols[0].widgets[0]; w.set={...(w.set||{}),[k]:v}; }
  let L=[],B=[],note="";
  try{ L=newBits(baseL,norm(allText(doc))); }catch(e){note+="light:"+String(e.message).slice(0,50);}
  try{ B=newBits(baseB,norm(pbText(doc))); }catch(e){note+=" pb:"+String(e.message).slice(0,50);}
  out.push({lvl,k,light:L,builder:B,note});
}
console.log(JSON.stringify(out));
