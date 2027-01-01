import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {launchTestBrowser} from './test-browser.mjs';
const [url='http://127.0.0.1:4328/',out='test-evidence/quality',mode='candidate']=process.argv.slice(2);
mkdirSync(out,{recursive:true});
const browser=await launchTestBrowser();
try{
  const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1,acceptDownloads:true});
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('response',response=>{requests.push({url:response.url(),status:response.status()});if(response.status()>=400)errors.push(response.url());});
  page.on('requestfailed',request=>errors.push(request.url()+': '+request.failure().errorText));
  const start=performance.now();
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});
  await page.waitForFunction(()=>document.querySelector('#stage')?.dataset.ready==='true',null,{timeout:120000});
  const loadSeconds=(performance.now()-start)/1000;
  await page.screenshot({path:out+'/showroom.jpg'});
  if(mode==='candidate'){
    await page.locator('#garage-settings').click();
    await page.locator('#weather').selectOption('rain');
    await page.locator('#quality').selectOption('balanced');
    await page.locator('#settings-dialog .close').click();
    assert.equal(await page.locator('#weather-label').textContent(),'Rain');
  }
  await page.locator('#garage-drive').click();
  await page.locator('#ignition').click();
  await page.waitForFunction(()=>Number(document.querySelector('#rpm')?.textContent)>700);
  await page.locator('[data-camera=cockpit]').click();
  if(mode==='candidate'){
    await page.waitForFunction(()=>!document.querySelector('#rain-glass').hidden);
    await page.keyboard.press('b');
    await page.waitForFunction(()=>document.querySelector('#signal').textContent.includes('WIPER LOW'));
    await page.keyboard.press('F2');
    await page.waitForFunction(()=>document.querySelector('#debug-panel').textContent.includes('°C'));
    await page.screenshot({path:out+'/tire-telemetry.jpg'});
    await page.keyboard.press('F2');
  }
  await page.keyboard.down('w');
  const metrics=await page.evaluate(async()=>{
    const canvas=document.querySelector('#scene canvas'),gl=canvas.getContext('webgl2');
    const extension=gl.getExtension('WEBGL_debug_renderer_info');
    const gpu=extension?gl.getParameter(extension.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
    const elapsed=[];let previous=performance.now();
    await new Promise(resolve=>{
      const until=performance.now()+5000;
      const sample=now=>{elapsed.push(now-previous);previous=now;if(now<until)requestAnimationFrame(sample);else resolve();};
      requestAnimationFrame(sample);
    });
    const sorted=elapsed.slice(1).sort((a,b)=>a-b),worst=sorted.slice(-Math.max(1,Math.ceil(sorted.length*.01)));
    return {gpu,buffer:[canvas.width,canvas.height],frames:sorted.length,meanFps:1000*sorted.length/sorted.reduce((a,b)=>a+b,0),onePercentLowFps:1000*worst.length/worst.reduce((a,b)=>a+b,0),p99ms:sorted[Math.floor(sorted.length*.99)],heapMiB:performance.memory?.usedJSHeapSize/1048576};
  });
  await page.keyboard.up('w');
  assert.ok(Number(await page.locator('#speed').textContent())>20);
  await page.screenshot({path:out+'/driving-cockpit.jpg'});
  await page.locator('[data-camera=chase]').click();
  await page.screenshot({path:out+'/driving-chase.jpg'});
  if(mode==='candidate'){
    await page.keyboard.press('Escape');
    await page.locator('#photo-mode').click();
    await page.locator('#photo-fov').fill('39');
    await page.locator('#photo-exposure').fill('1.15');
    await page.waitForTimeout(350);
    await page.screenshot({path:out+'/photo-mode.jpg'});
    const downloadPromise=page.waitForEvent('download');
    await page.locator('#photo-save').click();
    const download=await downloadPromise;
    await download.saveAs(out+'/photo.png');
    await page.locator('#photo-tools [data-close-presentation]').click();
    await page.locator('#pause-garage').click();
    await page.locator('#garage-settings').click();
    await page.locator('#weather').selectOption('clear');
    await page.locator('#settings-dialog .close').click();
    await page.locator('#garage-drive').click();
    assert.equal(await page.locator('#weather-label').textContent(),'Clear');
    await page.locator('[data-camera=cockpit]').click();
    await page.waitForFunction(()=>document.querySelector('#rain-glass').hidden);
  }
  assert.ok(requests.every(r=>new URL(r.url).origin===new URL(url).origin),'Off-origin runtime resource');
  const report={url,mode,loadSeconds,metrics,requests:requests.length,errors};
  writeFileSync(out+'/report.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
