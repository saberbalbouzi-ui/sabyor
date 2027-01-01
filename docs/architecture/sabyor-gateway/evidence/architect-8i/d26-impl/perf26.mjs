const R="/tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core/src/siteengine/";
const A=await import(R+"architect/index.mjs"), {blueprintToDocument}=await import(R+"blueprint.mjs");
const NEW=await import(R+"compile.mjs"), OLD=await import(R+"compile-before-d26.tmp.mjs");
const BP={site:{name:"N",tagline:"",lang:"ar",contact:{phone:"+213555000000"}},theme:{primary:"#157a55",accent:"#c8963e",dark:"#173f35"},pages:[{title:"P",slug:"index",desc:"d",sections:Array.from({length:8},(_,i)=>({kind:i?"features":"hero",heading:"H"+i,text:"T",items:[{title:"a",text:"b"},{title:"c",text:"d"},{title:"e",text:"f"}],cta:null,image:null}))}]};
const DES=A.resolveDesign({direction:"modern"});
const mk=(rich)=>{const d=blueprintToDocument(A.composeBlueprintV3(structuredClone(BP),{design:DES}),{rng:()=>0.5,design:DES});
 if(rich) for(const sc of d.pages[0].sections){ delete sc.set?.grad1; delete sc.set?.grad2; sc.set={...(sc.set||{}),bgImg:"assets/img/pages/m0123456789abcdef.png",ovl:"#000000",ovlOp:0.5,bw:1,bc:"#c8963e"}; for(const c of sc.cols) for(const w of c.widgets){ if(w.type==="heading"||w.type==="text") w.set={...w.set,ls:{d:2},tt:"uppercase",fst:"italic",ff:"system-ui,sans-serif",bw:1}; if(w.type==="image") w.set={...w.set,fit:"contain"}; } }
 return d;};
const dec=new TextDecoder(), N=200;
function run(C,doc){ const t=[]; let r; for(let i=0;i<N;i++){const s=performance.now(); r=C.compileSite(structuredClone(doc)); t.push(performance.now()-s);} t.sort((a,b)=>a-b); return {p50:+t[N>>1].toFixed(2),p95:+t[Math.floor(N*.95)].toFixed(2),css:r.files.get("assets/site.css").length,html:r.files.get("index.html").length,js:r.report.budget.measured.jsBytes,exceeded:r.report.budget.exceeded}; }
const plain=mk(false), rich=mk(true);
console.log(JSON.stringify({plain_before:run(OLD,plain),plain_after:run(NEW,plain),rich_before_same_doc:run(OLD,rich),rich_after:run(NEW,rich)},null,1));
