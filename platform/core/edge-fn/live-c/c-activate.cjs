const SB=process.env.SB_URL, ANON=process.env.SB_ANON, PW=process.env.TEST_PW, FN=SB+"/functions/v1/web", PROJ="wt-ctest", HOST="test.sabyortest.store";
async function api(tok,m,p,b){const r=await fetch(FN+p,{method:m,headers:{Authorization:"Bearer "+tok,...(b?{"content-type":"application/json"}:{})},body:b?JSON.stringify(b):undefined});const t=await r.text();let j=null;try{j=JSON.parse(t)}catch(_){}return{s:r.status,j}}
(async()=>{
 const tok=(await (await fetch(SB+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:ANON,"content-type":"application/json"},body:JSON.stringify({email:"webtest-c@sabyor-test.invalid",password:PW})})).json()).access_token;
 const t0=Date.now(); const v=await api(tok,"POST",`/v1/projects/${PROJ}/domains/${HOST}/verify`,{}); console.log("verify",v.s,v.j?.status,v.j?.reason||"",v.j?.next||"");
 let last=""; for(let i=0;i<24;i++){ const g=await api(tok,"GET",`/v1/projects/${PROJ}/domains/${HOST}`); const st=g.j?.status+"|"+(g.j?.reason||""); if(st!==last){console.log(`+${Math.round((Date.now()-t0)/1000)}s`,g.s,st,g.j?.next||"");last=st;} if(g.j?.status==="active"||g.j?.status==="failed")break; await new Promise(r=>setTimeout(r,10000)); }
})().catch(e=>{console.error("CRASH",e);process.exit(2)});
