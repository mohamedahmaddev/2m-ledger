const puppeteer = require('puppeteer-core');
const fs = require('fs');
const BASE='https://tarkeeba.alwaysdata.net/ledger';
const OUT='/downloads/2m-haggag-money';
function readCookies(file){const lines=fs.readFileSync(file,'utf8').split('\n');const c=[];for(const l of lines){if(!l)continue;const h=l.startsWith('#HttpOnly_');if(l.startsWith('#')&&!h)continue;const p=(h?l.slice(10):l).split('\t');if(p.length<7)continue;const[d,,pa,s,e,n,v]=p;c.push({domain:d,path:pa,secure:s==='TRUE',httpOnly:true,expires:Number(e)||-1,name:n,value:v});}return c;}
(async()=>{
  const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  const p=await b.newPage();
  await p.setCookie(...readCookies('/tmp/cj2.txt'));
  await p.setViewport({width:420,height:900,deviceScaleFactor:2});
  await p.goto(BASE+'/stock',{waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,800));
  const handle = await p.evaluateHandle(()=>{
    const cards=[...document.querySelectorAll('section.card')];
    const hits=cards.filter(c=>/كوكب الشكال|كاب خشبي|توتة ريباط|قلة خشبي فاتح|بركان/.test(c.innerText));
    const wrap=document.createElement('div'); wrap.style.background='#fff';
    hits.forEach(h=>wrap.appendChild(h.cloneNode(true)));
    document.body.appendChild(wrap);
    return wrap;
  });
  await handle.asElement().screenshot({path:OUT+'/stock-codes.png'});
  console.log('ok');
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1)});
