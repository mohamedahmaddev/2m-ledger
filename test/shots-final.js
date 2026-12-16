const puppeteer = require('puppeteer-core');
const fs = require('fs');
const BASE='https://tarkeeba.alwaysdata.net/ledger';
const OUT='/downloads/2m-haggag-money';
function readCookies(file){const lines=fs.readFileSync(file,'utf8').split('\n');const c=[];for(const l of lines){if(!l)continue;const h=l.startsWith('#HttpOnly_');if(l.startsWith('#')&&!h)continue;const p=(h?l.slice(10):l).split('\t');if(p.length<7)continue;const[d,,pa,s,e,n,v]=p;c.push({domain:d,path:pa,secure:s==='TRUE',httpOnly:true,expires:Number(e)||-1,name:n,value:v});}return c;}
(async()=>{
  const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  const jobs=[
    ['dash','/',420,1000,true],
    ['entry71','/entries/71',420,1100,true],
    ['entry73','/entries/73',420,1000,true],
    ['stock','/stock',420,2400,true],
    ['invoice48','/entries/48/invoice',900,1250,false],
  ];
  for (const [name,path,w,h,full] of jobs) {
    const p=await b.newPage();
    await p.setCookie(...readCookies('/tmp/cj2.txt'));
    await p.setViewport({width:w,height:h,deviceScaleFactor:2});
    await p.goto(BASE+path,{waitUntil:'networkidle0'});
    await new Promise(r=>setTimeout(r,1200));
    await p.screenshot({path:OUT+'/'+name+'.png', fullPage:full});
    console.log('shot',name);
    await p.close();
  }
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1)});
