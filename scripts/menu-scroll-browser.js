"use strict";

/* C422: echte toetsen en gesimuleerde touch op het finale artifact.
   Geen injectie van product-CSS of verkleining van de inhoud. */
const assert=require("assert");
const P=".wiw-menu-paneel", G=P+" .wiw-menu-groep > summary", A=P+" .wiw-menu-groep[open] a";
const meet=page=>page.evaluate(()=>{
  const p=document.querySelector(".wiw-menu-paneel");
  return {pagina:scrollY,paneel:p.scrollTop,ruimte:p.scrollHeight-p.clientHeight,
    paginaRuimte:document.scrollingElement.scrollHeight-innerHeight,
    x:getComputedStyle(p).overscrollBehaviorX,y:getComputedStyle(p).overscrollBehaviorY};
});
async function open(page){
  const menu=page.locator("#wiw-menu");
  if(!await menu.evaluate(e=>e.open))await menu.locator(":scope > summary").click();
}
async function focusBoven(page,locator){
  await locator.evaluate(e=>e.focus({preventScroll:true}));
  await page.evaluate(()=>{window.scrollTo({top:0,behavior:"instant"});document.querySelector(".wiw-menu-paneel").scrollTop=0;});
  assert(await locator.evaluate(e=>document.activeElement===e),"C422: doel heeft geen focus");
}
async function wachtStilstand(page,paneel){
  await page.evaluate(paneel=>new Promise((resolve,reject)=>{
    const lees=()=>paneel?document.querySelector(".wiw-menu-paneel").scrollTop:scrollY;
    let positie=lees(), stilSinds=performance.now();
    const deadline=stilSinds+3000;
    function controleer(nu){
      if(lees()!==positie){positie=lees();stilSinds=nu;}
      if(nu-stilSinds>=200)return resolve();
      if(nu>=deadline)return reject(new Error("C422: toets-scroll kwam niet tot stilstand"));
      requestAnimationFrame(controleer);
    }
    requestAnimationFrame(controleer);
  }),paneel);
}
async function kort(page,label){
  await open(page);
  const groep=page.locator(G).first();
  if(!await groep.evaluate(e=>e.parentElement.open))await groep.click();
  const link=page.locator(A).first();
  for(const [naam,doel] of [["groepskop",groep],["link",link]]){
    for(const toets of ["PageDown","ArrowDown","End"]){
      await focusBoven(page,doel);
      const voor=await meet(page);
      assert(voor.pagina===0&&voor.ruimte<=1&&voor.paginaRuimte>100,label+": ongeldige korte-menu-proef "+JSON.stringify(voor));
      await page.keyboard.press(toets);
      await page.waitForFunction(()=>scrollY>0,null,{timeout:2000});
      await wachtStilstand(page,false);
      assert(await doel.evaluate(e=>document.activeElement===e),label+": "+naam+" verloor focus na "+toets);
      assert((await meet(page)).paneel===0,label+": kort paneel scrollde na "+toets);
    }
  }
  const m=await meet(page);
  assert(m.x==="contain"&&m.y==="auto",label+": horizontale containment of verticale scrollketen onjuist");
  console.log("C422 "+label+": groepskop en link PageDown/ArrowDown/End scrollen de pagina; focus behouden");
}
async function lang(page,label,touch){
  await open(page);
  const groep=page.locator(G).first();
  if(!await groep.evaluate(e=>e.parentElement.open))await groep.click();
  await focusBoven(page,groep);
  const voor=await meet(page);
  assert(voor.ruimte>60&&voor.paginaRuimte>100,label+": ongeldige lange-menu-proef "+JSON.stringify(voor));
  if(touch){
    const p=await page.locator(P).boundingBox();
    const x=Math.round(p.x+p.width/2),y=Math.round(p.y+p.height*0.75);
    const cdp=await page.context().newCDPSession(page);
    try{
      await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
      for(let d=10;d<=50;d+=10){
        await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y:y-d}]});
        await page.waitForTimeout(70);
      }
      await page.waitForFunction(sel=>document.querySelector(sel).scrollTop>0,P,{timeout:2000});
      await page.waitForTimeout(100);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    }finally{await cdp.detach();}
  }else{
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(sel=>document.querySelector(sel).scrollTop>0,P,{timeout:2000});
  }
  const na=await meet(page);
  assert(na.paneel>0&&na.pagina===0,label+": lange menu scrolt niet eerst zelf "+JSON.stringify(na));
  if(!touch){
    await wachtStilstand(page,true);
    const laatste=page.locator(A).last();
    await laatste.evaluate(e=>e.focus({preventScroll:true}));
    await page.evaluate(()=>{const p=document.querySelector(".wiw-menu-paneel");p.scrollTop=p.scrollHeight;});
    await page.keyboard.press("PageDown");
    await page.waitForFunction(()=>scrollY>0,null,{timeout:2000});
    assert(await laatste.evaluate(e=>document.activeElement===e),label+": focus verloren aan het einde van het paneel");
  }
  console.log("C422 "+label+": lang paneel scrolt eerst zelf"+(touch?" bij touch":"; aan ondergrens scrolt de pagina"));
}
module.exports={kort,lang};
