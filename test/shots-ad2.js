const puppeteer=require('puppeteer-core');const fs=require('fs');
const base='https://tarkeeba.alwaysdata.net';
const ck=fs.readFileSync('/tmp/cj.txt','utf8').split('\n').filter(l=>l&&(!l.startsWith('#')||l.startsWith('#HttpOnly_'))).map(l=>l.split('\t')).filter(p=>p.length>=7).map(p=>({name:p[5],value:p[6],url:base,httpOnly:true,secure:true}));
(async()=>{const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--font-render-hinting=none']});
const p1=await b.newPage();await p1.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p1.goto(base+'/ledger/login',{waitUntil:'networkidle0'});await new Promise(r=>setTimeout(r,600));
await p1.screenshot({path:'/downloads/2m-ad/ad-login.png'});console.log('login',await p1.title());
const p2=await b.newPage();await p2.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p2.setCookie(...ck);
for(const [n,p] of [['ad-dashboard','/ledger/'],['ad-stock','/ledger/stock'],['ad-stats','/ledger/stats']]){
 await p2.goto(base+p,{waitUntil:'networkidle0'});await p2.evaluate(()=>window.scrollTo(0,0));await new Promise(r=>setTimeout(r,700));
 await p2.screenshot({path:'/downloads/2m-ad/'+n+'.png'});console.log(n,await p2.title());}
await b.close();})().catch(e=>{console.error(e.message);process.exit(1)});
