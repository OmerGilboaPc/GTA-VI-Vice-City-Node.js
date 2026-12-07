import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/core';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const f = process.argv[2];
const doc = await io.read(f);
const root = doc.getRoot();
const sc = root.listScenes()[0];
console.log('asset', JSON.stringify(root.getAsset()).slice(0, 400));
const b = getBounds(sc); console.log('bounds', b.min.map(v=>v.toFixed(2)), b.max.map(v=>v.toFixed(2)));
console.log('mats:', root.listMaterials().map(m => `${m.getName()} base=${m.getBaseColorFactor().map(v=>v.toFixed(2))} tex=${!!m.getBaseColorTexture()} em=${!!m.getEmissiveTexture()}/${m.getEmissiveFactor().map(v=>v.toFixed(1))} r=${m.getRoughnessFactor()} m=${m.getMetallicFactor()} mr=${!!m.getMetallicRoughnessTexture()} n=${!!m.getNormalTexture()} a=${m.getAlphaMode()}`).join('\n  '));
console.log('textures:', root.listTextures().map(t => `${t.getName()||t.getURI()} ${t.getMimeType()} ${t.getSize()} ${(t.getImage()?.byteLength/1024|0)}KB`).join('\n  '));
const walk = (n, d) => { const m = n.getMesh(); let tris = 0; if (m) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount())/3;
  if (d < 4) { const nb = getBounds(n); console.log('  '.repeat(d) + `${n.getName()} tris=${tris|0} kids=${n.listChildren().length} s=${n.getScale().map(v=>+v.toFixed(3))} r=${n.getRotation().map(v=>+v.toFixed(2))} size=${nb.max.map((v,i)=>(v-nb.min[i]).toFixed(1))} c=${nb.min.map((v,i)=>((v+nb.max[i])/2).toFixed(1))}`); }
  for (const c of n.listChildren()) walk(c, d+1); };
for (const n of sc.listChildren()) walk(n, 0);
