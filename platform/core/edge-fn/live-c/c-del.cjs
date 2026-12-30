const SB=process.env.SB_URL, ANON=process.env.SB_ANON, PW=process.env.TEST_PW, FN=SB+"/functions/v1/web", PROJ="wt-ctest", HOST="test.sabyortest.store";
async function api(tok,m,p,b){const r=await fetch(FN+p,{method:m,headers:{Authorization:"Bearer "+tok,...(b?{"content-type":"application/json"}:{})},body:b?JSON.stringify(b):undefined});const t=await r.text();let j=null;try{j=JSON.parse(t)}catch(_){}return{s:r.status,j}}
(async()=>{
 const tok=(await (await fetch(SB+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:ANON,"content-type":"application/json"},body:JSON.stringify({email:"webtest-c@sabyor-test.invalid",password:PW})})).json()).access_token;
 const d=await api(tok,"DELETE",`/v1/projects/${PROJ}/domains/${HOST}`); console.log("delete domain",d.s,JSON.stringify(d.j).slice(0,300));
 const l=await api(tok,"GET",`/v1/projects/${PROJ}/domains`); console.log("list",l.s,JSON.stringify(l.j).slice(0,300));
})();
