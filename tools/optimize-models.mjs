// Offline asset pipeline: converts the chosen source models in Models/ into small, normalized,
// game-ready GLBs in public/models/ plus a generated manifest (src/world/models/manifest.js).
//
//   node tools/optimize-models.mjs
//
// Per prototype: bake all node transforms, drop unwanted parts, scale to metres, rotate, put the
// base at y=0 and centre it, merge primitives by material, simplify heavy meshes, resize textures
// to 512 px WebP and meshopt-compress. Normal / metal-roughness maps are dropped (the runtime
// material is driven by factors and a per-material "night" mode stored in material extras).
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { weld, unweld, normals, simplify, dedup, prune, textureCompress, meshopt, getBounds } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'Models';
const OUT = 'public/models';
const TEX = 512;

// night: how a material lights up after dark.
//   'dark'  - painted facade: dark texels inside lit window cells glow
//   'glass' - whole surface is glazing: procedural lit window cells
//   'emis'  - use the model's own emissive (lit-window) texture
//   'none'  - never lit
// glass: true -> treated as reflective glazing by day (low roughness, high metalness).
const P = [
  { id: 'mz_bevel', file: 'building_-_beveled_corners_-_shiny.glb', scale: 1, tags: ['tower', 'glass'], mats: { '*': { night: 'glass', glass: true } } },
  { id: 'mz_octa', file: 'building_-_octagonal_-_shiny.glb', scale: 1, tags: ['tower', 'glass'], mats: { '*': { night: 'glass', glass: true } } },
  { id: 'mz_steeple', file: 'building_-_square_-_steeple_top.glb', scale: 1, tags: ['tower', 'landmark'], mats: { '*': { night: 'dark' } } },
  { id: 'mz_tier', file: 'building_-_stretched_octagonal_-_tier.glb', scale: 0.01, tags: ['tower'], mats: { '*': { night: 'dark' } } },
  { id: 'night_tower', flip: true, file: 'modern_night_building_game-ready.glb', scale: 1, tags: ['tower'], mats: { Building_Side: { night: 'emis' }, '*': { night: 'none' } } },
  { id: 'teal_tower', file: 'high_rise_building.glb', scale: 1.15, tags: ['tower', 'condo', 'glass'], mats: { building_01_building_01_quads_building: { night: 'dark' }, '*': { night: 'none' } } },
  { id: 'white_condo', file: 'high_rise_building_improved_sketchup_reupload.glb', scale: 1.1, tags: ['tower', 'condo'], mats: { side_wins: { night: 'dark' }, front_wins: { night: 'dark' }, side_balc: { night: 'dark' }, front_balc: { night: 'dark' }, '*': { night: 'none' } } },
  { id: 'office_block', file: 'high_rise_office_building (2).glb', scale: 1.3, ratio: 0.35, err: 0.01, tags: ['midrise', 'office'], dropMats: ['glass_panel.002'], mats: { 'window2-3.002': { night: 'emis' }, 'window1-4': { night: 'emis' }, 'glass_panel.002': { night: 'glass', glass: true }, '*': { night: 'none' } } },
  { id: 'twin_glass', file: 'high_rise_building_props.glb', scale: 1, ratio: 0.6, tags: ['tower', 'landmark'], dropNodes: /^Plane/, dropMats: ['conc'], mats: { 'glass.001': { night: 'glass', glass: true }, glass: { night: 'glass', glass: true }, '*': { night: 'none' } } },
  { id: 'classic_block', file: 'game_ready_mid_poly_building.glb', scale: 170, ratio: 0.4, err: 0.01, tags: ['midrise'], mats: { '*': { night: 'dark' } } },
  { id: 'stripe_tower', file: '3d_lowpoly_game_ready_buildings (1).glb', node: 'Building2', scale: 10, tags: ['tower', 'midrise'], mats: { '*': { night: 'dark' } } },
  { id: 'podium_tower', file: '3d_lowpoly_game_ready_buildings (1).glb', node: 'Building3', scale: 10, tags: ['tower'], mats: { Concrete: { night: 'none' }, '*': { night: 'dark' } } },
  { id: 'deco_spire', file: '3d_lowpoly_game_ready_buildings (1).glb', node: 'Building4', scale: 10, tags: ['tower', 'landmark'], mats: { Concrete: { night: 'none' }, '*': { night: 'dark' } } },
  { id: 'twin_bridge', file: '3d_lowpoly_game_ready_buildings (1).glb', node: 'Building5', scale: 10, tags: ['tower'], mats: { Concrete: { night: 'none' }, '*': { night: 'dark' } } },
  { id: 'grey_tower', file: '3d_lowpoly_game_ready_buildings (1).glb', node: 'Building1.001', scale: 10, tags: ['tower'], mats: { Concrete: { night: 'none' }, '*': { night: 'dark' } } },
  { id: 'glass_atrium', flat: true, file: 'commercial_building_concept.glb', scale: 1, ratio: 0.15, tags: ['tower', 'office'], dropMats: ['grass', 'road'], mats: { glass: { night: 'glass', glass: true }, '*': { night: 'none' } } },
  { id: 'sail_hotel', flat: true, file: 'yyldyz_hotel_high_polygon_architectural_building.glb', scale: 5, ratio: 0.06, tags: ['landmark', 'hotel'], mats: { glass: { night: 'glass', glass: true }, '*': { night: 'none' } } },
  { id: 'helix_tower', flat: true, file: 'parametric_high-rise_building.glb', scale: 6, ratio: 0.06, tags: ['tower', 'condo', 'landmark'], mats: { window: { night: 'glass', glass: true }, '*': { night: 'none' } } },
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
fs.mkdirSync(OUT, { recursive: true });

const only = process.argv[2] ? new Set(process.argv[2].split(',')) : null;
const manifest = [];
const credits = new Map();
for (const p of P) {
  if (only && !only.has(p.id)) { continue; }
  const src = await io.read(path.join(SRC, p.file));
  const root = src.getRoot();
  const asset = root.getAsset();
  const ex = asset.extras || {};
  credits.set(p.file, { title: ex.title || p.file, author: ex.author || '', license: ex.license || '', source: ex.source || '' });

  // 1. collect mesh nodes (optionally only one sub-building of a pack)
  const scene = root.listScenes()[0];
  let tops = scene.listChildren();
  if (p.node) {
    const find = (n) => (n.getName() === p.node ? n : n.listChildren().map(find).find(Boolean));
    const hit = tops.map(find).find(Boolean);
    if (!hit) throw new Error(`${p.id}: node ${p.node} not found`);
    tops = [hit];
  }
  const meshNodes = [];
  const walk = (n) => { if (p.dropNodes && p.dropNodes.test(n.getName())) return; if (n.getMesh()) meshNodes.push(n); n.listChildren().forEach(walk); };
  tops.forEach(walk);

  // 2. bake into per-material buckets
  const buckets = new Map(); // material -> {pos:[], nrm:[], uv:[], idx:[]}
  const v3 = [0, 0, 0], v2 = [0, 0];
  for (const node of meshNodes) {
    const M = node.getWorldMatrix();
    const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
    const N = normalMatrix(M);
    for (const prim of node.getMesh().listPrimitives()) {
      if (prim.getMode() !== 4) continue;
      const mat = prim.getMaterial();
      if (mat && p.dropMats?.includes(mat.getName())) continue;
      const pa = prim.getAttribute('POSITION'), na = prim.getAttribute('NORMAL'), ua = prim.getAttribute('TEXCOORD_0');
      const ia = prim.getIndices();
      let b = buckets.get(mat); if (!b) buckets.set(mat, (b = { pos: [], nrm: [], uv: [], idx: [] }));
      const base = b.pos.length / 3, n = pa.getCount();
      const tt = mat?.getBaseColorTextureInfo?.() && mat.getBaseColorTexture() ? texTransform(mat.getBaseColorTextureInfo()) : null;
      for (let i = 0; i < n; i++) {
        pa.getElement(i, v3);
        b.pos.push(M[0] * v3[0] + M[4] * v3[1] + M[8] * v3[2] + M[12], M[1] * v3[0] + M[5] * v3[1] + M[9] * v3[2] + M[13], M[2] * v3[0] + M[6] * v3[1] + M[10] * v3[2] + M[14]);
        if (na) { na.getElement(i, v3); const x = N[0] * v3[0] + N[3] * v3[1] + N[6] * v3[2], y = N[1] * v3[0] + N[4] * v3[1] + N[7] * v3[2], z = N[2] * v3[0] + N[5] * v3[1] + N[8] * v3[2]; const l = Math.hypot(x, y, z) || 1; b.nrm.push(x / l, y / l, z / l); }
        else b.nrm.push(0, 0, 0);
        if (ua) { ua.getElement(i, v2); let u = v2[0], v = v2[1]; if (tt) { u = u * tt.s[0] + tt.o[0]; v = v * tt.s[1] + tt.o[1]; } b.uv.push(u, v); } else b.uv.push(0, 0);
      }
      const tri = ia ? ia.getCount() : n;
      for (let i = 0; i < tri; i += 3) {
        const a = base + (ia ? ia.getScalar(i) : i), c1 = base + (ia ? ia.getScalar(i + 1) : i + 1), c2 = base + (ia ? ia.getScalar(i + 2) : i + 2);
        if ((det < 0) !== !!p.flip) b.idx.push(a, c2, c1); else b.idx.push(a, c1, c2);
      }
      if (!na) b.needNormals = true;
    }
  }

  // 3. normalize: scale, rotate, base at y=0, centred
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const b of buckets.values()) for (let i = 0; i < b.pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b.pos[i + k]); mx[k] = Math.max(mx[k], b.pos[i + k]); }
  const cx = (mn[0] + mx[0]) / 2, cz = (mn[2] + mx[2]) / 2, s = p.scale;
  const ry = ((p.rotY || 0) * Math.PI) / 180, cr = Math.cos(ry), sr = Math.sin(ry);
  for (const b of buckets.values()) {
    for (let i = 0; i < b.pos.length; i += 3) {
      const x = (b.pos[i] - cx) * s, y = (b.pos[i + 1] - mn[1]) * s, z = (b.pos[i + 2] - cz) * s;
      b.pos[i] = x * cr + z * sr; b.pos[i + 1] = y; b.pos[i + 2] = -x * sr + z * cr;
      const nx = b.nrm[i], nz = b.nrm[i + 2]; b.nrm[i] = nx * cr + nz * sr; b.nrm[i + 2] = -nx * sr + nz * cr;
    }
    if (b.needNormals) faceNormals(b);
  }

  // 4. new clean document
  const doc = new Document();
  const buf = doc.createBuffer();
  const mesh = doc.createMesh(p.id);
  const texMap = new Map();
  const copyTex = (t) => {
    if (!t) return null;
    if (texMap.has(t)) return texMap.get(t);
    const nt = doc.createTexture(t.getName()).setImage(t.getImage()).setMimeType(t.getMimeType());
    texMap.set(t, nt); return nt;
  };
  let tris = 0;
  for (const [mat, b] of buckets) {
    if (!b.idx.length) continue;
    const name = mat?.getName() || 'default';
    const rule = p.mats[name] || p.mats['*'] || { night: 'none' };
    const m = doc.createMaterial(name)
      .setBaseColorFactor(mat ? mat.getBaseColorFactor() : [0.8, 0.8, 0.8, 1])
      .setRoughnessFactor(rule.glass ? 0.12 : Math.max(0.55, mat ? mat.getRoughnessFactor() : 0.8))
      .setMetallicFactor(rule.glass ? 0.6 : Math.min(0.2, mat ? mat.getMetallicFactor() : 0))
      .setExtras({ night: rule.night, glass: !!rule.glass });
    if (mat?.getBaseColorTexture()) m.setBaseColorTexture(copyTex(mat.getBaseColorTexture()));
    if (rule.night === 'emis' && mat?.getEmissiveTexture()) m.setEmissiveTexture(copyTex(mat.getEmissiveTexture())).setEmissiveFactor([1, 1, 1]);
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(b.pos)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p.flat ? b.nrm.length : b.nrm)).setBuffer(buf))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(p.flat ? b.uv.length : b.uv)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(b.idx)).setBuffer(buf))
      .setMaterial(m);
    mesh.addPrimitive(prim);
  }
  doc.createScene().addChild(doc.createNode(p.id).setMesh(mesh));
  doc.getRoot().getAsset().extras = credits.get(p.file);

  const steps = [dedup(), weld()];
  if (p.ratio) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio: p.ratio, error: p.err ?? 0.02, lockBorder: false }));
  if (p.flat) steps.push(unweld(), normals({ overwrite: true }));
  steps.push(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [TEX, TEX], quality: 82 }));
  await doc.transform(...steps);
  for (const pr of mesh.listPrimitives()) tris += (pr.getIndices() ? pr.getIndices().getCount() : pr.getAttribute("POSITION").getCount()) / 3;
  const bb = getBounds(doc.getRoot().listScenes()[0]);
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const out = path.join(OUT, `${p.id}.glb`);
  await io.write(out, doc);
  const size = fs.statSync(out).size;
  const w = bb.max[0] - bb.min[0], h = bb.max[1] - bb.min[1], d = bb.max[2] - bb.min[2];
  // flat roof if the top 4 % of the height still covers most of the footprint
  manifest.push({ id: p.id, w: +w.toFixed(2), h: +h.toFixed(2), d: +d.toFixed(2), tags: p.tags, tris, src: p.file });
  console.log(`${p.id.padEnd(14)} ${w.toFixed(1)}x${h.toFixed(1)}x${d.toFixed(1)}m  ${tris} tris  ${(size / 1024).toFixed(0)} KB  mats=${mesh.listPrimitives().length}`);
}

