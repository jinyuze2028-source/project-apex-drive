import * as T from 'three';
import type {Vehicle} from './vehicle.ts';
import type {VehicleVisual} from './vehicle-visual.ts';

export const ghostStride=24;
export const ghostInterval=.1;
const capacity=15*60/ghostInterval+2;
export type LapReplay={version:1;seconds:number;frames:Float32Array};
export function validReplay(data:unknown):data is LapReplay {
  if(!data||typeof data!=='object')return false;
  const lap=data as LapReplay, f=lap.frames;
  if(lap.version!==1||!Number.isFinite(lap.seconds)||lap.seconds<=0||lap.seconds>900||
     !(f instanceof Float32Array)||f.length<ghostStride*2||f.length%ghostStride||f.length>capacity*ghostStride)return false;
  let previous=-1,progress=-1;
  for(let i=0;i<f.length;i+=ghostStride){
    if(f[i]<=previous||f[i+1]<progress||f[i+1]<0||f[i+1]>1)return false;
    for(let k=i;k<i+ghostStride;k++)if(!Number.isFinite(f[k]))return false;
    const norm=Math.hypot(f[i+5],f[i+6],f[i+7],f[i+8]);
    if(Math.abs(norm-1)>.02)return false;
    previous=f[i];progress=f[i+1];
  }
  return f[0]===0&&f[1]===0&&Math.abs(previous-lap.seconds)<.01&&progress===1;
}

export class LapRecorder {
  private readonly frames=new Float32Array(capacity*ghostStride);
  private count=0;
  private peak=0;
  private active=false;
  start(car:Vehicle){this.clear();this.active=true;this.sample(0,0,car);}
  clear(){this.count=0;this.peak=0;this.active=false;}
  sample(time:number,progress:number,car:Vehicle,finish=false){
    if(!this.active)return;
    if(time>900||this.count>=capacity){this.clear();return;}
    if(this.count&&time<=this.frames[(this.count-1)*ghostStride]+(finish?0:ghostInterval-1e-5))return;
    const i=this.count++*ghostStride;
    this.peak=Math.max(this.peak,Math.min(1,progress));
    const p=car.current.position,q=car.current.rotation;
    this.frames.set([time,this.peak,p.x,p.y,p.z,q.x,q.y,q.z,q.w],i);
    this.frames.set([car.speed,car.rpm,car.indicatedGear],i+21);
    car.wheelState.forEach((w,k)=>this.frames.set([w.length,w.steer,w.spin],i+9+k*3));
  }
  finish(seconds:number,car:Vehicle):LapReplay|null {
    this.sample(seconds,1,car,true);
    const result:LapReplay={version:1,seconds,frames:this.frames.slice(0,this.count*ghostStride)};
    this.clear();
    return validReplay(result)?result:null;
  }
}

function bounds(f:Float32Array,value:number,field:0|1){
  let lo=0,hi=f.length/ghostStride-1;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(f[mid*ghostStride+field]<=value)lo=mid;else hi=mid;}
  const a=lo*ghostStride,b=hi*ghostStride,span=f[b+field]-f[a+field];
  return {a,b,t:span>0?T.MathUtils.clamp((value-f[a+field])/span,0,1):0};
}
export function referenceTime(lap:LapReplay,progress:number){
  const {a,b,t}=bounds(lap.frames,progress,1);
  return T.MathUtils.lerp(lap.frames[a],lap.frames[b],t);
}
export function replayFrame(lap:LapReplay,seconds:number,out:Float32Array){
  const f=lap.frames,{a,b,t}=bounds(f,seconds,0);
  for(let i=0;i<ghostStride;i++)out[i]=T.MathUtils.lerp(f[a+i],f[b+i],t);
  // A quaternion may be stored with either sign. Slerp the orientations.
  const q=new T.Quaternion(f[a+5],f[a+6],f[a+7],f[a+8]);
  q.slerp(new T.Quaternion(f[b+5],f[b+6],f[b+7],f[b+8]),t);
  out.set(q.toArray(),5);
}

async function database(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('apex-lap-replay',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('laps');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export async function loadReplay(key:string):Promise<LapReplay|null>{
  try{
    const db=await database();
    try{return await new Promise((resolve,reject)=>{
      const request=db.transaction('laps').objectStore('laps').get(key);
      request.onsuccess=()=>resolve(validReplay(request.result)?request.result:null);
      request.onerror=()=>reject(request.error);
    });}finally{db.close();}
  }catch{return null;}
}
export async function saveReplay(key:string,lap:LapReplay|null){
  try{
    const db=await database();
    try{await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('laps','readwrite'),store=tx.objectStore('laps');
      if(lap)store.put(lap,key);else store.delete(key);
      tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(tx.error);
    });}finally{db.close();}
  }catch{ /* Storage can be unavailable in private browsing. */ }
}

// Share existing mesh geometry. No collider, separate materials and no additional GLB.
export class GhostCar{
  readonly group=new T.Group();
  private readonly material=new T.MeshStandardMaterial({color:0x82c6df,roughness:.56,metalness:.18,transparent:true,opacity:.23,depthWrite:true,forceSinglePass:true});
  private readonly wheels:{pivot:T.Group;roller:T.Group}[]=[];
  private readonly frame=new Float32Array(ghostStride);
  constructor(visual:VehicleVisual){
    const copy=(source:T.Object3D,parent:T.Object3D)=>{
      if(!source.visible||source instanceof T.SkinnedMesh||source.userData.action)return;
      if(source instanceof T.Mesh){
        const materials=Array.isArray(source.material)?source.material:[source.material];
        if(/(dash|doorpanel|gauges|seat|steer|driver|cockpit|interior)/i.test(source.name)||
           materials.some(material=>/(cockpit|interior|skin)/i.test(material.name)))return;
      }
      const target=source instanceof T.Mesh?new T.Mesh(source.geometry,this.material):new T.Group();
      target.position.copy(source.position);target.quaternion.copy(source.quaternion);target.scale.copy(source.scale);
      parent.add(target);
      for(const child of source.children)copy(child,target);
    };
    // The imported body is the first child. Wheel pivots are independent animated assemblies.
    copy(visual.group.children[0],this.group);
    for(const wheel of visual.wheels){
      const pivot=new T.Group(),roller=new T.Group();
      pivot.position.copy(wheel.pivot.position);this.group.add(pivot);pivot.add(roller);
      for(const child of wheel.pivot.children)if(child!==wheel.roller)copy(child,pivot);
      for(const child of wheel.roller.children)copy(child,roller);
      this.wheels.push({pivot,roller});
    }
    this.group.visible=false;
  }
  show(lap:LapReplay|null,time:number|null,car:Vehicle){
    if(!lap||time===null||time>lap.seconds){this.group.visible=false;return;}
    replayFrame(lap,time,this.frame);
    const f=this.frame;
    this.group.position.set(f[2],f[3],f[4]);
    this.group.quaternion.set(f[5],f[6],f[7],f[8]);
    const distance=this.group.position.distanceTo(car.current.position);
    this.group.visible=distance>5&&distance<180;
    this.material.opacity=.23*Math.min(1,(distance-5)/6);
    this.wheels.forEach(({pivot,roller},i)=>{
      pivot.position.y=car.spec.mountHeight-f[9+i*3];
      pivot.rotation.y=f[10+i*3];roller.rotation.x=-f[11+i*3];
    });
  }
  dispose(){this.group.removeFromParent();this.material.dispose();}
}
