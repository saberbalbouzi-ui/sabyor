const SB=process.env.SB_URL, ANON=process.env.SB_ANON, PW=process.env.TEST_PW, FN=SB+"/functions/v1/web", PROJ="wt-ctest", HOST=process.env.HOST;
async function api(tok,m,p,b){const r=await fetch(FN+p,{method:m,headers:{Authorization:"Bearer "+tok,...(b?{"content-type":"application/json"}:{})},body:b?JSON.stringify(b):undefined});const t=await r.text();let j=null;try{j=JSON.parse(t)}catch(_){}return{s:r.status,j}}
(async()=>{
 const tok=(await (await fetch(SB+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:ANON,"content-type":"application/json"},body:JSON.stringify({email:"webtest-c@sabyor-test.invalid",password:PW})})).json()).access_token;
 const pr=await api(tok,"POST","/v1/projects",{name:"Namecheap test",id:PROJ}); console.log("project",pr.s,pr.j?.error?.code||"");
 const st=await api(tok,"POST",`/v1/projects/${PROJ}/site`,{source:"template",template:"landing",language:"ar",name:"NC-MARK-ONE"}); console.log("site",st.s);
 const pub=await api(tok,"POST",`/v1/projects/${PROJ}/site/publish`,{acknowledgeDropped:true}); console.log("publish",pub.s,pub.j?.job?.status,pub.j?.job?.result?.url);
 const d=await api(tok,"POST",`/v1/projects/${PROJ}/domains`,{host:HOST}); console.log("add domain",d.s); console.log(JSON.stringify(d.j,null,1).slice(0,1500));
})().catch(e=>{console.error("CRASH",e);process.exit(2)});
