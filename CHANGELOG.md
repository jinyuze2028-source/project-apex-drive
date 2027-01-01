# Changelog

## 0.2.0

- Integrated contributor-developed three-sector timing and checkpoint markers.
- Added load-sensitive, surface-sensitive tire state to both profiles, with bounded temperature, wear and estimated longitudinal/combined slip. Rapier still solves contact impulses at 120 Hz.
- Added four selectable fixed weather presets, wet grip, wet road materials, rain/wiper visual approximation, spray and synthesized rain/road sound.
- Added versioned, per-weather/vehicle personal bests and a 10 Hz typed-array lap recording in IndexedDB, ghost car, live progress delta and valid lap replay.
- Added garage weather setting, photo mode, HUD visibility, fullscreen, four graphics presets and standard gamepad driving.
- Refined asphalt scale variation, open service bays, equipment, bay numbering, grandstand seats, race control tower, grass movement and mirror resolution settings.
- Limitations: wheel rotation in Rapier is a kinematic raycast approximation; temperature, contact patch and wear are approximate. Fixed weather is chosen before driving, windshield droplets use a screen-space sweep approximation, and reflections reuse the HDR environment. Replay covers completed valid laps and records chassis/wheel pose, speed, RPM and gear; transient cockpit switches/audio are not recorded. Photo mode has no depth-of-field effect. Full model replacement, animated clouds, professional tire calibration and GPU benchmarking remain future work.

## 0.1.0

- Published the source, dual-car simulator, asset setup and contribution workflow.
- Current live gameplay includes the F40 and GT-R, interactive cockpits, showroom, keyboard controls, AWD, timing and track wear.
