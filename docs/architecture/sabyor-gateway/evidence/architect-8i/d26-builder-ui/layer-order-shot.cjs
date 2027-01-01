const { chromium } = require("playwright");
(async()=>{ const b=await chromium.launch({args:["--no-sandbox"]}); const p=await b.newPage({viewport:{width:800,height:500}});
 for(const k of ["a_img_only","b_img_ovl","c_img_grad","d_img_gr_rgba"]){ await p.goto("http://127.0.0.1:8911/"+k+".html"); await p.waitForTimeout(500);
  const px=await p.evaluate(()=>{const s=document.querySelector("section.pb-sec"); const r=s.getBoundingClientRect(); return {y:Math.round(r.top),h:Math.round(r.height)};});
  await p.screenshot({path:"/tmp/claude-0/s/432743840413/scratchpad/lay/"+k+".png"}); console.log(k,JSON.stringify(px)); }
 await b.close(); })();
