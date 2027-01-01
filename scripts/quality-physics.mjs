import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import {Vehicle,noInput,stepTime} from '../src/vehicle.ts';
import {sport,rally} from '../src/vehicle-spec.ts';
await RAPIER.init();

const round = x => Number(x.toFixed(4));
function run(spec, fps, wetness=0) {
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  world.createCollider(RAPIER.ColliderDesc.cuboid(1500,.5,1500).setTranslation(0,1.1,0).setFriction(.95));
  const car = new Vehicle(world,spec);
  if ('wetness' in car) car.wetness=wetness;
  let steps=0,accumulator=0;
  const advance=(seconds,input) => {
    const frames=Math.round(seconds*fps);
    for(let frame=0;frame<frames;frame++){
      accumulator+=1/fps;
      while(accumulator+1e-10>=stepTime){
        car.update({...noInput,...input});
        steps++;
        accumulator-=stepTime;
      }
    }
  };
  try {
    advance(1,noInput);car.setIgnition();advance(2,noInput);
    advance(5,{throttle:1});
    const speedAfter5=car.speed*3.6;
    advance(1,{throttle:.15,steer:.45});
    const speed=car.speed,yaw=Math.abs(car.body.angvel().y);
    const turn={speedKmh:round(speed*3.6),yawRad:round(yaw),radius:round(speed/Math.max(.001,yaw)),rackDeg:round(Math.abs(car.steer)*180/Math.PI),contacts:car.contacts,
      lengths:car.wheelState.map(w=>round(w.length)),slip:car.tireTelemetry.map(w=>round(w.slipAngle))};
    advance(2,{brake:.7,steer:.22});
    return {fps,wetness,steps,speedAfter5:round(speedAfter5),turn,speedAfterBrake:round(car.speed*3.6),position:car.current.position.toArray().map(round)};
  } finally {world.free();}
}
const profiles=[sport,rally].map(spec=>{
  const dry=[30,60,120].map(fps=>run(spec,fps));
  for(const result of dry.slice(1))assert.deepEqual({...result,fps:30},dry[0]);
  return {car:spec.model,dry,wet:run(spec,60,1)};
});
console.log(JSON.stringify(profiles,null,2));

function stopDistance(spec,wetness){
  const world=new RAPIER.World({x:0,y:-9.81,z:0});
  world.createCollider(RAPIER.ColliderDesc.cuboid(1500,.5,1500).setTranslation(0,1.1,0).setFriction(.95));
  const car=new Vehicle(world,spec);car.wetness=wetness;
  try{
    for(let i=0;i<120;i++)car.update(noInput);
    car.setIgnition();
    for(let i=0;i<150;i++)car.update(noInput);
    let launch=0;while(car.speed<60/3.6&&launch++<2400)car.update({...noInput,throttle:1});
    assert.ok(launch<2400);
    const before=car.travelled,entry=car.speed*3.6;
    let ticks=0;
    while(car.speed>.2&&ticks++<1200)car.update({...noInput,brake:1});
    assert.ok(ticks<1200);
    return {entry:round(entry),distance:round(car.travelled-before),seconds:round(ticks*stepTime)};
  }finally{world.free();}
}
const braking=[sport,rally].map(spec=>{
  const dry=stopDistance(spec,0),wet=stopDistance(spec,1);
  assert.ok(wet.distance>dry.distance,'Wet stopping distance must increase');
  return {car:spec.model,dry,wet};
});
console.error(JSON.stringify({braking},null,2));
