// Debug controls for the lighting, reflection, atmosphere and post-processing features.
import * as THREE from 'three';
export function registerRenderDebug(dbg, g) {
  const gr = dbg.section('Graphics');
  const ll = g.localLights, wr = g.waterReflection, cp = g.cityProbe, cs = g.contactShadows, at = g.gfx.atmosphere, gu = g.gfx.grade.uniforms;
  gr.group('Night lights')
    .toggle('Local lights (lamps, neon, headlights, sirens)', () => ll.enabled, (v) => { ll.enabled = v; })
    .select('Light pool size', [0, 4, 8, 12, 16, 24, 32], () => ll.count, (v) => ll.setCount(Number(v), ll.head.castShadow))
    .slider('Light intensity ×', () => ll.intensity, (v) => { ll.intensity = v; }, { min: 0, max: 4, step: 0.1 })
    .slider('Light search range (m)', () => ll.range, (v) => { ll.range = v; }, { min: 60, max: 400, step: 10 })
    .toggle('Headlight shadows', () => ll.head.castShadow, (v) => { ll.head.castShadow = v; })
    .info('Active lights', () => `${ll.lights.filter((l) => l.intensity > 0).length}/${ll.count} · headlight ${ll.head.intensity > 0 ? 'on' : 'off'}`);
  gr.group('Reflections')
    .toggle('City reflections (cube probe)', () => cp.enabled, (v) => cp.setEnabled(v))
    .slider('Probe face interval (s)', () => cp.interval, (v) => { cp.interval = v; }, { min: 0.02, max: 1, step: 0.02 })
    .slider('Environment intensity', () => g.scene.environmentIntensity, (v) => { g.scene.environmentIntensity = v; }, { min: 0, max: 2, step: 0.05 })
    .toggle('Water reflection', () => wr.enabled, (v) => wr.setScale(v ? (g.quality.waterReflection || 0.5) : 0))
    .slider('Water reflection resolution', () => wr.scale, (v) => wr.setScale(v), { min: 0, max: 1, step: 0.05 })
    .select('Water reflection rate', [[1, 'every frame'], [2, 'every 2nd frame'], [3, 'every 3rd frame']], () => wr.every, (v) => { wr.every = Number(v); })
    .slider('Water reflection strength', () => wr.uniforms.uReflStrength.value, (v) => { wr.uniforms.uReflStrength.value = v; }, { min: 0, max: 1.5, step: 0.05 })
    .info('Water reflection cost', () => `${wr.lastMs.toFixed(1)} ms CPU · ${wr.uniforms.uReflOn.value ? 'active' : 'idle (no water in view)'}`);
  gr.group('Atmosphere')
    .toggle('Atmosphere pass (height fog, sun haze)', () => at.enabled, (v) => { at.enabled = v; })
    .slider('Height fog density', () => at.u.uFogDensity.value, (v) => { at.u.uFogDensity.value = v; }, { min: 0, max: 0.06, step: 0.001, fmt: (v) => v.toFixed(3) })
    .slider('Height fog falloff', () => at.u.uFogFalloff.value, (v) => { at.u.uFogFalloff.value = v; }, { min: 0.005, max: 0.2, step: 0.005, fmt: (v) => v.toFixed(3) })
    .slider('Height fog max', () => at.u.uFogMax.value, (v) => { at.u.uFogMax.value = v; }, { min: 0, max: 1, step: 0.05 })
    .slider('Sun inscatter', () => at.u.uInscatter.value, (v) => { at.u.uInscatter.value = v; }, { min: 0, max: 2, step: 0.05 })
    .toggle('God rays', () => at.u.uRaysOn.value > 0.5, (v) => { at.u.uRaysOn.value = v ? 1 : 0; })
    .slider('God ray strength', () => at.u.uRays.value, (v) => { at.u.uRays.value = v; }, { min: 0, max: 2, step: 0.05 })
    .slider('Night city glow', () => at.u.uGlow.value, (v) => { at.u.uGlow.value = v; }, { min: 0, max: 3, step: 0.1 });
  gr.group('Camera effects')
    .select('MSAA samples', [0, 2, 4, 8], () => g.gfx.quality.msaa || 0, (v) => { g.gfx.quality = { ...g.gfx.quality, msaa: Number(v) }; g.gfx.rebuildComposer(); })
    .slider('Sharpen', () => gu.uSharpen.value, (v) => { gu.uSharpen.value = v; }, { min: 0, max: 1.5, step: 0.05 })
    .toggle('Speed blur', () => gu.uMotionBlur.value > 0, (v) => { gu.uMotionBlur.value = v ? 1 : 0; })
    .toggle('Rain drops on the lens', () => gu.uLensRain.value > 0, (v) => { gu.uLensRain.value = v ? 1 : 0; })
    .toggle('Contact shadows (cars & people)', () => cs.enabled, (v) => { cs.enabled = v; })
    .slider('Contact shadow strength', () => cs.strength, (v) => { cs.strength = v; }, { min: 0, max: 1, step: 0.05 });
  gr.group('Ambient occlusion')
    .toggle('Screen-space AO (GTAO, experimental, heavy)', () => !!g.gfx.gtao?.enabled, async (v) => {
      if (v && !g.gfx.gtao) {
        const { GTAOPass } = await import('three/examples/jsm/postprocessing/GTAOPass.js');
        const s = g.gfx.renderer.getDrawingBufferSize(new THREE.Vector2());
        g.gfx.gtao = new GTAOPass(g.scene, g.camera, Math.max(1, s.x), Math.max(1, s.y));
        g.gfx.gtao.blendIntensity = 0.85;
        g.gfx.composer.insertPass(g.gfx.gtao, 1);
        g.gfx.resize();
      }
      if (g.gfx.gtao) g.gfx.gtao.enabled = v;
    }, { desc: 'Not verified on real GPUs yet: turn it on and check for dark bands or noise.' })
    .slider('GTAO intensity', () => g.gfx.gtao?.blendIntensity ?? 0.85, (v) => { if (g.gfx.gtao) g.gfx.gtao.blendIntensity = v; }, { min: 0, max: 2, step: 0.05 });
  gr.group('Shadows')
    .slider('Shadow normal bias', () => g.sky.sun.shadow.normalBias, (v) => { g.sky.sun.shadow.normalBias = v; }, { min: 0, max: 1.5, step: 0.05 })
    .slider('Shadow bias (×10⁻⁴)', () => g.sky.sun.shadow.bias * 1e4, (v) => { g.sky.sun.shadow.bias = v / 1e4; }, { min: -20, max: 5, step: 0.5 });
}
