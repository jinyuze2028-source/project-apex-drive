import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {launchTestBrowser} from './test-browser.mjs';
const [port='4330',out='test-evidence/scene']=process.argv.slice(2);
mkdirSync(out,{recursive:true});
const browser=await launchTestBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:'+port+'/?diagnostics');
  await page.waitForFunction(()=>window.apexDiagnostics||document.querySelector('#loading.error'),null,{timeout:120000});
  assert.ok(await page.evaluate(()=>!!window.apexDiagnostics));
  await page.keyboard.press('Escape');
  const cameras={
    road:{position:[-119,2.0,218],target:[-119,1.6,155],fov:50},
    paddock:{position:[-113,4.15,204],target:[-132,3.4,201],fov:59},
    stand:{position:[-113,4.8,134],target:[-89,4.15,121],fov:61},
    circuit:{position:[-110,108,290],target:[25,2,20],fov:52}
  };
  for(const [name,pose] of Object.entries(cameras)){
    const data=await page.evaluate(pose=>{
      const {camera,scene,renderer,T,updateVegetation,skydome}=window.apexDiagnostics.inspect;
      const view=camera.clone();view.layers.enable(1);view.position.fromArray(pose.position);view.lookAt(new T.Vector3(...pose.target));view.fov=pose.fov;view.updateProjectionMatrix();
      skydome.position.copy(view.position);updateVegetation(view.position);
      renderer.render(scene,view);
      return {image:renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1],calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures};
    },pose);
    const {image,...metrics}=data;
    writeFileSync(out+'/'+name+'.jpg',Buffer.from(image,'base64'));
    console.log(name,metrics);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
