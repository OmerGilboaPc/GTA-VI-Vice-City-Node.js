// Debug controls for the lighting, reflection, atmosphere and post-processing features.
import * as THREE from 'three';
import { M } from '../render/globals.js';
import { kitStats } from '../world/buildings/FacadeDetail.js';
import { houseVariant, decoHotels, warehouseVariant, condoVariant, officeVariant, officeSunshade, glassVariant, shopUnits } from '../world/buildings/BuildingFactory.js';
import { yardBoundary, yardSettings } from '../world/buildings/HouseYard.js';
import { shopSignSettings } from '../world/buildings/HotelSigns.js';
import { NAMES } from '../config/names.js';
import { signMaterial } from '../world/buildings/HotelSigns.js';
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
    .toggle('N8AO screen-space AO', () => !!g.gfx.aoOn, (v) => g.gfx.setAO(v))
    .slider('AO radius (m)', () => g.gfx.n8ao?.configuration.aoRadius ?? 3, (v) => { if (g.gfx.n8ao) g.gfx.n8ao.configuration.aoRadius = v; }, { min: 0.5, max: 10, step: 0.25 })
    .slider('AO intensity', () => g.gfx.n8ao?.configuration.intensity ?? 2.6, (v) => { if (g.gfx.n8ao) g.gfx.n8ao.configuration.intensity = v; }, { min: 0, max: 8, step: 0.1 })
    .toggle('AO half resolution', () => g.gfx.n8ao?.configuration.halfRes ?? true, (v) => { if (g.gfx.n8ao) g.gfx.n8ao.configuration.halfRes = v; });
  gr.group('Buildings')
    .toggle('Real surface materials (textures)', () => M.uMatOn.value > 0.5, (v) => { M.uMatOn.value = v && g.materials?.ready ? 1 : 0; })
    .slider('Normal map strength', () => M.uNormalStr.value, (v) => { M.uNormalStr.value = v; }, { min: 0, max: 3, step: 0.05 })
    .slider('Window recess depth ×', () => M.uReveal.value, (v) => { M.uReveal.value = v; }, { min: 0, max: 3, step: 0.05 })
    .slider('Weathering', () => M.uWeathering.value, (v) => { M.uWeathering.value = v; }, { min: 0, max: 3, step: 0.05 })
    .slider('Material tiling ×', () => M.uTileMul.value, (v) => { M.uTileMul.value = v; }, { min: 0.25, max: 4, step: 0.05 })
    .slider('Material fade distance (m)', () => M.uMatFar.value, (v) => { M.uMatFar.value = v; }, { min: 100, max: 3000, step: 50 })
    .select('3D facade kit', [[0, 'off'], [1, 'light'], [2, 'full']], () => g.chunks.kitLevel, (v) => g.chunks.setKitLevel(Number(v)))
    .info('Facade kit', () => `${kitStats.buildings} buildings built · ${(kitStats.tris / 1e6).toFixed(2)}M tris total · ${g.chunks.stats.kits || 0} chunks pending`)
    .info('Nearest building', () => {
      const p = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
      let best = null, bd = Infinity;
      for (const b of g.world.chunkBuildings[g.world.chunkKey(p.x, p.z)] || []) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < bd) { bd = d; best = b; } }
      if (!best) return '—';
      const S = shopUnits(best);
      const strip = S && `shop strip · ${S.units.length} units${S.arcade ? ' · arcade' : ''} · ${S.units.map((u) => `${NAMES.shops[u.name]} (${u.parapet}${u.balcony ? ', balcony' : ''})`).join(', ')}`;
      const variant = best.shape === 'house' ? `${best.houseStyle || 'classic'} ${houseVariant(best)} · ${best.roof} roof · yard: ${yardBoundary(best) ?? 'no lot'}` : strip ? strip : best.shape === 'box' ? `${officeVariant(best)}${officeSunshade(best) ? ' + sunshades' : ''}` : best.shape === 'glass' ? `${glassVariant(best)} (was model ${best.glassFrom})` : best.shape === 'model' ? best.model.id : best.shape === 'deco' ? decoHotels(best).map((s) => `“${s.hotelName}” (${s.variant})`).join(' + ')
        : best.shape === 'warehouse' ? warehouseVariant(best) : condoVariant(best) || '';
      return `${best.shape} ${variant} · ${best.h.toFixed(0)} m · ${Math.round(bd)} m away`;
    })
    .info('Towers', () => { let m = 0, gl = 0; for (const b of g.world.L.buildings) { if (b.shape === 'model') m++; else if (b.shape === 'glass') gl++; } return `${gl} procedural glass towers · ${m} model buildings`; })
    .toggle('Neon name signs (hotels & shops)', () => signMaterial().uniforms.uOn.value > 0, (v) => { signMaterial().uniforms.uOn.value = v ? 1 : 0; })
    .toggle('Shop name signs (Calle Sol strips)', () => shopSignSettings.enabled, (v) => g.chunks.setYardsAndSigns(yardSettings.enabled, v))
    .toggle('House yards (drives, walls, hedges, pool cages)', () => yardSettings.enabled, (v) => g.chunks.setYardsAndSigns(v, shopSignSettings.enabled))
    .info('Houses & shops', () => {
      const st = {}; let units = 0, arc = 0;
      for (const b of g.world.L.buildings) {
        if (b.shape === 'house') st[b.houseStyle || 'classic'] = (st[b.houseStyle || 'classic'] || 0) + 1;
        const S = shopUnits(b); if (S) { units += S.units.length; if (S.arcade) arc++; }
      }
      return `${Object.entries(st).map(([k, v]) => `${v} ${k}`).join(' · ')} · ${units} storefronts (${arc} arcades)`;
    })
    .info('Materials', () => g.materials?.ready ? `${g.materials.list.length} CC0 sets (Poly Haven)` : 'not loaded');
  gr.group('Shadows')
    .slider('Shadow normal bias', () => g.sky.sun.shadow.normalBias, (v) => { g.sky.sun.shadow.normalBias = v; }, { min: 0, max: 1.5, step: 0.05 })
    .slider('Shadow bias (×10⁻⁴)', () => g.sky.sun.shadow.bias * 1e4, (v) => { g.sky.sun.shadow.bias = v / 1e4; }, { min: -20, max: 5, step: 0.5 });
}
