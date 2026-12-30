const SB=process.env.SB_URL, ANON=process.env.SB_ANON, PW=process.env.TEST_PW, FN=SB+"/functions/v1/web", PROJ="wt-ctest", HOST="test.sabyortest.store", PLAT="wt-c1.sabyor.com";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(tok,m,p,b){const r=await fetch(FN+p,{method:m,headers:{Authorization:"Bearer "+tok,...(b?{"content-type":"application/json"}:{})},body:b?JSON.stringify(b):undefined});const t=await r.text();let j=null;try{j=JSON.parse(t)}catch(_){}return{s:r.status,j}}
const mark=async h=>{try{const t=await (await fetch(`https://${h}/?t=${Math.random()}`)).text();return ((t.match(/©\s*NC-MARK-([A-Z]+)/)||[])[1])||"?"}catch(_){return"ERR"}};
const sample=async()=>{const rs=await Promise.all([HOST,HOST,HOST,PLAT,PLAT,PLAT].map(mark));return {c:rs.slice(0,3),p:rs.slice(3)}};
(async()=>{
 const tok=(await (await fetch(SB+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:ANON,"content-type":"application/json"},body:JSON.stringify({email:"webtest-c@sabyor-test.invalid",password:PW})})).json()).access_token;
 const ver=(await api(tok,"GET",`/v1/projects/${PROJ}/versions`)).j?.versions||[]; console.log("live:",ver.find(v=>v.live)?.version);
 const first={version:"vmya6cwb0-060825f8"};
 const t1=Date.now(); const rb=await api(tok,"POST",`/v1/projects/${PROJ}/rollback`,{version:first?.version||first?.id}); console.log("rollback",rb.s);
 let lastTwo=0, allOne=null;
 for(let i=0;i<34;i++){const s=await sample(); const all=[...s.c,...s.p]; const sec=((Date.now()-t1)/1000).toFixed(1); const two=all.filter(x=>x==="TWO").length; if(two)lastTwo=+sec; if(allOne===null&&all.every(x=>x==="ONE"))allOne=+sec; console.log(`rollback+${sec}s custom=${s.c} platform=${s.p}`); if(allOne!==null&&+sec-lastTwo>8)break; await sleep(1500);}

 console.log("تراجع: آخر استجابة بالإصدار الملغى عند",lastTwo,"ث بعد استدعاء التراجع");
  await sleep(25000); const pub2=await api(tok,"POST",`/v1/projects/${PROJ}/site/publish`,{acknowledgeDropped:true}); console.log("publish",pub2.s); const t2=Date.now(); let lastOne=0,allTwo=null; for(let i=0;i<34;i++){const s2=await sample(); const all=[...s2.c,...s2.p]; const sec=((Date.now()-t2)/1000).toFixed(1); if(all.some(x=>x==="ONE"))lastOne=+sec; if(allTwo===null&&all.every(x=>x==="TWO"))allTwo=+sec; console.log(`publish+${sec}s custom=${s2.c} platform=${s2.p}`); if(allTwo!==null&&+sec-lastOne>8)break; await sleep(1500);} console.log("نشر: آخر استجابة بالإصدار القديم عند",lastOne,"ث بعد استدعاء النشر");
})().catch(e=>{console.error("CRASH",e);process.exit(2)});
