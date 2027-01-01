import { writeFileSync, mkdirSync } from "node:fs"; import { dirname } from "node:path";
const R="/tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core/src/siteengine/";
const A=await import(R+"architect/index.mjs"), {blueprintToDocument}=await import(R+"blueprint.mjs"), {compileSite}=await import(R+"compile.mjs");
import { deflateSync } from "node:zlib";
// صورة PNG حمراء 200x120 صالحة
function png(w,h,rgb){const crc=(b)=>{let c,t=[];for(let n=0;n<256;n++){c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}let x=0xffffffff;for(const v of b)x=t[(x^v)&255]^(x>>>8);return(x^0xffffffff)>>>0};
 const ch=(ty,d)=>{const b=Buffer.concat([Buffer.from(ty),d]);const l=Buffer.alloc(4);l.writeUInt32BE(d.length);const c=Buffer.alloc(4);c.writeUInt32BE(crc(b));return Buffer.concat([l,b,c])};
 const ih=Buffer.alloc(13);ih.writeUInt32BE(w,0);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;const row=Buffer.concat([Buffer.from([0]),Buffer.from(Array.from({length:w},()=>rgb).flat())]);
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),ch("IHDR",ih),ch("IDAT",deflateSync(Buffer.concat(Array.from({length:h},()=>row)))),ch("IEND",Buffer.alloc(0))])}
const IMG="assets/img/pages/m0123456789abcdef.png";
for(const lang of ["ar","en"]){
 const BP={site:{name:lang==="ar"?"مطعم الزيتون":"Olive Kitchen",tagline:"",lang,contact:{phone:"+213555000000"}},theme:{primary:"#157a55",accent:"#c8963e",dark:"#173f35"},pages:[{title:"Home",slug:"index",desc:"d",sections:[{kind:"hero",heading:lang==="ar"?"أهلاً بكم في مطعمنا":"Welcome to our restaurant",text:lang==="ar"?"نص تجريبي قصير":"Short sample text",items:[],cta:null,image:null},{kind:"features",heading:lang==="ar"?"مميزاتنا":"Features",text:"",items:[{title:"A",text:"b"},{title:"C",text:"d"}],cta:null,image:null}]}]};
 const DES=A.resolveDesign({direction:"modern"});
 const doc=blueprintToDocument(A.composeBlueprintV3(BP,{design:DES}),{rng:()=>0.5,design:DES});
 const sc=doc.pages[0].sections[0]; delete sc.set.grad1; delete sc.set.grad2; sc.set={...sc.set,bgImg:IMG,bgSize:"cover",bgPos:"center",ovl:"#000000",ovlOp:0.55,bw:2,bs:"dashed",bc:"#c8963e",mh:{d:420,m:320}};
 const h=sc.cols[0].widgets.find(w=>w.type==="heading"); h.set={...h.set,ls:{d:lang==="ar"?0:3,m:1},tt:lang==="ar"?"none":"uppercase",fst:"italic",ff:"Georgia,'Times New Roman',serif",color:"#ffffff"};
 sc.cols[0].widgets.push({id:"vis00001",type:"image",set:{src:IMG,alt:"x",fit:"contain",w:200,h:120,mh:{d:200}}});
 const r=compileSite(doc); const out=`/tmp/claude-0/s/432743840413/scratchpad/d26-site-${lang}`;
 for(const [f,b] of r.files){const p=`${out}/${f}`;mkdirSync(dirname(p),{recursive:true});writeFileSync(p,b)}
 mkdirSync(`${out}/assets/img/pages`,{recursive:true}); writeFileSync(`${out}/${IMG}`,png(200,120,[200,40,40]));
 console.log(lang,"files",r.files.size,"drops",JSON.stringify(r.report.dropped.map(d=>d.type)));
}
