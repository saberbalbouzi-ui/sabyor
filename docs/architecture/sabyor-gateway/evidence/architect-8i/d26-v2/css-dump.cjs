(async()=>{
const ROOT="/tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core/src/siteengine/";
const A=await import(ROOT+"architect/index.mjs"),{blueprintToDocument}=await import(ROOT+"blueprint.mjs"),{compileSite}=await import(ROOT+"compile.mjs");
const BP={site:{name:"N",tagline:"",lang:"en",contact:{}},theme:{primary:"#157a55",accent:"#c8963e",dark:"#173f35"},pages:[{title:"P",slug:"index",desc:"d",sections:[{kind:"hero",heading:"H",text:"T",items:[],cta:null,image:null}]}]};
const DES=A.resolveDesign({direction:"modern"});
for(const pb of [true,false]){
 const doc=blueprintToDocument(A.composeBlueprintV3(structuredClone(BP),{design:DES}),{rng:()=>0.5,design:DES});
 const sc=doc.pages[0].sections[0]; sc.set={layout:"boxed",cw:{d:800},pad:{d:[0,0,0,0]}};
 sc.cols=[{id:"c1",set:{},widgets:[{id:"w0000001",type:"image",set:{src:"assets/img/pages/m0000000000000002.png",alt:"t",fit:"contain",mh:{d:300}}}]}]; doc.pages[0].sections=[sc]; if(pb) doc.pages[0].pb=true;
 const r=compileSite(doc); const html=new TextDecoder().decode(r.files.get("index.html")), css=new TextDecoder().decode(r.files.get("assets/site.css"));
 console.log("=== pb:",pb); const all=pb?html:css; const m=[...all.matchAll(/[^{}]*w0000001[^{}]*\{[^}]*\}/g)].map(x=>x[0].trim()); console.log(m.slice(0,8).join("\n").slice(0,1400));
 if(pb){ const h=html.match(/<img[^>]*pb-im[^>]*>/); console.log("IMG:",h&&h[0].slice(0,200)); }
}})();
