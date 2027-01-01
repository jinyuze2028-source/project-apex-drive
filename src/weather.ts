import * as T from 'three';
import type {Vehicle} from './vehicle.ts';

export const weatherPresets={
  clear:{label:'Clear',wetness:0, rain:0, sun:2.35,ambient:.86,environment:.42,sky:0xffffff,fog:0x7e897c,near:480,far:1760},
  overcast:{label:'Overcast',wetness:0,rain:0,sun:.85,ambient:1.0,environment:.49,sky:0xb9c2c9,fog:0x929da3,near:420,far:1490},
  lightRain:{label:'Light Rain',wetness:.45,rain:.43,sun:.57,ambient:.93,environment:.62,sky:0x9eaeb8,fog:0x82939b,near:220,far:1200},
  rain:{label:'Rain',wetness:1,rain:1,sun:.32,ambient:.85,environment:.7,sky:0x83949f,fog:0x65747e,near:160,far:980},
} as const;
export type WeatherId=keyof typeof weatherPresets;
export function isWeather(value:unknown):value is WeatherId {return typeof value==='string'&&Object.hasOwn(weatherPresets,value);}
export const roadWetness={value:0};

const count=480;
function sprayTexture(){
  const size=32,rgba=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const r=Math.hypot((x+.5)/16-1,(y+.5)/16-1);
    const i=(y*size+x)*4;
    rgba[i]=rgba[i+1]=rgba[i+2]=255;
    rgba[i+3]=Math.round(255*Math.max(0,1-r)**2);
  }
  const map=new T.DataTexture(rgba,size,size);map.needsUpdate=true;map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;
  return map;
}
export class RainEffects {
  private readonly values=new Float32Array(count*6);
  private readonly drops=new Float32Array(count*3);
  private readonly geometry=new T.BufferGeometry();
  private readonly material=new T.LineBasicMaterial({color:0xc4d9e6,transparent:true,opacity:.21,depthWrite:false});
  readonly streaks=new T.LineSegments(this.geometry,this.material);
  private readonly sprayGeometry=new T.BufferGeometry();
  private readonly sprayBuffer=new Float32Array(96*3);
  private readonly sprayMaterial=new T.PointsMaterial({color:0xc8d8dc,size:.25,map:sprayTexture(),transparent:true,opacity:.15,depthWrite:false,sizeAttenuation:true});
  private readonly spray=new T.Points(this.sprayGeometry,this.sprayMaterial);
  private readonly sprayPoint=new T.Vector3();
  private sprayTime=0;
  private readonly glass:HTMLCanvasElement;
  private readonly context:CanvasRenderingContext2D;
  private readonly droplets=Array.from({length:100},()=>({x:Math.random(),y:Math.random(),r:1+Math.random()*3,life:Math.random()}));
  private glassTime=0;
  private previousSweep=0;
  constructor(scene:T.Scene,container:HTMLElement){
    this.geometry.setAttribute('position',new T.BufferAttribute(this.values,3).setUsage(T.DynamicDrawUsage));
    this.streaks.frustumCulled=false;this.streaks.visible=false;scene.add(this.streaks);
    this.sprayGeometry.setAttribute('position',new T.BufferAttribute(this.sprayBuffer,3).setUsage(T.DynamicDrawUsage));
    this.spray.frustumCulled=false;this.spray.visible=false;scene.add(this.spray);
    for(let i=0;i<count;i++){this.drops[i*3]=(Math.random()-.5)*32;this.drops[i*3+1]=Math.random()*16;this.drops[i*3+2]=(Math.random()-.5)*32;}
    this.glass=document.createElement('canvas');this.glass.id='rain-glass';this.glass.hidden=true;container.append(this.glass);
    this.context=this.glass.getContext('2d')!;
  }
  update(camera:T.Camera,car:Vehicle,rain:number,dt:number,cockpit:boolean,quality:number){
    this.streaks.visible=rain>0&&quality>0;
    this.glass.hidden=!cockpit||rain===0;
    this.spray.visible=rain>0&&car.speed>5&&!cockpit&&quality>.4;
    if(this.spray.visible){
      this.sprayTime+=dt;
      this.sprayMaterial.opacity=rain*.16;
      const n=Math.floor(96*rain);
      this.sprayGeometry.setDrawRange(0,n);
      for(let i=0;i<n;i++){
        const age=(i*.071+this.sprayTime*1.8)%1,side=i%2?1:-1;
        this.sprayPoint.set(side*(.80+age*.48),-.16+age*.65,1.3+age*(1.4+car.speed*.11))
          .applyQuaternion(car.current.rotation).add(car.current.position);
        this.sprayPoint.toArray(this.sprayBuffer,i*3);
      }
      this.sprayGeometry.attributes.position.needsUpdate=true;
    }
    const n=Math.floor(count*rain*quality);
    this.streaks.position.copy(camera.position);
    this.geometry.setDrawRange(0,n*2);
    for(let i=0;i<n;i++){
      const j=i*3,k=i*6;
      let x=this.drops[j]-.9*dt,y=this.drops[j+1]-16*dt,z=this.drops[j+2]-car.speed*.12*dt;
      if(y< -4)y+=16;if(x< -16)x+=32;if(z< -16)z+=32;
      this.drops[j]=x;this.drops[j+1]=y;this.drops[j+2]=z;
      this.values[k]=x;this.values[k+1]=y;this.values[k+2]=z;this.values[k+3]=x+.035;this.values[k+4]=y+.39;this.values[k+5]=z+.04;
    }
    this.geometry.attributes.position.needsUpdate=true;
    if(this.glass.hidden)return;
    this.glassTime+=dt;
    if(this.glassTime<1/24)return;
    const tick=this.glassTime;this.glassTime=0;
    const w=this.glass.clientWidth,h=this.glass.clientHeight;
    if(!w||!h)return;
    if(this.glass.width!==w||this.glass.height!==h){this.glass.width=w;this.glass.height=h;}
    const ctx=this.context;ctx.clearRect(0,0,w,h);
    // Restrict the effect to the windscreen opening in the default seated view.
    ctx.save();ctx.beginPath();
    for(const [index,[u,v]] of [[.30,.24],[.41,.13],[.96,.13],[.99,.48],[.70,.57],[.36,.49]].entries()){
      if(index===0)ctx.moveTo(u*w,v*h);else ctx.lineTo(u*w,v*h);
    }
    ctx.closePath();ctx.clip();
    const sweep=car.wiper.travel(1);
    for(const drop of this.droplets){
      // The visible windshield occupies the upper portion of the seated view.
      const x=drop.x,y=drop.y;
      const angle=Math.atan2(x-.68,Math.max(.04,.58-y));
      const blade=-.95+sweep*1.9,previous=-.95+this.previousSweep*1.9;
      if(Math.abs(sweep-this.previousSweep)>.001&&angle>=Math.min(blade,previous)-.06&&angle<=Math.max(blade,previous)+.06)drop.life=0;
      drop.life=Math.min(1,drop.life+tick*rain*.7);
      drop.y+=tick*(.012+car.speed*.0005);
      if(drop.y>.71||drop.y<.06){drop.y=.06+Math.random()*.2;drop.x=.10+Math.random()*.8;drop.life=0;}
      const alpha=drop.life*rain;
      if(x<.10||x>.90||y>.71||y<.06||alpha<.07)continue;
      const px=x*w,py=y*h,r=drop.r;
      ctx.beginPath();ctx.ellipse(px,py,r,r*1.35,0,0,Math.PI*2);ctx.fillStyle='rgba(37,55,65,'+(.19*alpha)+')';ctx.fill();
      ctx.strokeStyle='rgba(217,234,241,'+(.40*alpha)+')';ctx.lineWidth=.75;ctx.stroke();
    }
    ctx.restore();this.previousSweep=sweep;
  }
  hide(){this.streaks.visible=false;this.spray.visible=false;this.glass.hidden=true;}
}
