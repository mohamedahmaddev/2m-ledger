const puppeteer=require('puppeteer-core');const fs=require('fs');
const base='https://tarkeeba.alwaysdata.net';
const cookies=fs.readFileSync('/tmp/cj.txt','utf8').split('\n').filter(l=>l&&(!l.startsWith('#')||l.startsWith('#HttpOnly_'))).map(l=>l.split('\t')).filter(p=>p.length>=7).map(p=>({name:p[5],value:p[6],url:base,httpOnly:true,secure:true}));
(async()=>{const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--font-render-hinting=none']});
const pg=await b.newPage();await pg.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await pg.setCookie(...cookies);
for(const [n,p] of [['ad-dashboard','/ledger/'],['ad-stock','/ledger/stock'],['ad-login','/ledger/login']]){
  await pg.goto(base+p,{waitUntil:'networkidle0'});
  await pg.evaluate(()=>window.scrollTo(0,0));
  await new Promise(r=>setTimeout(r,700));
  await pg.screenshot({path:'/downloads/2m-ad/'+n+'.png'});
  console.log(n,'|',await pg.title(),'|',await pg.evaluate(()=>location.pathname));
}
await b.close();})().catch(e=>{console.error(e.message);process.exit(1)});
