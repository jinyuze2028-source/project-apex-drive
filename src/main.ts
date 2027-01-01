import {GhostCar,LapRecorder,loadReplay,saveReplay,referenceTime,replayFrame,ghostStride,type LapReplay} from './ghost.ts';
import {isWeather,weatherPresets,roadWetness,RainEffects,type WeatherId} from './weather.ts';
import {vegetationTime} from './roadside.ts';
import {ChaseCamera,type ChasePreset} from './chase-camera.ts';
import {installStartingGantry} from './start-gantry.ts';
import {LapTiming,lapTime,sectorDelta,sectorTime,type SectorRating} from './lap-timing.ts';
import {RoadWear} from './road-wear.ts';
import {TireMarks} from './tire-marks.ts';
import './style.css';
import {EngineAudio} from './engine-audio.ts';
import * as T from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { asset, buildEnvironment } from './environment.ts';
import { groundShadow } from './contact-shadow.ts';
import type {Switch} from './car-visual.ts';
import {disposeVisual,type VehicleVisual} from './vehicle-visual.ts';
import {isVehicleId,nominalPower,vehicleIds,vehicles,type VehicleId} from './vehicle-registry.ts';
import {installBindings,shortcutLabel,vehicleShortcuts,type ControlAction,type VehicleShortcut} from './shortcuts.ts';
import {installHelp,cockpitHint,controlReference} from './help.ts';
import {Showroom} from './showroom.ts';
import {drivingAssists,type AssistMode} from './vehicle-spec.ts';
import { startLine, courseLength, nearestStation, section, stations, type Station } from './track.ts';
import { noInput, stepTime, Vehicle, type DriverInput } from './vehicle.ts';

type View = 'cockpit' | 'chase' | 'hood' | 'orbit';
type Quality = 'performance' | 'balanced' | 'high' | 'ultra';

const views: View[] = ['cockpit', 'chase', 'hood'];
const presets = {
  performance: { pixels: 1440, height: 900, shadows: 768, span: 26 },
  balanced: { pixels: 1920, height: 1080, shadows: 1024, span: 26 },
  high: { pixels: 2560, height: 1440, shadows: 2048, span: 32 },
  ultra: { pixels: 2880, height: 1620, shadows: 3072, span: 36 },
} as const;
const byId = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const stage = byId('stage');
const settings = byId<HTMLDialogElement>('settings-dialog');
const controls = byId<HTMLDialogElement>('controls-dialog');
const qualityField = byId<HTMLSelectElement>('quality');
const transmission = byId<HTMLSelectElement>('transmission');
const sensitivityField = byId<HTMLInputElement>('sensitivity');
const loading = byId('loading');
const shell=document.querySelector<HTMLElement>('.shell')!;
const trackId='alpine-proving-ground-v1';
const lapKey=(id:VehicleId,weather:WeatherId)=>'apex.laps.v2.'+trackId+'.'+id+'.'+weather;
function loadRecords(id:VehicleId,weather:WeatherId){
  const laps=new LapTiming();
  try{laps.restore(JSON.parse(localStorage.getItem(lapKey(id,weather))??'null'));}catch{}
  return laps;
}
function saveRecords(id:VehicleId,weather:WeatherId,laps:LapTiming){
  try{localStorage.setItem(lapKey(id,weather),JSON.stringify(laps.records()));}catch{}
}

function storeSettings(quality: Quality, sensitivity: number) {
  try { localStorage.setItem('apex.drive.settings', JSON.stringify({ quality, sensitivity })); }
  catch { /* A private browsing session may deny storage. */ }
}

function loadSettings(): { quality: Quality; sensitivity: number } {
  try {
    const data = JSON.parse(localStorage.getItem('apex.drive.settings') ?? '{}');
    return {
      quality: Object.hasOwn(presets, data.quality) ? data.quality : 'balanced',
      sensitivity: typeof data.sensitivity === 'number' ? Math.min(2, Math.max(.6, data.sensitivity)) : 1,
    };
  } catch { return { quality: 'balanced', sensitivity: 1 }; }
}

interface DrivingMode {
  update(car: Vehicle): { station: Station; name: string };
  restart(): void;
}

// Modes own activity state; hardware input, the car, and the track can be reused.
class FreeDrive implements DrivingMode {
  update(car: Vehicle) {
    const closest = nearestStation(car.current.position.x, car.current.position.z);
    return { station: stations[closest.index], name: section(closest.index) };
  }
  restart() {}
}

function makeMinimap() {
  const minimap = byId<HTMLCanvasElement>('minimap');
  const { width, height } = minimap;
  const base = document.createElement('canvas');
  base.width = width; base.height = height;
  const bounds = new T.Box3().setFromPoints(stations.map(s => s.p));
  const scale = Math.min((width - 44) / (bounds.max.x - bounds.min.x), (height - 39) / (bounds.max.z - bounds.min.z));
  const xc = (bounds.max.x + bounds.min.x) * .5, zc = (bounds.max.z + bounds.min.z) * .5;
  const mapX = (x: number) => width * .5 + (x - xc) * scale;
  const mapY = (z: number) => height * .5 + (z - zc) * scale - 3;
  const ctx = base.getContext('2d')!;
  ctx.strokeStyle = '#63727d';
  ctx.lineWidth = 3.8;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  for (const { p } of stations) ctx.lineTo(mapX(p.x), mapY(p.z));
  ctx.stroke();
  ctx.fillStyle = '#a9b4bb';
  ctx.font = 'bold 11px sans-serif';
  ctx.letterSpacing = '1.4px';
  ctx.fillText('CIRCUIT  ·  '+(courseLength/1000).toFixed(3)+' KM', 15, 19);
  ctx.fillStyle = '#9ba7b2';
  ctx.fillRect(mapX(startLine.p.x)-6, mapY(startLine.p.z)-.7, 12, 1.4);
  const cameraCtx = minimap.getContext('2d')!;
  return (x: number, z: number, direction: T.Vector3) => {
    cameraCtx.clearRect(0, 0, width, height);
    cameraCtx.drawImage(base, 0, 0);
    cameraCtx.save();
    cameraCtx.translate(mapX(x), mapY(z));
    cameraCtx.rotate(Math.atan2(direction.x, -direction.z));
    cameraCtx.beginPath();
    cameraCtx.moveTo(0, -8); cameraCtx.lineTo(5.4, 5.5); cameraCtx.lineTo(0, 3.1); cameraCtx.lineTo(-5.4, 5.5);
    cameraCtx.closePath();
    cameraCtx.fillStyle = '#ff8a52'; cameraCtx.fill();
    cameraCtx.restore();
  };
}

