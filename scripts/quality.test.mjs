import assert from 'node:assert/strict';
import test from 'node:test';
import {Quaternion,Vector3} from 'three';
import {advanceTire,freshTire} from '../src/tire-state.ts';
import {LapRecorder,replayFrame,referenceTime,validReplay,ghostStride} from '../src/ghost.ts';
import {weatherPresets} from '../src/weather.ts';

test('thermal model is bounded, frame-rate independent and cools in rain',()=>{
  const data={contact:true,load:3700,slipAngle:.22,use:.9,longitudinalDemand:2700,speed:27,wetness:0,baseGrip:1.1,nominalLoad:3500,postPeak:.85};
  const dry=freshTire(),wet=freshTire();
  for(let i=0;i<120*120;i++){
    advanceTire(dry,data,1/120);
    advanceTire(wet,{...data,wetness:1},1/120);
  }
  assert.ok(dry.temperature>wet.temperature&&dry.wear>0&&dry.wear<.1);
  assert.ok(dry.patchArea>0&&dry.combinedSlip>.2&&dry.grip>.6&&dry.grip<1);
  advanceTire(dry,{...data,contact:false,speed:0,load:0},1/120);
  assert.equal(dry.patchArea,0);assert.equal(dry.combinedSlip,0);
  assert.equal(weatherPresets.clear.wetness,0);assert.equal(weatherPresets.rain.wetness,1);
});
test('recorded valid lap interpolates pose, wheels and delta in bounded typed arrays',()=>{
  const car={speed:12,rpm:3500,indicatedGear:2,current:{position:new Vector3(),rotation:new Quaternion()},wheelState:Array.from({length:4},()=>({length:.2,steer:0,spin:0}))};
  const recorder=new LapRecorder();recorder.start(car);
  for(let i=1;i<20;i++){
    car.current.position.x=i;
    car.wheelState[0].spin=i*2;
    if(i===10)car.current.rotation.set(0,0,0,-1);
    recorder.sample(i*.1,i/20,car);
  }
  car.current.position.x=20;car.wheelState[0].spin=40;
  const lap=recorder.finish(2,car);
  assert.ok(validReplay(lap));
  assert.ok(Math.abs(referenceTime(lap,.425)-.85)<1e-6);
  const frame=new Float32Array(ghostStride);replayFrame(lap,.95,frame);
  assert.ok(Math.abs(frame[2]-9.5)<1e-5&&Math.abs(frame[11]-19)<1e-5&&Math.abs(frame[8])>.99);
  assert.equal(lap.frames.length,21*ghostStride);
  assert.equal(validReplay({...lap,version:2}),false);
  recorder.start(car);recorder.clear();assert.equal(recorder.finish(2,car),null);
});
