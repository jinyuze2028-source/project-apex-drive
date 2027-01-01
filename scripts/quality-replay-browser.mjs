import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {Quaternion,Vector3} from 'three';
import {launchTestBrowser} from './test-browser.mjs';
import {courseLength,lineDistance,sampleAt} from '../src/track.ts';
import {ghostStride} from '../src/ghost.ts';
const [url='http://127.0.0.1:4328/',out='test-evidence/replay']=process.argv.slice(2);
mkdirSync(out,{recursive:true});
const browser=await launchTestBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  // A deterministic fixture follows the circuit's centerline. This checks browser
  // persistence and playback; it is not a completed human or physics-driven lap.
  const seconds=220,frames=new Float32Array(221*ghostStride),forward=new Vector3(0,0,-1);
  for(let i=0;i<=220;i++){
    const progress=i/220,station=sampleAt(lineDistance+progress*courseLength),q=new Quaternion().setFromUnitVectors(forward,station.forward);
    const j=i*ghostStride,p=station.p;
    frames.set([i,progress,p.x,p.y+.332,p.z,q.x,q.y,q.z,q.w],j);
    for(let k=0;k<4;k++)frames.set([.17,0,i*15],j+9+k*3);
    frames.set([courseLength/seconds,3500,3],j+21);
  }
  const seedUrl=new URL('__test_seed',url).href;
  await page.route(seedUrl,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Replay test fixture</title>'}));
  await page.goto(seedUrl);
  await page.evaluate(async ({seconds,frames})=>{
    const key='apex.laps.v2.alpine-proving-ground-v1.f40.clear';
    localStorage.setItem(key,JSON.stringify({count:1,best:seconds,history:[{lap:1,seconds}]}));
    const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('apex-lap-replay',1);req.onupgradeneeded=()=>req.result.createObjectStore('laps');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    await new Promise((resolve,reject)=>{const tx=db.transaction('laps','readwrite');tx.objectStore('laps').put({version:1,seconds,frames:Float32Array.from(frames)},key);tx.oncomplete=resolve;tx.onerror=reject;});
    db.close();
  },{seconds,frames:Array.from(frames)});
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#stage')?.dataset.ready==='true',null,{timeout:120000});
  await page.locator('#garage-drive').click();
  await page.waitForTimeout(1000);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#replay-mode').isEnabled(),true);
  await page.locator('#replay-mode').click();
  await page.locator('#replay-play').click();
  await page.locator('#replay-time').fill('73');
  await page.locator('#replay-camera').selectOption('cockpit');
  await page.waitForTimeout(300);
  assert.match(await page.locator('#replay-clock').textContent(),/01:13/);
  await page.screenshot({path:out+'/replay-cockpit.jpg'});
  await page.locator('#replay-camera').selectOption('trackside');
  await page.waitForTimeout(300);
  await page.screenshot({path:out+'/replay-trackside.jpg'});
  await page.locator('#replay-tools [data-close-presentation]').click();
  await page.locator('#resume').click();
  await page.locator('#ignition').click();
  await page.waitForFunction(()=>Number(document.querySelector('#rpm').textContent)>700);
  await page.keyboard.down('w');
  await page.waitForFunction(()=>document.querySelector('#live-delta').textContent.includes(' s'),null,{timeout:30000});
  await page.keyboard.up('w');
  await page.keyboard.down('s');await page.waitForTimeout(1200);await page.keyboard.up('s');
  await page.locator('[data-camera=chase]').click();
  await page.waitForTimeout(1500);
  await page.screenshot({path:out+'/ghost-delta.jpg'});
  const delta=await page.locator('#live-delta').textContent();
  assert.deepEqual(errors,[]);
  writeFileSync(out+'/report.json',JSON.stringify({fixture:'synthetic centerline replay, not a measured lap',delta,errors},null,2));
  console.log('Replay, seek, camera switch, stored reference, live delta passed.');
}finally{await browser.close();}
