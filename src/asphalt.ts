import * as T from 'three';
import {roadWetness} from './weather.ts';

export function makeAsphalt(color:T.Texture,normal:T.Texture,rough:T.Texture){
  const road=new T.MeshStandardMaterial({map:color,normalMap:normal,roughnessMap:rough,vertexColors:true,
    color:0xaeb0b1,roughness:.98,envMapIntensity:.34,normalScale:new T.Vector2(.89,.89)});
  road.customProgramCacheKey=()=> 'track-asphalt-v3';
  road.onBeforeCompile=shader=>{
    shader.uniforms.roadWetness=roadWetness;
    shader.fragmentShader='uniform float roadWetness;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 wideUv=vMapUv*.36;
      vec3 asphaltBase=texture2D(map,vMapUv).rgb;
      float age=.90+.09*sin(wideUv.x+sin(wideUv.y*.53))+.074*cos(wideUv.y+wideUv.x*.63);
      float freckle=sin(vMapUv.x*537.)*sin(vMapUv.y*477.+vMapUv.x*103.);
      float fine=1.-smoothstep(.50,2.1,length(fwidth(vMapUv*85.)));
      vec2 broad=vMapUv*.075;
      float patchTone=smoothstep(.46,.72,sin(broad.x*3.1+sin(broad.y*2.3))*.5+.5);
      float aggregate=texture2D(map,vec2(vMapUv.y,-vMapUv.x)*3.7+.27).r;
      float seam=1.-smoothstep(.008,.035,abs(sin(vMapUv.x*.71+sin(vMapUv.y*.12)*.04)));
      float moisture=roadWetness*(.75+.25*patchTone);
      diffuseColor.rgb*=asphaltBase*age*(1.+freckle*fine*.051)*mix(.91,1.08,aggregate)*mix(1.,.87,patchTone)*mix(1.,.89,seam);
      diffuseColor.rgb*=mix(1.,.63,moisture);
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=mix(clamp(roughnessFactor*.40+.59,.83,.99),.28+.12*(1.-patchTone),moisture);
    `);
  };
  return road;
}