async function start() {
  const params=new URLSearchParams(location.search);
  let weather:WeatherId='clear';
  try{const saved=localStorage.getItem('apex.weather');if(isWeather(saved))weather=saved;}catch{}
  const diagnostic=import.meta.env.DEV&&params.has('diagnostics');
  let currentVehicle:VehicleId='f40';
  try{
    const stored=diagnostic?params.get('vehicle'):localStorage.getItem('apex.vehicle');
    if(isVehicleId(stored))currentVehicle=stored;
  }catch{}
  let inGarage=!diagnostic||params.has('garage');
  let selecting=false,switching=false;
  shell.dataset.mode=inGarage?'garage':'track';
  const manager=T.DefaultLoadingManager;
  manager.onProgress=(_url,loaded,total)=>{if(!loading.classList.contains('error'))byId('load-detail').textContent=loaded+' / '+total+' resources loaded';};
  manager.onError=()=>{if(stage.dataset.ready==='true')return;loading.hidden=false;loading.classList.add('error');loading.querySelector('strong')!.textContent='A game asset could not load';byId('load-detail').textContent='Check the connection and retry.';byId('load-retry').hidden=false;};
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.035;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  scene.background = new T.Color(0x829db1);
  scene.fog = new T.Fog(0x7e897c,480,1760);
  const rim = new T.HemisphereLight(0xe2ebf5, 0x978d77, .86);
  scene.add(rim);
  const sun = new T.DirectionalLight(0xfff0d8, 2.35);
  sun.castShadow = true;
  sun.shadow.bias = -.00014;
  sun.shadow.normalBias = .003;
  sun.shadow.camera.layers.enable(1);
  sun.shadow.camera.layers.enable(3);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 215;
  scene.add(sun, sun.target);
  const skyPromise = Promise.all([
    new HDRLoader().loadAsync(asset('alps.hdr')),
    new T.TextureLoader().loadAsync(asset('alps-background.jpg')),
  ]).then(([hdr, panorama])=>{
    hdr.mapping=T.EquirectangularReflectionMapping;
    scene.environment=hdr;scene.environmentIntensity=.42;scene.environmentRotation.y=-.47;
    // Display the full 4K panorama directly. The prefiltered reflection map is for materials.
    panorama.colorSpace=T.SRGBColorSpace;
    const skydome=new T.Mesh(new T.SphereGeometry(1300,80,44).scale(-1,1,1),
      new T.MeshBasicMaterial({map:panorama,fog:false,toneMapped:false,depthWrite:false}));
    skydome.rotation.y=Math.PI-.47;
    skydome.renderOrder=-5;scene.add(skydome);
    return skydome;
  });

  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = stepTime;
  const wear=new RoadWear();
  const environmentReady=buildEnvironment(scene, world, renderer, skyPromise.then(sky=>sky.material.map!),wear);
  let car = new Vehicle(world, vehicles[currentVehicle].spec);
  let visual:VehicleVisual = await vehicles[currentVehicle].build();
  const [,skydome,updateVegetation]=await Promise.all([visual.load(), skyPromise,environmentReady]);
  const marks=new TireMarks(scene,wear);
  let laps=loadRecords(currentVehicle,weather);
  const rainEffects=new RainEffects(scene,stage);
  const recorder=new LapRecorder();
  let ghost=new GhostCar(visual);scene.add(ghost.group);
  let reference:LapReplay|null=null;
  let latestReplay:LapReplay|null=null;
  let loadGeneration=0;
  let ghostEnabled=true;
  try{ghostEnabled=localStorage.getItem('apex.ghost')!=='false';}catch{}
  async function refreshReference(){
    const generation=++loadGeneration;
    reference=null;latestReplay=null;recorder.clear();ghost.group.visible=false;
    const loaded=await loadReplay(lapKey(currentVehicle,weather));
    if(generation===loadGeneration&&loaded&&laps.best!==null&&Math.abs(loaded.seconds-laps.best)<.01)reference=loaded;
  }
  void refreshReference();
  function syncWeather(){
    const config=weatherPresets[weather];
    car.wetness=roadWetness.value=config.wetness;
    sun.intensity=config.sun;rim.intensity=config.ambient;
    scene.environmentIntensity=config.environment;
    skydome.material.color.setHex(config.sky);
    const fog=scene.fog as T.Fog;fog.color.setHex(config.fog);fog.near=config.near;fog.far=config.far;
    byId('weather-label').textContent=config.label;
  }
  syncWeather();
  const gantry=installStartingGantry(scene);
  const showroom=new Showroom(scene.environment);
  function driveStep(input:DriverInput){
    car.update(input);visual.popups.step(stepTime);gantry.signal.step(stepTime);marks.update(car);
    const count=laps.count,serial=laps.lapSerial;
    laps.step(car.current.position,car.direction,car.signedSpeed,stepTime);
    if(laps.count!==count){
      const finished=recorder.finish(laps.last!,car);
      if(finished){
        latestReplay=finished;
        if(laps.last===laps.best){reference=finished;loadGeneration++;void saveReplay(lapKey(currentVehicle,weather),finished);}
      }
      saveRecords(currentVehicle,weather,laps);
    }
    if(laps.lapSerial!==serial)recorder.start(car);
    else if(laps.status!=='running')recorder.clear();
    else if(laps.current!==null)recorder.sample(laps.current,laps.progress,car);
  }
  let groundContact=groundShadow(scene,car);
  (inGarage?showroom.scene:scene).add(visual.group);
  function settle(){
    for(let i=0;i<130;i++)car.update(noInput);
    car.travelled=0;
  }
  settle();

  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', 'Interactive 3D driving view');
  byId('scene').append(canvas);
  const camera = new T.PerspectiveCamera(58, 1, .032, 2200);
  let orbitYaw=0,orbitPitch=.19,orbitDistance=5.35;
  let view: View = 'chase';
  let { quality, sensitivity } = loadSettings();
  let paused = false;
  let presentation:'photo'|'replay'|null=null;
  let presentationView:View='chase',replayTime=0,replayPlaying=false;
  let playingLap:LapReplay|null=null;
  const replayPose=new Float32Array(ghostStride);
  let replayTrackside=false;
  const replayPosition=new T.Vector3(),replayRotation=new T.Quaternion();
  let launched = false;
  let looking = false;
  let lookYaw = 0, lookPitch = -.195, gearLook = false;
  let snapView = true;
  let width = 1, height = 1;
  let frameCap = 0;
  let clock = performance.now();
  let fpsWindow = 0, frames = 0;
  let accumulator = 0;
  let sinceUI = 1;
  const chaseCamera=new ChaseCamera();
  let drawFrames = 0;
  let shadowRefresh=0;
  const lightDir=new T.Vector3(.339,.672,.659).normalize(); // brightest region of alps.hdr, in the panorama frame
  const lightX=new T.Vector3(0,1,0).cross(lightDir).normalize(),lightY=lightDir.clone().cross(lightX).normalize();
  const shadowAnchor=new T.Vector3();
  const samples: number[] = [];
  const mode: DrivingMode = new FreeDrive();
  const keys = new Set<string>();
  const map = makeMinimap();
  byId('minimap').setAttribute('aria-label','Alpine Proving Ground · '+(courseLength/1000).toFixed(3)+' km');
  const viewButtons = document.querySelectorAll<HTMLButtonElement>('[data-camera]');
  const ignition = byId<HTMLButtonElement>('ignition');
  const engineDot = byId('engine-dot');
  const status = byId('status');
  const telemetry = byId('telemetry');
  const labels = Object.fromEntries(['speed','rpm','gear','gear-mode','signal','sector','distance','fps','tach','ignition-text'].map(id => [id,byId(id)]));
  const setText = (el: HTMLElement, value: string) => { if (el.textContent !== value) el.textContent = value; };

  function resize() {
    width = Math.max(1, stage.clientWidth);
    height = Math.max(1, stage.clientHeight);
    const preset = presets[quality];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65, preset.pixels / width, preset.height / height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    frameCap = 4;
  }

  function applyQuality(value: Quality) {
    quality = value;
    const { shadows, span } = presets[quality];
    visual.mirrors.setQuality(quality);
    sun.shadow.mapSize.set(shadows, shadows);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    sun.shadow.camera.left = sun.shadow.camera.bottom = -span;
    sun.shadow.camera.right = sun.shadow.camera.top = span;
    sun.shadow.camera.updateProjectionMatrix();
    shadowRefresh=0;
    resize();
    storeSettings(quality, sensitivity);
  }

  function setView(next: View) {
    if (view !== next) {
      view = next;
      snapView = true;
      lookYaw = 0; lookPitch = -.195;gearLook=false;
      looking = false;
      canvas.style.cursor = '';

    }
    for (const button of viewButtons) {
      const isSelected = button.dataset.camera === next;
      button.classList.toggle('selected', isSelected);
      button.setAttribute('aria-pressed', String(isSelected));
    }
    if(view==='cockpit')camera.layers.disable(1);else camera.layers.enable(1);
    telemetry.hidden = view === 'cockpit'||view==='orbit';
    stage.dataset.view = view;
    frameCap = 14;
  }

  function setPaused(next: boolean) {
    paused = next;
    keys.clear();
    looking = false;
    canvas.style.cursor = '';
    accumulator = 0;
    byId('pause-layer').hidden = !paused;
    setText(byId('pause'), paused ? 'Resume' : 'Pause');
    stage.dataset.paused = String(next);
    if(next){const replayButton=byId<HTMLButtonElement>('replay-mode');replayButton.disabled=!(latestReplay||reference);replayButton.title=replayButton.disabled?'Complete a valid lap to unlock replay':'';}
    if (next) byId('resume').focus();
    else stage.focus({ preventScroll: true });
    sinceUI = 1;
    frameCap = 4;
  }

  const dialLighting=byId<HTMLInputElement>('dial-lighting');
  const assistOption=byId<HTMLSelectElement>('assist-mode');
  function setAssist(mode:AssistMode){
    if(!car.spec.awd)return;
    car.setAssist(mode);assistOption.value=mode;
    try{localStorage.setItem('apex.assist.'+currentVehicle,mode);}catch{}
  }
  function restoreAssist(){
    try{
      const mode=localStorage.getItem('apex.assist.'+currentVehicle);
      setAssist(mode&&Object.hasOwn(drivingAssists,mode)?mode as AssistMode:'sport');
    }catch{setAssist('sport');}
  }
  restoreAssist();
  assistOption.addEventListener('change',()=>setAssist(assistOption.value as AssistMode));
  try{const saved=localStorage.getItem('apex.dial-lighting');if(saved!==null)dialLighting.value=saved;}catch{}
  const setDialLight=()=>{visual.instrumentBrightness=Number(dialLighting.value);frameCap=2;};
  setDialLight();
  dialLighting.addEventListener('input',()=>{setDialLight();try{localStorage.setItem('apex.dial-lighting',dialLighting.value);}catch{}});

  function reset(restart = false) {
    car.reset(restart);
    laps.cancel();recorder.clear();ghost.group.visible=false;
    if(restart){marks.clear();visual.popups.reset();gantry.signal.reset();restoreAssist();}else marks.disconnect();
    accumulator = 0;
    lookYaw = 0; lookPitch = -.195;gearLook=false;
    snapView = true;
    keys.clear();
    sinceUI = 1;
    if (restart) {
      launched = false;
      mode.restart();
      setView('chase');
      setPaused(false);
    }
  }

  let audio=new EngineAudio(currentVehicle);
  const volume=byId<HTMLInputElement>('engine-volume');
  try{const saved=localStorage.getItem('apex.engine-volume');if(saved!==null)volume.value=saved;}catch{}
  audio.volume=Number(volume.value);
  volume.addEventListener('input',()=>{
    audio.volume=Number(volume.value);
    try{localStorage.setItem('apex.engine-volume',volume.value);}catch{}
  });
  const armsField=byId<HTMLInputElement>('driver-arms');
  const tractionField=byId<HTMLInputElement>('traction-setting');
  const absField=byId<HTMLInputElement>('abs-setting');
  const notifyField=byId<HTMLInputElement>('control-notifications');
  const shortcutField=byId<HTMLInputElement>('shortcut-visibility');
  const notification=byId('control-notification');
  const strip=byId('shortcut-strip');
  const shortcutButtons=new Map<VehicleShortcut,HTMLButtonElement>();
  let notificationTimer:number|undefined;

  function readPreference(id:string,fallback:boolean) {
    try { const value=localStorage.getItem(id);return value===null?fallback:value==='true'; }
    catch { return fallback; }
  }
  function writePreference(id:string,value:boolean){
    try { localStorage.setItem(id,String(value)); } catch {}
  }
  const armsKey=()=> 'apex.driver-arms.'+currentVehicle;
  function restoreArms(){
    visual.driver.visible=readPreference(armsKey(),currentVehicle==='f40');
    armsField.checked=visual.driver.visible;
  }
  restoreArms();
  notifyField.checked=readPreference('apex.control-notifications',true);
  shortcutField.checked=readPreference('apex.shortcut-visibility',true);
  strip.hidden=!shortcutField.checked;
  notifyField.addEventListener('change',()=>{
    writePreference('apex.control-notifications',notifyField.checked);
    if(!notifyField.checked)notification.hidden=true;
  });
  shortcutField.addEventListener('change',()=>{
    writePreference('apex.shortcut-visibility',shortcutField.checked);
    strip.hidden=!shortcutField.checked;
  });
  const onOff=(enabled:boolean)=>enabled?'ON':'OFF';
  const gearText=(gear:number)=>gear===-1?'R':gear===0?'N':String(gear);
  function notify(text:string){
    if(!notifyField.checked)return;
    setText(notification,text);
    notification.hidden=false;
    window.clearTimeout(notificationTimer);
    notificationTimer=window.setTimeout(()=>{notification.hidden=true;},1550);
  }
  function controlState(action:VehicleShortcut):{text:string;active?:boolean}{
    switch(action){
      case 'transmission': return {text:car.automatic?'AUTO':'MANUAL',active:!car.automatic};
      case 'shift-down': return {text:'↓ Shift'};
      case 'shift-up': return {text:'↑ Shift'};
      case 'traction': return {text:'TC '+onOff(car.tractionControl),active:car.tractionControl};
      case 'abs': return {text:'ABS '+onOff(car.absEnabled),active:car.absEnabled};
      case 'light': return {text:'Lights '+onOff(car.lights),active:car.lights};
      case 'wiper': return {text:'Wiper '+car.wiper.mode,active:car.wiper.mode!=='OFF'};
      case 'ignition': return {text:car.ignition==='START'?'Starting':car.running?'Engine ON':'Ignition',active:car.running};
      case 'arms': return {text:'Arms '+onOff(visual.driver.visible),active:visual.driver.visible};
      case 'popup': return {text:(currentVehicle==='f40'?'Pop-ups ':'Aux ')+onOff(visual.popups.requested),active:visual.popups.requested};
      case 'left': return {text:'Left '+onOff(car.turn===-1||car.turn===2)};
      case 'right': return {text:'Right '+onOff(car.turn===1||car.turn===2)};
      case 'hazard': return {text:'Hazards '+onOff(car.turn===2)};
      case 'parking': return {text:'Parking '+onOff(car.parkingBrake)};
    }
  }
  function supportsShortcut(action:VehicleShortcut){
    if(action==='abs')return Boolean(car.spec.awd);
    if(action==='parking')return visual.hitTargets.some(target=>target.userData.action==='parking');
    return true;
  }
  function syncControlPanel(){
    for(const [action,button] of shortcutButtons){
      const state=controlState(action),key=shortcutLabel(action);
      setText(button.firstElementChild as HTMLElement,key);
      setText(button.lastElementChild as HTMLElement,state.text);
      if(state.active!==undefined)button.setAttribute('aria-pressed',String(state.active));
      button.hidden=!supportsShortcut(action)||((action==='shift-up'||action==='shift-down')&&car.automatic);
      const accessibleLabel=vehicleShortcuts[action][1]+' · '+key+(state.active===undefined?'':' · '+state.text);
      if(button.getAttribute('aria-label')!==accessibleLabel)button.setAttribute('aria-label',accessibleLabel);
    }
    setText(byId('ignition-shortcut'),shortcutLabel('ignition'));
    tractionField.checked=car.tractionControl;
    absField.checked=car.absEnabled;
    armsField.checked=visual.driver.visible;
    const requested=car.pendingManualGear;
    const gearMode=requested===null?(car.automatic?'AUTO':'MAN'):'SHIFT → '+gearText(requested);
    setText(labels['gear-mode'],gearMode);
  }
  function applySwitch(action:ControlAction,back=false){
    audio.unlock();
    if(action==='shift')action=back?'shift-down':'shift-up';
    if(action==='transmission'&&car.speed>.6){
      notify('Stop the vehicle to change transmission mode');
      transmission.value=car.automatic?'auto':'manual';
      return;
    }
    if(action!=='arms'&&action!=='abs'&&action!=='shift-up'&&action!=='shift-down')visual.animateControl?.(action);
    let message='';
    switch(action){
      case 'shift-up':
      case 'shift-down': {
        const result=car.spec.transmission&&!car.automatic&&car.running&&car.isShifting?'busy':car.shift(action==='shift-up'?1:-1);
        const reasons={
          automatic:'Switch to manual to select gears',engine:'Start the engine before shifting',
          direction:'Stop before changing driving direction',rpm:'Downshift blocked by engine speed',
          limit:action==='shift-up'?'Already in the highest gear':'Already in reverse',busy:'Shift in progress',
        };
        if(result==='accepted'){
          visual.animateControl?.(action);
          audio.shiftCue(car.gear,view==='cockpit');
        }
        message=result==='accepted'?(car.pendingManualGear===null?'Gear ':'Shift requested → ')+gearText(car.gear):reasons[result];
        break;
      }
      case 'transmission':
        car.toggleTransmission();
        transmission.value=car.automatic?'auto':'manual';
        message=car.automatic?'Automatic transmission':'Manual transmission';
        break;
      case 'arms':
        visual.driver.visible=!visual.driver.visible;
        writePreference(armsKey(),visual.driver.visible);
        message=visual.driver.visible?'Driver arms shown':'Driver arms hidden';
        break;
      case 'abs':
        if(!car.spec.awd)return;
        car.absEnabled=!car.absEnabled;
        message='ABS '+onOff(car.absEnabled);
        break;
      case 'traction':
        car.tractionControl=!car.tractionControl;
        message='Traction control '+onOff(car.tractionControl);
        break;
      case 'light':
        car.lights=!car.lights;
        message='Headlights '+onOff(car.lights);
        break;
      case 'popup':
        visual.popups.requested=!visual.popups.requested;
        if(currentVehicle==='f40')audio.lampMotor(visual.popups.requested,camera.position.distanceTo(visual.group.position));
        message=(currentVehicle==='f40'?'Pop-up lamps ':'Auxiliary lamps ')+onOff(visual.popups.requested);
        break;
      case 'wiper':
        car.wiper.cycle();
        message='Wipers '+car.wiper.mode;
        break;
      case 'ignition':
        car.setIgnition();
        if (!launched&&car.ignition==='START'){launched=true;setView('cockpit');}
        message=car.ignition==='START'?'Starting engine':'Engine stopped';
        break;
      case 'key':car.operateKey(back);break;
      case 'parking':
        car.parkingBrake=!car.parkingBrake;
        message='Parking brake '+onOff(car.parkingBrake);
        break;
      case 'assist':{
        const modes=Object.keys(drivingAssists) as AssistMode[];
        setAssist(modes[(modes.indexOf(car.assistMode)+1)%modes.length]);
        break;
      }
      case 'dial':
        dialLighting.value=String(Number(dialLighting.value)<.35?.55:Number(dialLighting.value)<.7?.90:.15);
        dialLighting.dispatchEvent(new Event('input'));
        break;
      case 'left':
      case 'right':
      case 'hazard':{
        const direction=action==='left'?-1:action==='right'?1:2;
        car.turn=car.turn===direction?0:direction;
        message=vehicleShortcuts[action][1]+' '+onOff(car.turn===direction);
        break;
      }
    }
    if(message)notify(message);
    syncControlPanel();
    sinceUI=1;
    frameCap=Math.max(frameCap,4);
  }
  for(const [field,action,value] of [
    [armsField,'arms',()=>visual.driver.visible],
    [tractionField,'traction',()=>car.tractionControl],
    [absField,'abs',()=>car.absEnabled],
  ] as const){
    field.addEventListener('change',()=>{if(field.checked!==value())applySwitch(action);});
  }
  for(const action of Object.keys(vehicleShortcuts) as VehicleShortcut[]){
    if(['left','right','hazard','parking'].includes(action))continue;
    const button=document.createElement('button');
    button.type='button';
    button.dataset.shortcut=action;
    button.append(document.createElement('kbd'),document.createElement('span'));
    button.addEventListener('click',()=>{
      if(paused||overlayOpen())return;
      applySwitch(action);
      stage.focus({preventScroll:true});
    });
    shortcutButtons.set(action,button);
    byId('vehicle-keys').append(button);
  }

  function overlayOpen() { return settings.open || controls.open || help.active; }

  function showDialog(dialog: HTMLDialogElement) {
    keys.clear();
    looking = false;
    byId<HTMLSelectElement>('weather').disabled=!inGarage;
    transmission.value = car.automatic ? 'auto' : 'manual';
    transmission.disabled = car.speed > .6;
    byId('assist-row').hidden=!car.spec.awd;
    byId('abs-row').hidden=!car.spec.awd;
    byId('abs-key').closest('label')!.toggleAttribute('hidden',!car.spec.awd);
    byId('parking-key').closest('label')!.toggleAttribute('hidden',!supportsShortcut('parking'));
    byId('controls-reference').textContent=controlReference(car,visual);
    syncControlPanel();
    dialog.showModal();
  }

  const timerPanel=byId('lap-panel'),timerDetails=byId('lap-details'),summary=byId('lap-summary');
  const timingVisible=byId<HTMLInputElement>('show-timing');
  try{timingVisible.checked=localStorage.getItem('apex.timing')!=='hidden';}catch{}
  timerPanel.hidden=!timingVisible.checked;
  timingVisible.addEventListener('change',()=>{timerPanel.hidden=!timingVisible.checked;try{localStorage.setItem('apex.timing',timerPanel.hidden?'hidden':'shown');}catch{}});
  summary.addEventListener('click',()=>{timerDetails.hidden=!timerDetails.hidden;summary.setAttribute('aria-expanded',String(!timerDetails.hidden));sinceUI=1;stage.focus({preventScroll:true});});
  byId('reset-timer').addEventListener('click',()=>{laps.reset();recorder.clear();reference=null;latestReplay=null;loadGeneration++;void saveReplay(lapKey(currentVehicle,weather),null);saveRecords(currentVehicle,weather,laps);sinceUI=1;stage.focus({preventScroll:true});});
  const timerFields=Object.fromEntries(['state','current','count','progress','last','best','theo','history'].map(k=>[k,byId('lap-'+k)]));
  const sectorBanner=byId('sector-banner');
  const sectorCells=[0,1,2].map(i=>{
    const el=timerPanel.querySelector<HTMLElement>(`.sector-cell[data-sector="${i}"]`)!;
    return {
      el,
      tag:el.querySelector<HTMLElement>('.sector-tag')!,
      time:el.querySelector<HTMLElement>('.sector-time')!,
      delta:el.querySelector<HTMLElement>('.sector-delta')!,
    };
  });
  const bestSectorFields=[1,2,3].map(n=>byId('best-s'+n));
  const bestLapSectorFields=[1,2,3].map(n=>byId('bestlap-s'+n));
  const sectorTags:Record<SectorRating|'active',string>={
    pending:'',baseline:'SET',active:'●',purple:'PB',green:'▲',equal:'=',yellow:'▼',invalid:'×',
  };
  let historyShown='';
  function updateLaps(){
    if(timerPanel.hidden)return;
    const signalText=gantry.signal.phase==='countdown'?gantry.signal.count+' / 5 red lamps':gantry.signal.phase==='go'?'Lights out':'';
    setText(byId('start-light-state'),signalText);
    (byId('test-start-lights') as HTMLButtonElement).disabled=paused||gantry.signal.phase==='countdown';
    if(timerPanel.dataset.status!==laps.status)timerPanel.dataset.status=laps.status;
    setText(timerFields.state,laps.status==='running'?'Lap '+(laps.count+1):laps.status==='invalid'?laps.reason:'Cross start line');
    setText(timerFields.current,lapTime(laps.current));
    const delta=reference&&laps.current!==null?laps.current-referenceTime(reference,laps.progress):null;
    const liveDelta=byId('live-delta');
    setText(liveDelta,delta===null?'Δ —':'Δ '+(delta>=0?'+':'')+delta.toFixed(3)+' s');
    liveDelta.dataset.gain=delta===null?'neutral':delta<0?'gain':'loss';
    const display=laps.sectorDisplay();
    const usesBestSectorRef=display.refKinds.some(k=>k==='bestSector');
    let bannerText='',bannerKind='';
    if(display.mode==='last-lap'){
      bannerKind='last-lap';
      bannerText='LAST LAP'+(display.lap!==null?' · L'+display.lap:'')+(usesBestSectorRef?' · REF BEST SEC':'');
    }else if(display.mode==='invalid'){
      bannerKind='invalid';
      bannerText=laps.status==='running'&&display.reason
        ?'LAST LAP INVALID · '+display.reason
        :'INVALID · NOT RECORDED';
    }else if(usesBestSectorRef){
      bannerKind='ref';
      bannerText='DELTA VS BEST SEC';
    }
    sectorBanner.hidden=!bannerText;
    if(bannerText){
      if(sectorBanner.dataset.kind!==bannerKind)sectorBanner.dataset.kind=bannerKind;
      setText(sectorBanner,bannerText);
    }
    for(let i=0;i<3;i++){
      const cell=sectorCells[i];
      const isActive=display.mode==='current'&&display.activeSector===i&&display.sectors[i]===null;
      const state:SectorRating|'active'=isActive?'active':display.ratings[i];
      if(cell.el.dataset.state!==state)cell.el.dataset.state=state;
      setText(cell.tag,sectorTags[state]);
      const value=isActive?display.currentSectorTime:display.sectors[i];
      setText(cell.time,sectorTime(value));
      setText(cell.delta,isActive||display.mode==='invalid'?'':sectorDelta(display.deltas[i]));
    }
    if(timerDetails.hidden)return;
    setText(timerFields.count,String(laps.count));setText(timerFields.progress,Math.floor(laps.progress*100)+'%');
    setText(timerFields.last,lapTime(laps.last));setText(timerFields.best,lapTime(laps.best));
    setText(timerFields.theo,lapTime(laps.theoreticalBest));
    for(let i=0;i<3;i++){
      setText(bestSectorFields[i],sectorTime(laps.bestSectors[i]));
      setText(bestLapSectorFields[i],sectorTime(laps.bestLapSectors?laps.bestLapSectors[i]:null));
    }
    const history=laps.history.map(l=>'Lap '+l.lap+'   '+lapTime(l.seconds)+(l.seconds===laps.best?'   BEST':'')).join('\n');
    if(history!==historyShown){historyShown=history;timerFields.history.replaceChildren(...(history?history.split('\n'):[]).map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));}
  }
  function updateUI() {
    const debug=byId('debug-panel');
    if(!debug.hidden){
      const contacts=car.spec.wheels.map((_,i)=>car.controller.wheelIsInContact(i)?'●':'○').join(' ');
      const loads=car.spec.wheels.map((_,i)=>((car.controller.wheelSuspensionForce(i)??0)/1000).toFixed(1)).join(' / ');
      setText(debug,`VEHICLE TELEMETRY
${(car.speed*3.6).toFixed(1)} km/h   ${Math.round(car.rpm)} rpm
Front steer  ${(car.wheelState[0].steer*180/Math.PI).toFixed(1)}° / ${(car.wheelState[1].steer*180/Math.PI).toFixed(1)}°
Yaw rate     ${(car.body.angvel().y*180/Math.PI).toFixed(1)}°/s
FL FR RL RR  ${contacts}
Load kN      ${loads}
Fuel         ${car.fuelLitres.toFixed(2)} L
Input        ${driverInput().steer.toFixed(2)}
Radius v/ω   ${Math.abs(car.body.angvel().y)>.02?(car.speed/Math.abs(car.body.angvel().y)).toFixed(1)+' m':'—'}
Torque F/R   ${Math.round(car.deliveredFrontShare*100)} / ${Math.round((1-car.deliveredFrontShare)*100)} %
TC / ABS     ${car.tcActive} / ${car.absActive}
${car.tireTelemetry.map((w,i)=>{const t=car.tireStates[i];return ['FL','FR','RL','RR'][i]+' '+w.surface+' '+(w.contact?'contact':'air')+' '+t.temperature.toFixed(0)+'°C '+(100*t.wear).toFixed(2)+'% wear\n  α '+(w.slipAngle*180/Math.PI).toFixed(1)+'°  κ~ '+(t.longitudinalSlip*100).toFixed(1)+'%  mix '+t.combinedSlip.toFixed(2)+'  grip '+t.grip.toFixed(2)+'  patch~ '+(t.patchArea*10000).toFixed(0)+' cm²';}).join('\n')}\nEstimated slip, patch, heat and wear.`);
    }
    const located = mode.update(car);
    updateLaps();
    const progress=laps.progress;
    setText(labels.sector, located.name);
    setText(labels.distance, `${(car.travelled / 1000).toFixed(2)} KM DRIVEN · ${Math.floor(progress*100)}% CIRCUIT`);
    setText(labels.speed, String(Math.round(car.speed * 3.6)));
    setText(labels.rpm, String(Math.round(car.rpm)));
    setText(labels.gear,gearText(car.indicatedGear));
    syncControlPanel();
    setText(labels['ignition-text'], car.running ? 'Stop engine' : 'Start engine');
    ignition.setAttribute('aria-label',car.running?'Stop engine':'Start engine');
    ignition.classList.toggle('engaged', car.running);
    ignition.setAttribute('aria-pressed', String(car.running));
    setText(status, car.running ? 'ENGINE RUNNING' : car.ignition==='OUT' ? 'KEY REMOVED' : 'IGNITION '+car.ignition);
    engineDot.classList.toggle('on', car.running);
    const signal = car.blink ? (car.turn === -1 ? '◀' : car.turn === 1 ? '▶' : car.turn === 2 ? '◀ ▶' : '') : '';
    setText(labels.signal, [car.lights ? 'LAMPS' : '', signal, car.wiper.mode==='OFF'?'':'WIPER '+car.wiper.mode].filter(Boolean).join(' · '));
    labels.tach.style.transform = `scaleX(${Math.min(1, car.rpm / car.spec.redline)})`;
    map(car.current.position.x, car.current.position.z, car.direction);
  }

  const forward = new T.Vector3(), target = new T.Vector3(), desired = new T.Vector3();
  const flat = new T.Quaternion(), aim = new T.Quaternion();
  const pitch = new T.Quaternion(), yaw = new T.Quaternion();
  const yAxis = new T.Vector3(0,1,0), xAxis = new T.Vector3(1,0,0);
  const helper = new T.Object3D();
  const headMotion=byId<HTMLInputElement>('head-motion');
  try{const saved=localStorage.getItem('apex.head-motion');if(saved!==null)headMotion.value=saved;}catch{}
  headMotion.addEventListener('input',()=>{try{localStorage.setItem('apex.head-motion',headMotion.value);}catch{}});
  const headRotation=new T.Quaternion();
  const chaseSetting=byId<HTMLSelectElement>('chase-camera');
  try{if(localStorage.getItem('apex.chase-camera')==='standard')chaseSetting.value='standard';}catch{}
  chaseSetting.addEventListener('change',()=>{
    if(view==='chase'){snapView=true;frameCap=4;}
    try{localStorage.setItem('apex.chase-camera',chaseSetting.value);}catch{}
  });

  function cameraPose(dt: number) {
    const { position, quaternion } = visual.group;
    if(view==='chase'){
      chaseCamera.update(camera,position,quaternion,car,dt,chaseSetting.value as ChasePreset,snapView);
    }else{
      forward.set(0,0,-1).applyQuaternion(quaternion);
      flat.setFromAxisAngle(yAxis,Math.atan2(-forward.x,-forward.z));
      let fov=47;
      if(view==='orbit'){
        const planar=orbitDistance*Math.cos(orbitPitch);
        desired.set(Math.sin(orbitYaw)*planar,.34+orbitDistance*Math.sin(orbitPitch),-Math.cos(orbitYaw)*planar).applyQuaternion(flat).add(position);
        target.set(0,.30,0).add(position);
        helper.position.copy(desired);helper.lookAt(target);
        aim.copy(helper.quaternion).multiply(new T.Quaternion(0,1,0,0));
      }else{
        const local=view==='cockpit'?visual.eye:visual.hood;
        desired.copy(local);
        if(view==='cockpit'&&gearLook){desired.x+=.066;desired.y+=.015;desired.z-=.041;}
        desired.applyQuaternion(quaternion).add(position);
        yaw.setFromAxisAngle(yAxis,view==='cockpit'?lookYaw:0);
        pitch.setFromAxisAngle(xAxis,view==='cockpit'?lookPitch:-.035);
        // Horizon stabilisation attenuates pitch and roll while the eye stays on the seat.
        headRotation.copy(flat).slerp(quaternion,view==='cockpit'?Number(headMotion.value):1);
        aim.copy(headRotation).multiply(yaw).multiply(pitch);
        fov=view==='cockpit'?67:64;
      }
      camera.position.copy(desired);
      camera.quaternion.copy(aim);
      if(Math.abs(fov-camera.fov)>.005){
        camera.fov=fov;
        camera.updateProjectionMatrix();
      }
    }
    snapView = false;
    skydome.position.copy(camera.position);updateVegetation(camera.position,quality==='performance'?.64:quality==='ultra'?1.25:1);

    const texel=2*sun.shadow.camera.right/sun.shadow.mapSize.x;
    shadowAnchor.copy(position);
    const lx=position.dot(lightX),ly=position.dot(lightY);
    shadowAnchor.addScaledVector(lightX,Math.round(lx/texel)*texel-lx).addScaledVector(lightY,Math.round(ly/texel)*texel-ly);
    sun.target.position.copy(shadowAnchor);sun.position.copy(shadowAnchor).addScaledVector(lightDir,110);

  }

  let testDriver: (()=>DriverInput) | undefined;
  function driverInput(): DriverInput {
    if(import.meta.env.DEV && testDriver)return testDriver();
    const pads=navigator.getGamepads?.()??[];
    const pad=Array.from(pads).find(p=>p?.connected&&p.mapping==='standard');
    const deadzone=(value:number)=>Math.abs(value)<.1?0:Math.sign(value)*(Math.abs(value)-.1)/.9;
    return {
      throttle: Math.max(pad?.buttons[7]?.value??0,Number(keys.has('KeyW') || keys.has('ArrowUp'))),
      brake: Math.max(pad?.buttons[6]?.value??0,Number(keys.has('KeyS') || keys.has('ArrowDown'))),
      steer: Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')) || deadzone(pad?.axes[0]??0),
      handbrake: keys.has('Space')||Boolean(pad?.buttons[0]?.pressed),
    };
  }

  function frame(now: number) {
    requestAnimationFrame(frame);
    const elapsed = Math.max(0,(now - clock) / 1000);
    const dt = Math.min(elapsed, .075);
    clock = now;
    if(inGarage){
      accumulator+=Math.min(dt,.03);
      if(!overlayOpen()&&!switching&&(frameCap||car.running||car.ignition==='START')){
        while(accumulator>=stepTime){
          if(car.running||car.ignition==='START')car.update(noInput);
          visual.popups.step(stepTime);accumulator-=stepTime;
        }
      }else accumulator=0;
      audio.update(car,camera,true,!overlayOpen()&&!switching&&!document.hidden&&document.hasFocus());
      if(frameCap>0||car.running||car.ignition==='START'){
        frameCap=Math.max(0,frameCap-1);
        visual.sync(car,1);
        showroom.render(renderer,visual,car,width,height);
      }
      help.update();return;
    }
    const active = !paused && !overlayOpen();
    if (active) {
      const input = driverInput();
      accumulator += dt;
      while (accumulator >= stepTime) {
        driveStep(input);
        accumulator -= stepTime;
      }
    }
    audio.update(car,camera,view==='cockpit',active&&!document.hidden&&document.hasFocus());
    if (active || frameCap > 0 || presentation!==null) {
      if (frameCap > 0) frameCap--;
      const alpha=active ? Math.min(1,accumulator/stepTime) : 1;
      marks.flush(now/1000);
      gantry.sync();
      if(presentation==='replay'&&playingLap){
        if(replayPlaying)replayTime=Math.min(playingLap.seconds,replayTime+dt*Number(byId<HTMLSelectElement>('replay-rate').value));
        if(replayTime>=playingLap.seconds)replayPlaying=false;
        const slider=byId<HTMLInputElement>('replay-time');slider.value=String(replayTime);
        setText(byId('replay-clock'),lapTime(replayTime));
        setText(byId('replay-play'),replayPlaying?'Pause':'Play');
        replayFrame(playingLap,replayTime,replayPose);
        replayPosition.set(replayPose[2],replayPose[3],replayPose[4]);
        replayRotation.set(replayPose[5],replayPose[6],replayPose[7],replayPose[8]);
        // Render a snapshot through the existing visual code. The real rigid body
        // and its fixed-step simulation stay paused throughout replay.
        const pose={position:replayPosition,rotation:replayRotation};
        const snapshot=Object.create(car) as Vehicle;
        const wheelState=car.wheelState.map((_,i)=>({length:replayPose[9+3*i],previousLength:replayPose[9+3*i],steer:replayPose[10+3*i],previousSteer:replayPose[10+3*i],spin:replayPose[11+3*i],previousSpin:replayPose[11+3*i]}));
        Object.defineProperties(snapshot,{current:{value:pose},previous:{value:pose},wheelState:{value:wheelState},speed:{value:replayPose[21]},rpm:{value:replayPose[22]},gear:{value:Math.round(replayPose[23])},indicatedGear:{value:Math.round(replayPose[23])}});
        visual.sync(snapshot,1);
        snapView=true;
      }else visual.sync(car,alpha);
      groundContact.update(visual.group,alpha);
      vegetationTime.value+=active?dt:0;
      cameraPose(dt);
      if(presentation==='replay'&&replayTrackside){
        const station=stations[nearestStation(replayPosition.x,replayPosition.z).index];
        camera.position.copy(station.p).addScaledVector(station.right,10).addScaledVector(station.forward,14);camera.position.y+=3.5;
        camera.lookAt(replayPosition);camera.fov=43;camera.updateProjectionMatrix();skydome.position.copy(camera.position);
      }
      ghost.show(ghostEnabled&&!presentation?reference:null,laps.current,car);
      if(presentation==='photo'){camera.fov=Number(byId<HTMLInputElement>('photo-fov').value);camera.updateProjectionMatrix();}
      rainEffects.update(camera,car,weatherPresets[weather].rain,active?dt:0,view==='cockpit'&&Math.abs(lookYaw)<.35&&lookPitch>-.42,quality==='performance'?.35:1);
      if(view==='cockpit')visual.mirrors.update(renderer,scene,visual.group,now);
      renderer.shadowMap.autoUpdate=(view==='cockpit'&&!car.spec.awd)||now>=shadowRefresh;
      if(renderer.shadowMap.autoUpdate)shadowRefresh=now+(quality==='high'?0:1000/(car.spec.awd?20:30));
      renderer.render(scene, camera);
      drawFrames++;help.update();
    }
    sinceUI += dt;
    if (sinceUI > .075) { updateUI(); sinceUI = 0; }

    if (active && elapsed > 0) {
      fpsWindow += elapsed;
      frames++;
      if (import.meta.env.DEV && samples.length < 3600) samples.push(elapsed * 1000);
      if (fpsWindow >= 1) {
        setText(labels.fps, `${Math.round(frames / fpsWindow)} FPS`);
        frames = 0; fpsWindow = 0;
      }
    }
  }

  const bindings=installBindings(byId('binding-fields'),syncControlPanel);
  window.addEventListener('keydown', (event) => {
    if (overlayOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLButtonElement && (event.code === 'Space' || event.code === 'Enter')) return;
    const key = event.code;
    if(inGarage){
      if(!event.repeat&&selecting&&!switching&&(key==='ArrowLeft'||key==='ArrowRight')){
        event.preventDefault();void cycleVehicle(key==='ArrowLeft'?-1:1);
      }
      return;
    }
    if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Escape'].includes(key)) event.preventDefault();
    if (!paused) keys.add(key);
    if (event.repeat) {if(bindings.actionFor(key))event.preventDefault();return;}
    if (key === 'F2') {event.preventDefault(); byId('debug-panel').hidden = !byId('debug-panel').hidden; sinceUI=1;}
    if(key==='Escape'&&presentation){closePresentation();return;}
    if (key === 'Escape') setPaused(!paused);
    if (paused) return;
    const action=bindings.actionFor(key);
    if(action&&supportsShortcut(action)){
      event.preventDefault();
      applySwitch(action);
      return;
    }
    switch (key) {
      case 'KeyC': setView(views[(views.indexOf(view)+1) % views.length]); break;
      case 'KeyO': setView(view==='orbit'?'chase':'orbit'); break;
      case 'KeyG':
        if(view!=='cockpit')setView('cockpit');
        gearLook=!gearLook;
        lookYaw=gearLook?-.58:0;lookPitch=gearLook?-.69:-.195;
        break;
      case 'KeyV': lookYaw = 0; lookPitch = -.195;gearLook=false; break;
      case 'KeyR': reset(); break;
    }
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => { keys.clear(); looking = false; canvas.style.cursor = ''; });
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  function clickTarget(clientX: number, clientY: number) {
    const rect = canvas.getBoundingClientRect();
    const coords = new T.Vector2((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
    return visual.hit(camera, coords);
  }
  canvas.addEventListener('pointerdown', (event) => {
    stage.focus({ preventScroll: true });
    if(inGarage){
      if(!switching&&(!overlayOpen()||help.active)&&event.button===0){looking=true;canvas.setPointerCapture(event.pointerId);canvas.style.cursor='grabbing';}
      return;
    }
    if ((paused || overlayOpen())&&!help.active&&presentation!=='photo' || (view !== 'cockpit'&&view!=='orbit')) return;
    if (event.button === 2||(view==='orbit'&&event.button===0)) {
      looking = true;
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor = 'grabbing';
    }
    if (!help.active&&view==='cockpit'&&event.button === 0 && !looking) {
      const action = clickTarget(event.clientX,event.clientY);
      if (action) applySwitch(action,event.shiftKey);
    }
  });
  canvas.addEventListener('pointermove', (event) => {
    if((paused||overlayOpen())&&!help.active&&presentation!=='photo')return;
    if(inGarage){if(looking){if(help.active)showroom.guideLook(event.movementX,event.movementY);else showroom.orbit(event.movementX,event.movementY);frameCap=2;}return;}
    if(view==='orbit'){
      if(looking&&(event.buttons&3)){
        orbitYaw=T.MathUtils.euclideanModulo(orbitYaw-event.movementX*.008,Math.PI*2);
        orbitPitch=T.MathUtils.clamp(orbitPitch+event.movementY*.006,.045,1.10);frameCap=2;
      }
      return;
    }
    if(view!=='cockpit')return;
    if (looking && !(event.buttons & 2)) looking = false;
    if (looking) {
      gearLook=false;
      lookYaw = T.MathUtils.clamp(lookYaw - event.movementX * .0035 * sensitivity, -1.37, 1.37);
      lookPitch = T.MathUtils.clamp(lookPitch - event.movementY * .0035 * sensitivity, -1.12, .42);
      if(help.active)frameCap=2;
    } else {
      const action=clickTarget(event.clientX,event.clientY);
      canvas.style.cursor=action?'pointer':'';
      canvas.title=action?cockpitHint(car,visual,action):'';help.hover(action);

    }
  });
  canvas.addEventListener('pointerleave',()=>{help.hover(undefined);canvas.title='';});
  canvas.addEventListener('wheel',event=>{
    if(inGarage&&!overlayOpen()){event.preventDefault();showroom.zoom(event.deltaY);frameCap=2;return;}
    if(view!=='orbit'||overlayOpen())return;
    event.preventDefault();
    orbitDistance=T.MathUtils.clamp(orbitDistance*Math.exp(event.deltaY*.0014),3.55,9);
    frameCap=2;
  },{passive:false});
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    canvas.addEventListener(type, () => { looking = false; canvas.style.cursor = ''; });
  }

  byId('test-start-lights').addEventListener('click',()=>{
    if(!paused)gantry.signal.begin();
    sinceUI=1;
    stage.focus({preventScroll:true});
  });
  ignition.addEventListener('click', () => { if (!paused) applySwitch('ignition'); stage.focus({ preventScroll: true }); });
  for (const button of viewButtons) button.addEventListener('click', () => { setView(button.dataset.camera as View); stage.focus({ preventScroll: true }); });
  byId('pause').addEventListener('click', () => setPaused(!paused));
  byId('resume').addEventListener('click', () => setPaused(false));
  function openPresentation(mode:'photo'|'replay'){
    if(!paused||inGarage||presentation)return;
    if(mode==='replay'){
      playingLap=latestReplay??reference;
      if(!playingLap){notify('Complete a valid lap to unlock replay');return;}
      replayTime=0;replayPlaying=true;replayTrackside=false;byId<HTMLSelectElement>('replay-camera').value='chase';
      byId<HTMLInputElement>('replay-time').max=String(playingLap.seconds);
    }
    presentation=mode;presentationView=view;
    setView(mode==='photo'?'orbit':'chase');
    byId('pause-layer').hidden=true;
    byId('photo-tools').hidden=mode!=='photo';byId('replay-tools').hidden=mode!=='replay';
    stage.classList.add('hud-hidden');stage.dataset.presentation=mode;
    frameCap=4;
  }
  function closePresentation(){
    if(!presentation)return;
    presentation=null;playingLap=null;replayPlaying=false;
    byId('photo-tools').hidden=true;byId('replay-tools').hidden=true;
    delete stage.dataset.presentation;
    renderer.toneMappingExposure=1.035;
    stage.classList.toggle('hud-hidden',byId<HTMLInputElement>('hide-hud').checked);
    setView(presentationView);setPaused(true);frameCap=4;
  }
  byId('photo-mode').addEventListener('click',()=>openPresentation('photo'));
  byId('replay-mode').addEventListener('click',()=>openPresentation('replay'));
  for(const button of document.querySelectorAll('[data-close-presentation]'))button.addEventListener('click',closePresentation);
  byId('photo-exposure').addEventListener('input',()=>{renderer.toneMappingExposure=Number(byId<HTMLInputElement>('photo-exposure').value);});
  byId('photo-save').addEventListener('click',()=>{
    if(presentation!=='photo')return;
    renderer.render(scene,camera);
    renderer.domElement.toBlob(blob=>{
      if(!blob)return;
      const link=document.createElement('a'),url=URL.createObjectURL(blob);
      link.href=url;link.download='apex-drive-photo.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
  });
  byId('replay-play').addEventListener('click',()=>{if(playingLap){if(replayTime>=playingLap.seconds)replayTime=0;replayPlaying=!replayPlaying;}});
  byId('replay-time').addEventListener('input',()=>{replayTime=Number(byId<HTMLInputElement>('replay-time').value);replayPlaying=false;});
  byId('replay-camera').addEventListener('change',()=>{const choice=byId<HTMLSelectElement>('replay-camera').value;replayTrackside=choice==='trackside';setView(replayTrackside?'chase':choice as View);});
  byId('restart').addEventListener('click', () => reset(true));
  byId('settings').addEventListener('click', () => showDialog(settings));
  byId('controls').addEventListener('click', () => showDialog(controls));
  for (const dialog of [settings, controls]) dialog.addEventListener('close', () => {
    accumulator = 0; frameCap = 6;
    if (!paused) stage.focus({ preventScroll: true });
  });
  const weatherField=byId<HTMLSelectElement>('weather');
  weatherField.value=weather;
  weatherField.addEventListener('change',()=>{
    const next=weatherField.value;
    if(!inGarage||!isWeather(next)){weatherField.value=weather;return;}
    weather=next;try{localStorage.setItem('apex.weather',weather);}catch{}
    laps=loadRecords(currentVehicle,weather);historyShown='';syncWeather();void refreshReference();
    sinceUI=1;frameCap=4;
  });
  const ghostField=byId<HTMLInputElement>('ghost-enabled');
  ghostField.checked=ghostEnabled;
  ghostField.addEventListener('change',()=>{ghostEnabled=ghostField.checked;writePreference('apex.ghost',ghostEnabled);frameCap=4;});
  const hudField=byId<HTMLInputElement>('hide-hud');
  hudField.checked=readPreference('apex.hide-hud',false);
  function updateHud(){stage.classList.toggle('hud-hidden',hudField.checked);writePreference('apex.hide-hud',hudField.checked);}
  updateHud();hudField.addEventListener('change',updateHud);
  byId('fullscreen').addEventListener('click',()=>{if(document.fullscreenElement)void document.exitFullscreen();else void shell.requestFullscreen?.().catch(()=>notify('Fullscreen unavailable'));});
  qualityField.value = quality;
  sensitivityField.value = String(sensitivity);
  qualityField.addEventListener('change', () => applyQuality(qualityField.value as Quality));
  sensitivityField.addEventListener('input', () => {
    sensitivity = Number(sensitivityField.value);
    storeSettings(quality, sensitivity);
  });
  transmission.addEventListener('change', () => {
    if ((transmission.value === 'auto') !== car.automatic) applySwitch('transmission');
  });
  new ResizeObserver(resize).observe(stage);

  const garage=byId('garage'),carButtons=byId('garage-cars'),garageError=byId('garage-error');
  for(const id of vehicleIds){
    const button=document.createElement('button');button.type='button';button.className='quiet';button.dataset.vehicle=id;
    button.textContent=vehicles[id].name;
    button.addEventListener('click',()=>void switchVehicle(id));
    carButtons.append(button);
  }
  const busyButtons=['garage-drive','garage-prev','garage-next','garage-audio','garage-lights','garage-special']
    .map(id=>byId<HTMLButtonElement>(id));
  function updateGarage(){
    const entry=vehicles[currentVehicle];
    garage.hidden=!inGarage;
    shell.dataset.mode=inGarage?'garage':'track';
    stage.dataset.vehicle=currentVehicle;
    byId('garage-selection').hidden=!selecting;
    garage.querySelector<HTMLButtonElement>('[data-showroom=wheel]')!.hidden=!visual.studioLighting;
    byId<HTMLButtonElement>('garage-select').setAttribute('aria-expanded',String(selecting));
    for(const button of [...busyButtons,...carButtons.querySelectorAll('button')])button.disabled=switching;
    for(const button of carButtons.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.vehicle===currentVehicle));
    garage.setAttribute('aria-busy',String(switching));
    setText(byId('garage-name'),entry.name);
    setText(byId('garage-trim'),entry.trim);
    setText(byId('garage-description'),entry.description);
    setText(byId('garage-drive'),selecting?'Start Driving':'Drive');
    setText(byId('garage-special'),currentVehicle==='f40'?'Pop-up lights':'Auxiliary lights');
    setText(byId('garage-audio'),car.running||car.ignition==='START'?'Stop engine':'Preview engine');
    byId<HTMLAnchorElement>('garage-credits').href=asset(entry.credits);
    const rows=[['Engine',entry.engine],['Drivetrain',entry.traction],['Gearbox',entry.transmission],
      ['Simulated mass',entry.spec.mass.toLocaleString('en-US')+' kg'],['Simulated power',nominalPower(entry.spec)+' kW']];
    byId('garage-specs').replaceChildren(...rows.flatMap(([name,value])=>{
      const key=document.createElement('dt'),description=document.createElement('dd');
      key.textContent=name;description.textContent=value;return [key,description];
    }));
  }

  function enterGarage(){
    if(inGarage)return;
    if(presentation)closePresentation();
    inGarage=true;selecting=true;garageError.hidden=true;rainEffects.hide();
    reset(true);settle();testDriver=undefined;
    audio.dispose();audio=new EngineAudio(currentVehicle);audio.volume=Number(volume.value);
    showroom.reset();showroom.scene.add(visual.group);
    updateGarage();frameCap=8;
    byId('garage-drive').focus();
  }
  function enterTrack(){
    if(!inGarage||switching)return;
    inGarage=false;selecting=false;garageError.hidden=true;
    if(car.running||car.ignition==='START')car.setIgnition();
    scene.add(visual.group);marks.disconnect();laps.cancel();recorder.clear();
    clock=performance.now();setView('chase');setPaused(false);snapView=true;
    updateGarage();
  }
  async function switchVehicle(id:VehicleId){
    if(!inGarage||switching||id===currentVehicle)return;
    switching=true;garageError.hidden=true;updateGarage();
    let next;
    try{
      next=await vehicles[id].build();
      await next.load();
    }catch(error){
      if(next)disposeVisual(next);
      console.error(error);garageError.hidden=false;
      setText(garageError,'Could not load '+vehicles[id].name+'. The current car is still available.');
      switching=false;updateGarage();return;
    }
    saveRecords(currentVehicle,weather,laps);
    groundContact.dispose();
    car.dispose();
    ghost.dispose();disposeVisual(visual);
    audio.dispose();
    renderer.renderLists.dispose();
    currentVehicle=id;visual=next;restoreArms();
    audio=new EngineAudio(id);audio.volume=Number(volume.value);
    car=new Vehicle(world,vehicles[id].spec);restoreAssist();
    laps=loadRecords(id,weather);ghost=new GhostCar(visual);scene.add(ghost.group);syncWeather();visual.mirrors.setQuality(quality);void refreshReference();historyShown='';byId('lap-history').replaceChildren();
    groundContact=groundShadow(scene,car);
    settle();marks.clear();
    try{localStorage.setItem('apex.vehicle',id);}catch{}
    showroom.reset();showroom.scene.add(visual.group);
    switching=false;updateGarage();setDialLight();syncControlPanel();frameCap=10;
  }
  function cycleVehicle(direction:number){
    const index=vehicleIds.indexOf(currentVehicle);
    return switchVehicle(vehicleIds[(index+direction+vehicleIds.length)%vehicleIds.length]);
  }
  byId('open-garage').addEventListener('click',enterGarage);
  byId('pause-garage').addEventListener('click',enterGarage);
  byId('garage-drive').addEventListener('click',enterTrack);
  byId('garage-select').addEventListener('click',()=>{selecting=!selecting;updateGarage();});
  byId('garage-settings').addEventListener('click',()=>showDialog(settings));
  byId('garage-prev').addEventListener('click',()=>void cycleVehicle(-1));
  byId('garage-next').addEventListener('click',()=>void cycleVehicle(1));
  byId('garage-lights').addEventListener('click',()=>{car.lights=!car.lights;frameCap=2;});
  byId('garage-special').addEventListener('click',()=>{applySwitch('popup');frameCap=60;});
  byId('garage-audio').addEventListener('click',()=>{
    audio.unlock();car.setIgnition();frameCap=6;
    const playing=car.ignition==='START'||car.running;
    setText(byId('garage-audio'),playing?'Stop engine':'Preview engine');
  });
  const showroomAngles:Record<string,number>={front:0,side:-Math.PI/2,rear:Math.PI};
  for(const button of garage.querySelectorAll<HTMLButtonElement>('[data-showroom]')){
    button.addEventListener('click',()=>{
      const choice=button.dataset.showroom!;
      if(choice==='reset')showroom.reset();
      else if(choice==='cockpit')showroom.cockpit=!showroom.cockpit;
      else if(choice==='wheel')showroom.focusWheel();
      else showroom.preset(showroomAngles[choice]);
      frameCap=4;
    });
  }

  let savedGuide:{view:View;yaw:number;pitch:number;paused:boolean;garage:boolean;cockpit:boolean;gearLook:boolean}|undefined;
  const help=installHelp({
    car:()=>car,visual:()=>visual,garage:()=>inGarage,camera,guideCamera:()=>inGarage?showroom.guideView:camera,canvas,
    enter:()=>{
      savedGuide={view,yaw:lookYaw,pitch:lookPitch,paused,garage:inGarage,cockpit:showroom.cockpit,gearLook};
      keys.clear();looking=false;accumulator=0;gearLook=false;
      if(inGarage){showroom.cockpit=true;showroom.render(renderer,visual,car,width,height);}
      else {setPaused(true);byId('pause-layer').hidden=true;setView('cockpit');}
      frameCap=4;
    },
    restore:()=>{
      if(!savedGuide)return;
      lookYaw=savedGuide.yaw;lookPitch=savedGuide.pitch;gearLook=savedGuide.gearLook;
      if(savedGuide.garage){showroom.cockpit=savedGuide.cockpit;showroom.guideTarget=null;showroom.guideFree=false;}
      else {setView(savedGuide.view);setPaused(savedGuide.paused);}
      accumulator=0;clock=performance.now();frameCap=6;
    },
    focus:point=>{
      if(inGarage){showroom.guideTarget=point;showroom.guideFree=false;frameCap=4;return;}
      const local=point.clone().sub(visual.group.localToWorld(visual.eye.clone())).applyQuaternion(visual.group.quaternion.clone().invert());
      lookYaw=Math.atan2(-local.x,-local.z);lookPitch=Math.atan2(local.y,Math.hypot(local.x,local.z));
      frameCap=4;
    },
    frame:()=>{frameCap=4;},
    restoreBindings:bindings.restore,
  });
  if (diagnostic) {
    Object.assign(window, { apexDiagnostics: {
      inspect:{get laps(){return laps;},get reference(){return reference;},marks,wear,get audio(){return audio;},gantry,
        get visual(){return visual;},get car(){return car;},renderer,camera,scene,T,updateVegetation,sun,skydome,showroom},
      setTestDriver(driver:(()=>DriverInput)|undefined){testDriver=driver;},
      state: () => ({
        position: car.current.position.toArray(), direction: car.direction.toArray(),
        speed: car.speed, signedSpeed: car.signedSpeed, gear: car.gear, rpm: car.rpm,
        contacts: car.contacts, running: car.running, lights: car.lights, turn: car.turn,
        eyeError: camera.position.distanceTo(visual.group.localToWorld(visual.eye.clone())),
        forwardDot: camera.getWorldDirection(new T.Vector3()).dot(new T.Vector3(0,0,-1).applyQuaternion(visual.group.quaternion)),
        steer: car.steer, yawRate: car.body.angvel().y, fuelLitres:car.fuelLitres, parkingBrake:car.parkingBrake, tractionControl:car.tractionControl,
        wheelPose: car.wheelState.map(w=>({...w})),
        driverArms:visual.driver.visible, absEnabled:car.absEnabled, indicatedGear:car.indicatedGear,pendingGear:car.pendingManualGear,
        view, lookYaw, paused, travelled: car.travelled, drawFrames,
        carId:currentVehicle,inGarage,frontTorqueShare:car.frontTorqueShare,assist:car.assistMode,
        liveRigidBodies:world.bodies.len(),
        buffer: renderer.getDrawingBufferSize(new T.Vector2()).toArray(),
        draws: renderer.info.render.calls, triangles: renderer.info.render.triangles,
        fpsSamples: samples.slice(),
      }),
      railContact() {
        let touching = false;
        for (let i = 0; i < car.body.numColliders(); i++) {
          world.contactPairsWith(car.body.collider(i), (collider) => {
            touching ||= Math.abs(collider.friction() - .37) < .0001;
          });
        }
        return touching;
      },
      controlPoint(action: Switch) {
        const part = visual.hitTargets.find(m => m.userData.action === action);
        if (!part) return null;
        const projected = part.getWorldPosition(new T.Vector3()).project(camera);
        const rect = canvas.getBoundingClientRect();
        return { x: rect.left + (projected.x + 1) * .5 * rect.width, y: rect.top + (1 - projected.y) * .5 * rect.height };
      },
      advance(steps: number, input: DriverInput) {
        if (!paused||inGarage) throw new Error('Pause the driving session before stepping diagnostics.');
        for (let i = 0; i < steps; i++) driveStep(input);
        frameCap = 1;
      },
      stations: stations.map(s => ({ p: s.p.toArray(), right: s.right.toArray(), d: s.distance })),
    } });
  }
  applyQuality(quality);
  setView('chase');
  stage.dataset.paused = 'false';
  updateUI();
  visual.sync(car, 1);
  updateGarage();
  if(inGarage)showroom.render(renderer,visual,car,width,height);
  else {cameraPose(stepTime);renderer.render(scene, camera);}
  if(!loading.classList.contains('error'))loading.hidden = true;
  ignition.disabled = false;
  stage.dataset.ready = 'true';
  clock = performance.now();
  requestAnimationFrame(frame);
}

byId('load-retry').addEventListener('click',()=>location.reload());
start().catch((error: unknown) => {
  loading.classList.add('error');
  byId('load-retry').hidden=false;
  loading.querySelector('strong')!.textContent = 'The proving ground could not load';
  byId('load-detail').textContent = error instanceof Error ? error.message : String(error);
  console.error(error);
});
