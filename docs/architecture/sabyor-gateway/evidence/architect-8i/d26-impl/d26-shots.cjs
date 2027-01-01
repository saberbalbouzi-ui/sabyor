const { chromium } = require("playwright"); const fs=require("fs");
const S="/tmp/claude-0/s/432743840413/scratchpad";
(async()=>{ const b=await chromium.launch(); const out={};
 for(const lang of ["ar","en"]) for(const [dev,vp] of [["desktop",{width:1366,height:900}],["phone",{width:390,height:800}]]){
  const ctx=await b.newContext({viewport:vp,deviceScaleFactor:1}); const p=await ctx.newPage(); const errs=[]; p.on("pageerror",e=>errs.push(String(e))); p.on("console",m=>{if(m.type()==="error")errs.push(m.text())});
  await p.goto(`http://127.0.0.1:${lang==="ar"?8941:8942}/`,{waitUntil:"load"}); await p.waitForTimeout(300);
  const r=await p.evaluate(()=>{ const q=(s)=>document.querySelector(s); const cs=(e,pseudo)=>e?getComputedStyle(e,pseudo):null;
   const sec=q("section"), h=q("section h1,section h2"), img=q("section img"), ov=cs(sec,"::before");
   return { dir:document.documentElement.dir, scrollW:document.documentElement.scrollWidth, clientW:document.documentElement.clientWidth,
    sec:{ bgImage:cs(sec).backgroundImage.slice(0,90), bgSize:cs(sec).backgroundSize, bgPos:cs(sec).backgroundPosition, outline:cs(sec).outlineStyle+" "+cs(sec).outlineWidth+" "+cs(sec).outlineColor, minH:cs(sec).minHeight },
    overlay:{ content:ov.content, pos:ov.position, bg:ov.backgroundColor, op:ov.opacity },
    heading:{ ls:cs(h).letterSpacing, tt:cs(h).textTransform, fs:cs(h).fontStyle, ff:cs(h).fontFamily, txt:h.textContent.slice(0,30) },
    img:img?{ fit:cs(img).objectFit, w:Math.round(img.getBoundingClientRect().width), h:Math.round(img.getBoundingClientRect().height), natural:img.naturalWidth+"x"+img.naturalHeight, loaded:img.complete&&img.naturalWidth>0 }:null };});
  await p.screenshot({path:`${S}/d26-shots/${lang}-${dev}.png`}); r.errors=errs; out[`${lang}-${dev}`]=r; await ctx.close(); }
 await b.close(); fs.writeFileSync(`${S}/d26-shots/computed.json`,JSON.stringify(out,null,1)); console.log(JSON.stringify(out,null,1)); })();
