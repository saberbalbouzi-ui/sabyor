const { chromium } = require("playwright"); const fs=require("fs");
const ROOT="/tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core/src/siteengine/", IMGS="/tmp/claude-0/s/432743840413/scratchpad/v2/img";
(async()=>{
const A=await import(ROOT+"architect/index.mjs"),{blueprintToDocument}=await import(ROOT+"blueprint.mjs"),{compileSite}=await import(ROOT+"compile.mjs");
const BP={site:{name:"N",tagline:"",lang:"en",contact:{}},theme:{primary:"#157a55",accent:"#c8963e",dark:"#173f35"},pages:[{title:"P",slug:"index",desc:"d",sections:[{kind:"hero",heading:"H",text:"T",items:[],cta:null,image:null}]}]};
const DES=A.resolveDesign({direction:"modern"}); const br=await chromium.launch({args:["--no-sandbox"]});
for(const [img,fit] of [["land","cover"],["land","contain"],["land","fill"],["port","cover"],["port","contain"],["port","fill"]]){
 for(const v of ["light","builder"]){
  const doc=blueprintToDocument(A.composeBlueprintV3(structuredClone(BP),{design:DES}),{rng:()=>0.5,design:DES});
  const sc=doc.pages[0].sections[0]; sc.set={kind:"canvas",layout:"boxed",cw:{d:800},mh:{d:500},pad:{d:[0,0,0,0]}}; sc.cols=[]; 
  sc.free=[{id:"wfree001",type:"image",set:{src:"assets/img/pages/"+({land:"m0000000000000001",port:"m0000000000000002"}[img])+".png",alt:"t",fit,fx:{d:20},fy:{d:20},fwd:{d:40},fh:{d:300},zi:1}}];
  doc.pages[0].sections=[sc]; if(v==="builder") doc.pages[0].pb=true;
  let r; try{ r=compileSite(doc);}catch(e){ console.log(img,fit,v,"COMPILE-ERR",String(e.message).slice(0,100)); continue; }
  const m=new Map([...r.files].map(([f,b])=>["/"+f,Buffer.from(b)])); for(const k of ["m0000000000000001","m0000000000000002"]) m.set("/assets/img/pages/"+k+".png",fs.readFileSync(IMGS+"/"+k+".png"));
  const ctx=await br.newContext({viewport:{width:1000,height:900}}),p=await ctx.newPage();
  await p.route("http://d26.test/**",(rt)=>{let t=new URL(rt.request().url()).pathname; if(t==="/")t="/index.html"; const b=m.get(t); if(!b) return rt.fulfill({status:404,body:""}); rt.fulfill({status:200,contentType:{html:"text/html",css:"text/css",png:"image/png",woff2:"font/woff2"}[t.split(".").pop()]||"application/octet-stream",body:b});});
  await p.goto("http://d26.test/",{waitUntil:"load"}); await p.waitForTimeout(250);
  const mm=await p.evaluate(()=>{const i=document.querySelector("img.pb-im")||document.querySelector("section img"); if(!i) return null; const r=i.getBoundingClientRect(); return {w:Math.round(r.width),h:Math.round(r.height),of:getComputedStyle(i).objectFit,ok:i.complete&&i.naturalWidth>0};});
  console.log(img,fit,v,JSON.stringify(mm),"drops:",JSON.stringify(r.report.dropped.map(d=>d.type)));
  if(mm){ await p.screenshot({path:`free-${img}-${fit}-${v}.png`,clip:{x:0,y:0,width:1000,height:700}}); }
  await ctx.close();
 }}
await br.close();})().catch(e=>{console.error(e);process.exit(1)});
