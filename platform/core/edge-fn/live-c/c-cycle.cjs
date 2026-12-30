const SB=process.env.SB_URL, ANON=process.env.SB_ANON, PW=process.env.TEST_PW, FN=SB+"/functions/v1/web", PROJ="wt-ctest", HOST="test.sabyortest.store";
let pass=0,fail=0; const ok=(c,n,x)=>{c?pass++:fail++;console.log((c?"  ✓ ":"  ✗ ")+n+(!c&&x!==undefined?" "+JSON.stringify(x).slice(0,250):""))};
async function api(tok,m,p,b){const r=await fetch(FN+p,{method:m,headers:{Authorization:"Bearer "+tok,...(b?{"content-type":"application/json"}:{})},body:b?JSON.stringify(b):undefined});const t=await r.text();let j=null;try{j=JSON.parse(t)}catch(_){}return{s:r.status,j}}
const body=async()=> (await fetch(`https://${HOST}/?t=${Date.now()}`)).text();
async function waitFor(re,ms=90000){const t0=Date.now();let run=0;while(Date.now()-t0<ms){let g=false;try{g=re.test(await body())}catch(_){}run=g?run+1:0;if(run>=3)return Date.now()-t0;await new Promise(r=>setTimeout(r,1500))}return null}
(async()=>{
 const tok=(await (await fetch(SB+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:ANON,"content-type":"application/json"},body:JSON.stringify({email:"webtest-c@sabyor-test.invalid",password:PW})})).json()).access_token;
 ok(/NC-MARK-ONE/.test(await body()),"الإصدار الأول على النطاق الخارجي");
 const cur=await api(tok,"GET",`/v1/projects/${PROJ}/site`); const e=await api(tok,"PATCH",`/v1/projects/${PROJ}/site`,{baseRev:cur.j.rev,ops:[{op:"set_site",name:"NC-MARK-TWO"}]}); ok(e.s===200,"تعديل الموقع",e.j);
 const p2=await api(tok,"POST",`/v1/projects/${PROJ}/site/publish`,{acknowledgeDropped:true}); ok(p2.s===202&&p2.j?.job?.status==="succeeded","نشر الإصدار الثاني",p2.j);
 const w2=await waitFor(/NC-MARK-TWO/); ok(w2!==null,"الإصدار الثاني ظاهر على النطاق الخارجي"); console.log("    زمن الاستقرار ms:",w2);
 const vs=(await api(tok,"GET",`/v1/projects/${PROJ}/versions`)).j?.versions||[]; const first=vs.find(v=>!v.live);
 const rb=await api(tok,"POST",`/v1/projects/${PROJ}/rollback`,{version:first?.version||first?.id}); ok(rb.s===200||rb.s===202,"تراجع",rb.j);
 const w3=await waitFor(/NC-MARK-ONE/); ok(w3!==null,"التراجع ظاهر على النطاق الخارجي"); console.log("    زمن الاستقرار ms:",w3);
 const a=await body(), b=await (await fetch(`https://wt-c1.sabyor.com/?t=${Date.now()}`)).text(); ok(a===b,"المحتوى نفسه حرفياً على نطاق العميل ونطاق المنصة");
 const hd=await fetch(`https://${HOST}/`,{method:"HEAD"}); ok(hd.headers.get("x-content-type-options")==="nosniff"&&!!hd.headers.get("strict-transport-security"),"ترويسات الأمان");
 ok((await fetch(`https://${HOST}/no-such-page`)).status===404,"مسار غير موجود ⇒ 404");
 ok((await fetch(`http://${HOST}/`,{redirect:"manual"})).status>=200,"HTTP متاح (إعادة التوجيه حسب إعداد Cloudflare)");
 console.log(`النتيجة: ${pass} نجح / ${fail} فشل`);
})().catch(e=>{console.error("CRASH",e);process.exit(2)});
