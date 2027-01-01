// A bounded thermal and wear approximation for Rapier's raycast wheels.
// The solver does not have independent wheel angular inertia or a finite contact patch.
// Longitudinal slip is consequently a demand-based estimate, not measured tire RPM.
export type TireState = {
  temperature:number; wear:number; longitudinalSlip:number; combinedSlip:number;
  grip:number; patchArea:number;
};
export const freshTire = ():TireState => ({
  temperature:45,wear:0,longitudinalSlip:0,combinedSlip:0,grip:1,patchArea:0,
});
const clamp=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x));
export function advanceTire(state:TireState, data:{
  contact:boolean; load:number; slipAngle:number; use:number; longitudinalDemand:number;
  speed:number; wetness:number; baseGrip:number; nominalLoad:number; postPeak:number; loadSensitivity?:number;
}, dt:number){
  const {contact,load,slipAngle,use,longitudinalDemand,speed,wetness,baseGrip,nominalLoad,postPeak}=data;
  const demandRatio=contact?longitudinalDemand/Math.max(200,load*baseGrip):0;
  const slipTarget=contact&&speed>.5?Math.sign(demandRatio)*clamp(Math.abs(demandRatio)*.045+Math.max(0,Math.abs(demandRatio)-.8)*.25,0,1):0;
  state.longitudinalSlip+=(slipTarget-state.longitudinalSlip)*(1-Math.exp(-12*dt));
  state.combinedSlip=contact?Math.hypot(Math.tan(Math.min(.9,slipAngle)),state.longitudinalSlip):0;
  state.patchArea=contact?load/230000:0;
  const energy=contact?clamp(speed*load*(Math.abs(state.longitudinalSlip)+Math.sin(slipAngle))*.000025,0,4):0;
  const ambient=22-wetness*6;
  const target=ambient+13+(contact?Math.min(70,energy*16+speed*.6+use*8):0);
  state.temperature=clamp(state.temperature+(target-state.temperature)*(1-Math.exp(-(.012+wetness*.025)*dt)),ambient,125);
  state.wear=clamp(state.wear+(contact?(energy*.000012+speed*.0000007)*dt:0),0,1);
  const loadFactor=clamp(1-(data.loadSensitivity??.045)*(load/Math.max(1,nominalLoad)-1),.90,1.04);
  const sliding=1-Math.exp(-Math.max(0,Math.abs(slipAngle)-.075)*3.2);
  const thermal=1-clamp(Math.max(0,Math.abs(state.temperature-72)-32)*.0012,0,.055);
  // Rapier remains the sole solver of combined contact impulses.
  state.grip=loadFactor*(1-(1-postPeak)*sliding)*thermal*(1-.18*state.wear);
  if(!contact)state.grip=1;
}
