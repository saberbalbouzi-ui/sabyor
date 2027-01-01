import fs from "node:fs";
const R=new URL("file:///tmp/claude-0/s/432743840413/scratchpad/imp/work/platform/core/src/siteengine/").href;
const A=await import(R+"architect/index.mjs"), {blueprintToDocument}=await import(R+"blueprint.mjs"), {renderPbPage}=await import(R+"pb.mjs");
const bp={site:{name:"N",tagline:"",lang:"ar",contact:{}},theme:{primary:"#157a55",accent:"#c8963e",dark:"#173f35"},pages:[{title:"P",slug:"index",desc:"d",sections:[{kind:"hero",heading:"H",text:"T",items:[],cta:null,image:null}]}]};
const d=A.resolveDesign({direction:"modern"}); const base=blueprintToDocument(A.composeBlueprintV3(bp,{design:d}),{rng:()=>.5,design:d});
const IMG="/assets/img/pages/m0123456789abcdef.png";
const cases={ a_img_only:{bgImg:IMG}, b_img_ovl:{bgImg:IMG,ovl:"#000000",ovlOp:0.55}, c_img_grad:{bgImg:IMG,grad1:"#173f35",grad2:"#2f5d4f",gradAng:135}, d_img_gr_rgba:{bgImg:IMG,gr:{t:"linear",a:180,s:[{c:"#000000",p:0,o:0.6},{c:"#000000",p:100,o:0.2}]}} };
for(const [k,set] of Object.entries(cases)){ const doc=structuredClone(base); const s0=doc.pages[0].sections[0]; delete s0.set.grad1; delete s0.set.grad2; delete s0.set.gradAng; s0.set={...s0.set,...set}; s0.cols[0].widgets=[]; const p=structuredClone(doc.pages[0]); p.pb=true;
  fs.writeFileSync("/tmp/claude-0/s/432743840413/scratchpad/lay/"+k+".html", renderPbPage(p,{base:"/",path:"",site:{name:"N",domain:"",wa:""},tally:{}})); }
