import { chromium } from 'playwright-core';
const BASE='http://localhost:4020'; const G='1180000000000000001';
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
  const c=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,colorScheme:'dark'});
  const p=await c.newPage();
  await p.goto(`${BASE}/app/${G}/cases`,{waitUntil:'networkidle'}).catch(()=>{});
  await p.waitForTimeout(900);
  const r=await p.evaluate(()=>{
    const d=document.querySelector('#caseDrawer') as HTMLElement;
    const cs=getComputedStyle(d);
    return {
      styleAttr: d.getAttribute('style'),
      cls: d.className,
      anims: (d as any).getAnimations?.().map((a:any)=>({name:a.animationName, playState:a.playState})),
      opacity: cs.opacity,
      revealParent: d.parentElement?.className,
      sheetCount: document.styleSheets.length,
      rules: Array.from(document.styleSheets).flatMap(sh=>{try{return Array.from(sh.cssRules as any)}catch{return []}}).filter((r:any)=>r.selectorText && r.selectorText.includes('drawer')).map((r:any)=>r.selectorText+' {'+r.style.cssText.slice(0,80)+'}').slice(0,10),
    };
  });
  console.log(JSON.stringify(r,null,1).slice(0,1800));
  await b.close();
})();