if (!only) {
  const js = `// Generated by tools/optimize-models.mjs - do not edit by hand.\n// Building prototypes: footprint (w x d) and height h in metres, base at y=0, centred.\nexport const MODELS = [\n${manifest.map((m) => '  ' + JSON.stringify(m)).join(',\n')},\n];\n\nexport const MODEL_CREDITS = [\n${[...credits.values()].map((m) => '  ' + JSON.stringify(m)).join(',\n')},\n];\n`;
  fs.mkdirSync('src/world/models', { recursive: true });
  fs.writeFileSync('src/world/models/manifest.js', js);
  let tot = 0; for (const f of fs.readdirSync(OUT)) tot += fs.statSync(path.join(OUT, f)).size;
  console.log(`total ${(tot / 1024 / 1024).toFixed(2)} MB`);
}

function normalMatrix(m) {
  // inverse-transpose of the upper 3x3 (column-major), returned column-major
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1;
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
  // inv is column-major inverse; transpose it
  return [inv[0], inv[3], inv[6], inv[1], inv[4], inv[7], inv[2], inv[5], inv[8]];
}
function texTransform(info) {
  const ext = info.getExtension?.('KHR_texture_transform');
  if (!ext) return null;
  return { o: ext.getOffset(), s: ext.getScale() };
}
function faceNormals(b) {
  const P = b.pos, out = new Array(P.length).fill(0);
  for (let i = 0; i < b.idx.length; i += 3) {
    const [a, c, d] = [b.idx[i] * 3, b.idx[i + 1] * 3, b.idx[i + 2] * 3];
    const ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, c, d]) { out[k] += nx; out[k + 1] += ny; out[k + 2] += nz; }
  }
  for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; b.nrm[i] = out[i] / l; b.nrm[i + 1] = out[i + 1] / l; b.nrm[i + 2] = out[i + 2] / l; }
}
