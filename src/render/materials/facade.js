// Building facade material. Walls, roofs and trims are shaded with real PBR materials (CC0
// photo-scanned stucco, concrete, brick, tile, metal from world/materials) tinted to each
// building's palette, with normal maps and weathering. Windows are recessed with parallax
// (visible reveals and sills), framed, and look into fake rooms (interior mapping) that light up
// at night. Built on MeshStandardMaterial, so it gets PBR lighting, shadows, fog and reflections.
import * as THREE from 'three';
import { G, M, MAT_COUNT } from '../globals.js';
import { GLSL_NOISE } from '../shaderLib.js';

const VERT_DECL = /* glsl */`
attribute vec2 fuv; attribute vec4 fparam; attribute vec4 fmisc; attribute vec4 fwall; attribute vec4 fglass; attribute vec4 femis; attribute vec2 fmat; attribute vec2 fspan;
varying vec2 vSpan;
varying vec2 vFuv; varying vec4 vParam; varying vec4 vMisc; varying vec3 vWall; varying vec3 vGlass; varying vec3 vEmis; varying vec2 vMat;
varying vec3 vWPos; varying vec3 vWNorm;
`;
const VERT_MAIN = /* glsl */`
vSpan = fspan; vFuv = fuv; vParam = fparam; vMisc = fmisc; vWall = fwall.rgb; vGlass = fglass.rgb; vEmis = femis.rgb; vMat = fmat;
vec4 fWorld = modelMatrix * vec4(transformed, 1.0);
vWNorm = normalize(mat3(modelMatrix) * objectNormal);
#ifdef USE_INSTANCING
fWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
vWNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
#endif
vWPos = fWorld.xyz;
`;

const FRAG_DECL = /* glsl */`
varying vec2 vFuv; varying vec4 vParam; varying vec4 vMisc; varying vec3 vWall; varying vec3 vGlass; varying vec3 vEmis; varying vec2 vMat;
varying vec3 vWPos; varying vec3 vWNorm; varying vec2 vSpan;
uniform float uTime; uniform float uNight; uniform float uLitFrac; uniform float uNeon; uniform float uWet;
uniform highp sampler2DArray tMatA; uniform highp sampler2DArray tMatN; uniform highp sampler2DArray tMatR;
uniform float uMatOn; uniform vec4 uMatInfo[${MAT_COUNT}]; uniform vec3 uMatAvg[${MAT_COUNT}];
uniform float uNormalStr; uniform float uReveal; uniform float uWeathering; uniform float uMatFar; uniform float uTileMul;
uniform float uGlassVar; uniform float uRoofWear; uniform float uGlassRefl;
${GLSL_NOISE}
float rectMask(vec2 f, vec2 a, vec2 b) { return step(a.x, f.x) * step(f.x, b.x) * step(a.y, f.y) * step(f.y, b.y); }
vec3 roomPalette(float h) {
  vec3 c = vec3(0.92, 0.89, 0.82);
  if (h < 0.2) c = vec3(0.85, 0.80, 0.70); else if (h < 0.35) c = vec3(0.70, 0.78, 0.82);
  else if (h < 0.48) c = vec3(0.95, 0.93, 0.90); else if (h < 0.58) c = vec3(0.86, 0.72, 0.62);
  else if (h < 0.66) c = vec3(0.65, 0.70, 0.62); else if (h < 0.74) c = vec3(0.92, 0.80, 0.84);
  return c;
}
vec3 interiorMap(vec2 uv, vec3 Vw, vec3 N, vec2 cell, float seed, out float depthOut) {
  vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
  vec3 rd = vec3(dot(Vw, T), Vw.y, max(dot(Vw, -N), 0.04));
  float depth = cell.x * 1.4 + 2.5;
  rd /= vec3(cell.x, cell.y, depth);
  vec2 roomId = floor(uv / cell);
  vec3 ro = vec3(fract(uv / cell), 0.0);
  vec3 tt = (step(vec3(0.0), rd) - ro) / rd;
  int face = 2; float t = tt.z;
  if (tt.x < t) { face = 0; t = tt.x; }
  if (tt.y < t) { face = 1; t = tt.y; }
  vec3 p = ro + rd * t;
  float h = hash12(roomId + seed * 7.13);
  float h2 = hash12(roomId.yx + seed * 3.7 + 11.0);
  vec3 wallC = roomPalette(h);
  vec3 col;
  if (face == 2) {
    col = wallC;
    float furn = step(p.y, 0.30 + h2 * 0.12) * step(0.12 + h * 0.2, p.x) * step(p.x, 0.62 + h2 * 0.3);
    col = mix(col, mix(vec3(0.25, 0.20, 0.17), vec3(0.20, 0.28, 0.40), h2), furn * step(0.25, h2));
    float art = rectMask(p.xy, vec2(0.35, 0.5), vec2(0.65, 0.75)) * step(0.6, h);
    col = mix(col, vec3(0.6 + h2 * 0.4, 0.3, 0.2 + h * 0.5), art);
  } else if (face == 1) {
    col = rd.y > 0.0 ? vec3(0.93, 0.93, 0.92) : mix(vec3(0.45, 0.32, 0.22), vec3(0.55, 0.55, 0.58), step(0.5, h2));
  } else {
    col = wallC * 0.82;
  }
  depthOut = p.z;
  return col * mix(1.0, 0.55, p.z);
}
// window opening of a facade cell, in cell-fraction space; valid = 0 when the cell has no window
void winRect(int st, bool ground, vec2 cid, out vec2 a, out vec2 b, out float valid) {
  valid = 1.0; a = vec2(0.05, 0.16); b = vec2(0.95, 0.98);
  if (ground) { a = vec2(0.05, 0.08); b = vec2(0.95, 0.78); }
  else if (st == 0 || st == 6) { a = vec2(0.05, 0.16); b = vec2(0.95, 0.98); }
  else if (st == 1) { a = vec2(0.22, 0.26); b = vec2(0.78, 0.84); }
  else if (st == 2) { a = vec2(0.03, 0.34); b = vec2(1.0, 0.86); }
  else if (st == 3) { a = vec2(0.16, 0.3); b = vec2(0.84, 0.78); valid = 1.0 - step(mod(cid.x, 4.0), 0.5); }
  else if (st == 5) { a = vec2(0.28, 0.32); b = vec2(0.72, 0.78); valid = step(0.5, mod(cid.x, 2.0)); }
  else valid = 0.0;
}
// planar texture coordinates for non-wall faces (roofs, ledges, trims), in metres
vec2 planarUV(vec3 wp, vec3 N) {
  if (abs(N.y) > 0.97) return wp.xz;
  vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N)); vec3 B = normalize(cross(N, T));
  return vec2(dot(wp, T), dot(wp, B));
}
`;

const FRAG_MAIN = /* glsl */`
vec3 fD = vec3(0.8); float fR = 0.85; float fM = 0.0; vec3 fE = vec3(0.0);
vec3 fNw = normalize(vWNorm); float fAO = 1.0; float fSpec = 1.0;
{
  float part = floor(vMisc.x + 0.5);
  vec4 prm = floor(vParam + 0.5); vec4 msc = floor(vMisc + 0.5);
  float floorH = max(prm.x / 40.0, 2.0); float spacing = max(prm.y / 40.0, 0.8);
  int st = int(prm.z); float seed = prm.w;
  float gfH = msc.y / 20.0; float topH = msc.z;
  vec3 N = normalize(vWNorm);
  vec3 Vw = normalize(vWPos - cameraPosition);
  float camDist = length(vWPos - cameraPosition);
  float ndv = clamp(dot(-Vw, N), 0.0, 1.0);
  float big = fbm2(vWPos.xz * 0.03 + vWPos.y * 0.015);
  vec2 uv = vFuv;
  // tangent frame along the facade uv (cotangent frame from screen derivatives, uniform flow)
  vec3 dp1 = dFdx(vWPos), dp2 = dFdy(vWPos); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 dp2p = cross(dp2, N), dp1p = cross(N, dp1);
  vec3 Tf = dp2p * du1.x + dp1p * du2.x; vec3 Bf = dp2p * du1.y + dp1p * du2.y;
  float tinv = inversesqrt(max(max(dot(Tf, Tf), dot(Bf, Bf)), 1e-14));
  Tf *= tinv; Bf *= tinv;
  // material layers and distance fade
  vec2 mats = floor(vMat + 0.5);
  float matNear = uMatOn * (1.0 - smoothstep(uMatFar * 0.55, uMatFar, camDist));
  float macro = mix(0.86, 1.1, fbm2(vWPos.xz * 0.045 + vWPos.y * 0.02 + seed * 0.13));

  // sample a material: returns tinted albedo, AO, roughness, and perturbs fNw (world) when wanted
  #define MAT_SAMPLE(LAYER, UVM, TINTC, T_, B_, OUT_A, OUT_R, OUT_AO, BUMP) { \
    int li = int(LAYER); vec4 inf = uMatInfo[li]; \
    vec3 avgC = uMatAvg[li]; \
    vec2 tuv = (UVM) * inf.x * uTileMul + seed * 0.37; \
    vec3 alb = avgC; vec3 arm = vec3(1.0, 0.85, 0.0); vec3 nts = vec3(0.0, 0.0, 1.0); \
    if (matNear > 0.001) { \
      alb = mix(avgC, texture(tMatA, vec3(tuv, LAYER)).rgb, matNear); \
      arm = mix(vec3(1.0, 0.85, 0.0), texture(tMatR, vec3(tuv, LAYER)).rgb, matNear); \
      nts = texture(tMatN, vec3(tuv, LAYER)).xyz * 2.0 - 1.0; nts.y = -nts.y; \
    } \
    alb *= macro; \
    OUT_A = mix(alb, alb * inf.z * (TINTC), inf.y); \
    OUT_R = arm.g; OUT_AO = mix(1.0, arm.r, 0.8); \
    if (BUMP) { float ns = uNormalStr * matNear; fNw = normalize(N + ((T_) * nts.x + (B_) * nts.y) * ns); } \
  }

  if (part == 0.0 || part == 6.0) {
    bool ground = gfH > 0.1 && uv.y < gfH;
    vec2 cell = ground ? vec2(spacing * 2.0, gfH) : vec2(spacing, floorH);
    vec2 cuv = ground ? uv : vec2(uv.x, uv.y - gfH);
    vec2 g = cuv / cell;
    vec2 cid = floor(g); vec2 f = fract(g);
    vec2 wa, wb; float valid;
    winRect(st, ground, cid, wa, wb, valid);
    float win = 0.0, cover = 0.5, spandrel = 0.0, door = 0.0;
    bool special = st == 4;
    if (!special) {
      win = rectMask(f, wa, wb) * valid;
      cover = ground ? 0.65 : (st == 0 || st == 6) ? 0.78 : st == 1 ? 0.3 : st == 2 ? 0.5 : st == 3 ? 0.34 : 0.15;
      if ((st == 0 || st == 6) && !ground) spandrel = step(f.y, 0.16);
      if (st == 5) door = step(abs(mod(cid.x, 5.0) - 2.0), 0.1) * rectMask(f, vec2(0.3, 0.0), vec2(0.7, 0.72)) * step(cid.y, 0.5) * (1.0 - win);
    } else {
      float ff = fract(uv.y / 9.0);
      win = step(0.62, ff) * step(ff, 0.8) * rectMask(f, vec2(0.1, 0.0), vec2(0.9, 1.0)) * step(uv.y, topH - 1.0); cover = 0.15;
      door = step(uv.y, 4.4) * step(0.0, uv.y) * step(1.5, mod(floor(uv.x / spacing), 3.0)) * rectMask(fract(vec2(uv.x / spacing, 0.5)), vec2(0.08, 0.0), vec2(0.92, 1.0));
      win *= 1.0 - door;
    }
    win *= step(uv.y, topH - 0.7) * step(0.35, uv.y);
    // no window in a cell that would wrap around the corner of this face
    float inSpan = step(vSpan.x - 0.01, cid.x * cell.x) * step((cid.x + 1.0) * cell.x, vSpan.y + 0.01);
    win *= inSpan; valid *= inSpan;
    // Art Deco pilaster cells: porthole windows on some buildings, glass-block strips on others
    float port = 0.0, pr = 9.0, gblock = 0.0;
    if (st == 3 && !ground && valid < 0.5 && inSpan > 0.5 && uv.y > 0.35 && uv.y < topH - 0.7) {
      float bh = hash11(seed * 0.713 + 0.37);
      if (bh < 0.6) { pr = length((f - vec2(0.5, 0.55)) * cell); port = step(pr, 0.48); }
      else if (bh < 0.85) gblock = rectMask(f, vec2(0.34, 0.0), vec2(0.66, 1.0));
    }
    win = max(win, port);
    float fw = max(fwidth(g.x), fwidth(g.y));
    float aa = smoothstep(0.22, 0.75, fw);

    // ---- wall material ----
    vec3 wallC = vWall * (0.9 + vnoise(uv * vec2(0.6, 1.2) + seed) * 0.08 + big * 0.1);
    float wallR = 0.82, wallAO = 1.0;
    if (mats.x < 254.5) { MAT_SAMPLE(mats.x, uv, vWall, Tf, Bf, wallC, wallR, wallAO, true) }
    // weathering: rain streaks under windows and ledges, grime rising from the ground
    float wx = smoothstep(wa.x - 0.02, wa.x + 0.08, f.x) * smoothstep(wb.x + 0.02, wb.x - 0.08, f.x) * valid;
    float below = (wa.y - f.y) * cell.y; // metres below the opening
    float streak = wx * step(0.0, below) * (1.0 - smoothstep(0.0, 1.6, below)) * (0.45 + 0.55 * vnoise(vec2(uv.x * 9.0, uv.y * 0.6) + seed));
    streak += smoothstep(0.35, 1.0, vnoise(vec2(uv.x * 0.8, uv.y * 0.05) + seed)) * 0.5;
    wallC *= 1.0 - streak * 0.16 * uWeathering * (1.0 - win);
    wallC *= mix(0.6, 1.0, smoothstep(-0.5, 2.2, uv.y) * 0.65 + 0.35 * smoothstep(-0.5, 0.6, uv.y));
    if (st == 3) wallC = mix(wallC, wallC * 1.08, step(mod(cid.x, 4.0), 0.5));
    if (door > 0.5) {
      float rib = step(0.5, fract(uv.y * 3.0));
      wallC = mix(vec3(0.55, 0.56, 0.57), vec3(0.62), rib);
      if (st == 5) wallC = vWall * 0.45 + vec3(0.12, 0.07, 0.03);
      fNw = N;
    }

    // ---- recessed window: parallax into the opening ----
    float reveal = (ground ? 0.22 : st == 1 ? 0.3 : st == 3 ? 0.26 : st == 5 ? 0.16 : st == 2 ? 0.18 : 0.08) * uReveal * (1.0 - aa);
    vec3 Vt = vec3(dot(Vw, normalize(Tf)), dot(Vw, normalize(Bf)), max(dot(Vw, -N), 0.08));
    vec2 offM = Vt.xy / Vt.z * reveal;               // metres along the wall to where the ray meets the glass
    vec2 cuvG = cuv + offM;
    vec2 gG = cuvG / cell; vec2 fG = fract(gG); vec2 cidG = floor(gG);
    float sameCell = step(abs(cidG.x - cid.x) + abs(cidG.y - cid.y), 0.5);
    float onGlass = rectMask(fG, wa, wb) * sameCell;
    float revealSide = win * (1.0 - onGlass) * step(0.001, reveal);
    // frame & mullions on the glass plane
    vec2 fm = (fG - wa) * cell, fM2 = (wb - fG) * cell; // metres from the opening edges
    float frameW = ground ? 0.07 : 0.055;
    float frame = 1.0 - step(frameW, min(min(fm.x, fm.y), min(fM2.x, fM2.y)));
    float winW = (wb.x - wa.x) * cell.x, winH = (wb.y - wa.y) * cell.y;
    if (winW > 1.5) frame = max(frame, 1.0 - step(0.035, abs(fG.x - (wa.x + wb.x) * 0.5) * cell.x));
    if (st == 2 && !ground) frame = max(frame, 1.0 - step(0.03, abs(fm.y - winH * 0.72)));
    if (ground) frame = max(frame, 1.0 - step(0.04, abs(fm.y - winH * 0.82)));
    frame *= onGlass;
    if (port > 0.5) { onGlass = 1.0; revealSide = 0.0; frame = step(0.4, pr); cuvG = cuv; fG = f; }
    vec3 frameC = hash11(seed * 3.1) < 0.5 ? vec3(0.86, 0.86, 0.84) : (hash11(seed * 5.7) < 0.5 ? vec3(0.62, 0.64, 0.66) : vec3(0.16, 0.15, 0.14));

    // ---- glass + interior ----
    float dpt;
    vec3 room = interiorMap(cuvG, Vw, N, cell, seed, dpt);
    float rh = hash12(cid + seed * 1.37 + 0.5);
    float flick = hash12(cid + floor(uTime / 97.0 + rh * 5.0));
    float litP = ground ? mix(0.35, 0.95, uNight) : uLitFrac;
    float lit = step(rh * 0.7 + flick * 0.3, litP);
    vec3 lampC = mix(vec3(1.0, 0.78, 0.5), vec3(0.75, 0.85, 1.0), step(0.7, hash11(rh * 91.0)));
    if (hash11(rh * 37.0) > 0.94) lampC = vec3(1.0, 0.35, 0.8);
    float dayAmb = 0.16 * (1.0 - uNight) + 0.015;
    vec3 inside = room * (dayAmb + lit * lampC * (0.3 + 1.25 * uNight));
    float blind = step(1.0 - hash11(rh * 13.0) * 0.6, fG.y) * step(0.55, hash11(rh * 7.0));
    inside = mix(inside, (vec3(0.85, 0.82, 0.75) * (dayAmb * 2.5 + lit * lampC * (0.25 + 0.9 * uNight))), blind);
    float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
    bool reflective = st == 0 || st == 6;
    // per-panel variation: real curtain walls never reflect as one flat mirror (tint, polish,
    // slightly warped panes); varied by blocks of panels at range so it does not shimmer
    vec2 pid = aa > 0.5 ? floor(g / vec2(3.0, 2.0)) : cid;
    float ph1 = hash12(pid + seed * 0.71 + 3.3), ph2 = hash12(pid.yx + seed * 1.9 + 7.1);
    float pv = uGlassVar;
    // coated curtain glass: dark body, strong tinted reflectance (metalness ~0.9 -> F0 0.3-0.5)
    vec3 glassD = (reflective ? vGlass * 0.85 + 0.08 : vGlass * 0.25) * (1.0 + (ph1 - 0.5) * 0.28 * pv);
    glassD = mix(glassD, glassD.gbr * 0.9 + glassD * 0.1, step(0.93, ph2) * 0.35 * pv); // the odd replaced pane
    vec3 glassE = inside * (1.0 - fres) * (reflective ? 0.55 : 0.85);
    if (spandrel > 0.5 && !ground) { glassE *= 0.0; glassD = vGlass * 0.35; }

    // reveal faces: lit sill, shaded head, mid-tone jambs
    float headSide = step(wb.y, fG.y) * sameCell + (1.0 - sameCell) * step(cid.y, cidG.y - 0.5);
    float sillSide = step(fG.y, wa.y) * sameCell + (1.0 - sameCell) * step(cidG.y, cid.y - 0.5);
    vec3 revealC = wallC * (headSide > 0.5 ? 0.42 : sillSide > 0.5 ? 1.02 : 0.68);

    // average for distant views
    vec3 avgD = mix(wallC, glassD, cover);
    float avgLit = uLitFrac * mix(0.7, 1.3, hash12(floor(g / vec2(6.0, 3.0)) + seed));
    vec3 avgE = cover * (vec3(0.03) * (1.0 - uNight) + avgLit * vec3(1.0, 0.82, 0.6) * (0.15 + 1.0 * uNight)) * 0.32;

    float glassM = win * (1.0 - revealSide) * (1.0 - frame);
    vec3 dD = mix(wallC, glassD, glassM);
    dD = mix(dD, revealC, revealSide);
    dD = mix(dD, frameC, frame * win);
    vec3 dE = glassE * glassM;
    float gR = (reflective ? 0.03 : 0.08) + ph2 * 0.09 * pv;
    float dR = mix(wallR, gR, glassM);
    dR = mix(dR, 0.35, frame * win);
    float dM = mix(0.0, reflective ? 0.9 : 0.6, glassM);
    dM = mix(dM, 0.5, frame * win * step(0.3, frameC.r) * (1.0 - step(0.8, frameC.r)));
    if (gblock > 0.5 && aa < 0.99) {
      // glass block: a grid of pale translucent blocks, glowing softly at night
      vec2 gbk = fract(vec2(uv.x / 0.2, uv.y / 0.2));
      float mortar = 1.0 - rectMask(gbk, vec2(0.08), vec2(0.92));
      vec3 gbC = mix(vec3(0.78, 0.86, 0.9), vec3(0.92), vnoise(uv * 9.0)) * (1.0 - mortar * 0.35);
      dD = mix(dD, gbC, gblock); dR = mix(dR, 0.12, gblock); dM = mix(dM, 0.15, gblock);
      dE += gblock * (1.0 - mortar) * vec3(1.0, 0.85, 0.65) * (0.02 + uNight * 0.35);
    }
    if (win > 0.5) fNw = N; // flat glass and smooth reveals
    if (glassM > 0.5 && reflective) fNw = normalize(N + (Tf * (ph1 - 0.5) + Bf * (ph2 - 0.5)) * 0.045 * pv); // oil-canning
    fAO = mix(wallAO, 1.0, win);
    fD = mix(dD, avgD, aa); fE = mix(dE, avgE, aa);
    float avgR = reflective ? mix(wallR, 0.05 + ph2 * 0.06 * pv, cover) : mix(wallR, 0.25, cover);
    float avgM = reflective ? cover * 0.9 : cover * 0.6;
    // glass mirrors the city and sky at full strength (the scene's environment intensity is tuned
    // for diffuse ambient light)
    fSpec = 1.0 + (reflective ? 1.8 : 0.6) * uGlassRefl * mix(glassM, cover, aa);
    fR = mix(dR, avgR, aa); fM = mix(dM, avgM, aa);
    if (reflective && aa > 0.5) fNw = normalize(N + (Tf * (ph1 - 0.5) + Bf * (ph2 - 0.5)) * 0.03 * pv * cover);
    fR = mix(fR, fR * 0.45, uWet * (1.0 - win));
  } else if (part == 1.0) {
    vec2 ruv = planarUV(vWPos, N);
    float n = vnoise(vWPos.xz * 1.3) * 0.5 + vnoise(vWPos.xz * 7.0) * 0.5;
    fD = mix(vec3(0.40, 0.40, 0.40), vec3(0.58, 0.57, 0.55), n) * (0.85 + big * 0.3);
    if (st == 5) fD = vWall * (0.75 + 0.35 * vnoise(vec2(vWPos.x * 0.5 + vWPos.z * 0.5, vWPos.y * 6.0)));
    fR = 0.92;
    if (mats.y < 254.5) {
      vec3 Tr = abs(N.y) > 0.97 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), N));
      vec3 Br = abs(N.y) > 0.97 ? vec3(0.0, 0.0, 1.0) : normalize(cross(N, Tr));
      MAT_SAMPLE(mats.y, ruv, vWall, Tr, Br, fD, fR, fAO, true)
      fR = max(fR, 0.72); // roofs are rough (tar, gravel, worn concrete): no broad sun glints
      float rw = uRoofWear;
      if (N.y < 0.97) {
        // pitched tile roofs: per-tile colour jitter, sun-bleached and dirty patches, less plastic
        vec2 tid = floor(ruv / vec2(0.32, 0.42));
        float tj = hash12(tid + seed);
        fD *= mix(1.0, 0.82 + tj * 0.32, rw);
        float patchN = fbm2(ruv * 0.35 + seed);
        fD = mix(fD, fD * vec3(0.78, 0.8, 0.72), smoothstep(0.55, 0.8, patchN) * 0.55 * rw);   // grime and lichen
        fD = mix(fD, mix(fD, vec3(dot(fD, vec3(0.333))), 0.5) * 1.12, smoothstep(0.6, 0.85, 1.0 - patchN) * 0.4 * rw); // bleached
        fD = mix(vec3(dot(fD, vec3(0.299, 0.587, 0.114))), fD, 1.0 - 0.18 * rw); // tone down saturation
      } else {
        // flat roofs: tar patches, membrane seams and dried puddle stains
        float tar = smoothstep(0.58, 0.66, fbm2(vWPos.xz * 0.18 + seed));
        fD = mix(fD, fD * 0.55, tar * 0.7 * rw);
        float seam = 1.0 - smoothstep(0.0, 0.03, abs(fract(vWPos.x * 0.95 + seed * 0.1) - 0.5) - 0.47);
        fD *= 1.0 - seam * 0.12 * rw * matNear;
        float pud = fbm2(vWPos.xz * 0.5 + 9.0);
        fD = mix(fD, fD * 1.18 + 0.02, smoothstep(0.62, 0.64, pud) * (1.0 - smoothstep(0.66, 0.7, pud)) * 0.6 * rw);
        fR = mix(fR, 0.5, tar * rw * 0.5);
      }
    } else {
      float tile = step(0.94, fract(vWPos.x * 0.5)) + step(0.94, fract(vWPos.z * 0.5));
      fD *= 1.0 - tile * 0.06;
    }
    fR = mix(fR, 0.35, uWet);
  } else if (part == 2.0 || part == 9.0 || part == 5.0) {
    // trims, ledges, parapets, slab edges: the wall material in planar mapping
    fD = vWall * (0.92 + vnoise(vWPos.xz * 0.7 + vWPos.y) * 0.12); fR = 0.75;
    if (mats.x < 254.5) {
      vec2 tuv = planarUV(vWPos, N);
      vec3 Tr = abs(N.y) > 0.97 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), N));
      vec3 Br = abs(N.y) > 0.97 ? vec3(0.0, 0.0, 1.0) : normalize(cross(N, Tr));
      MAT_SAMPLE(mats.x, tuv, vWall, Tr, Br, fD, fR, fAO, true)
    }
    if (part == 5.0 && N.y < -0.5) fD *= 0.6;
    fR = mix(fR, fR * 0.5, uWet);
  } else if (part == 3.0) {
    fD = vEmis * 0.35 + 0.1; fE = vEmis * (0.9 + 5.5 * uNeon); fR = 0.35;
  } else if (part == 4.0) {
    fD = vWall * 0.6; fM = 0.8; fR = 0.08;
  } else if (part == 7.0) {
    // planting: leafy greens; a bright wall colour (r > 0.5) blooms through as flowers
    // (bougainvillea, hibiscus) in clusters
    float n = fbm2(vWPos.xz * 0.8 + vWPos.y * 0.9);
    float leaf = vnoise(vWPos.xz * 6.0 + vWPos.y * 5.0);
    fD = mix(vec3(0.10, 0.24, 0.07), vec3(0.30, 0.45, 0.15), n) * (0.8 + leaf * 0.35); fR = 0.9;
    if (vWall.r > 0.5) {
      float bloom = smoothstep(0.45, 0.62, vnoise(vWPos.xz * 3.1 + vWPos.y * 2.7 + 5.0) * 0.6 + leaf * 0.5);
      fD = mix(fD, vWall * (0.75 + leaf * 0.35), bloom * 0.9);
    }
    fNw = normalize(fNw + vec3(leaf - 0.5, 0.0, vnoise(vWPos.zx * 6.0) - 0.5) * 0.6);
  } else if (part == 8.0) {
    fD = vWall * (0.85 + vnoise(vWPos.xz * 3.0 + vWPos.y) * 0.15); fM = 0.55; fR = 0.45;
    if (mats.x < 254.5) {
      vec2 tuv = planarUV(vWPos, N);
      vec3 Tr = abs(N.y) > 0.97 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), N));
      vec3 Br = abs(N.y) > 0.97 ? vec3(0.0, 0.0, 1.0) : normalize(cross(N, Tr));
      float r8; float ao8; vec3 c8;
      MAT_SAMPLE(7.0, tuv, vWall, Tr, Br, c8, r8, ao8, true)
      // weathered galvanised sheet: keep it rough so big curved roofs never become sun mirrors
      fD = c8; fR = max(r8, 0.62); fM = 0.25; fAO = ao8;
    }
  } else if (part == 10.0) {
    fD = vec3(0.9); fE = vEmis * (0.05 + uNight * 9.0); fR = 0.3;
  } else if (part == 11.0) {
    float code = msc.w - 1.0; float axis = floor(code / 3.0); float colr = code - axis * 3.0;
    float ph = mod(floor(vWPos.x / 125.0 + 0.5) + floor(vWPos.z / 125.0 + 0.5), 2.0) * 0.5;
    float t = fract(uTime / 30.0 + ph);
    if (axis > 0.5) t = fract(t + 0.5);
    float state = t < 0.4 ? 2.0 : (t < 0.5 ? 1.0 : 0.0);
    float on = 1.0 - step(0.5, abs(state - colr));
    vec3 lc = colr < 0.5 ? vec3(1.0, 0.08, 0.05) : (colr < 1.5 ? vec3(1.0, 0.6, 0.05) : vec3(0.1, 1.0, 0.45));
    fD = lc * 0.15; fE = lc * on * (2.0 + uNight * 5.0); fR = 0.2;
  } else if (part == 12.0) {
    vec2 bu = fract(vFuv * vec2(0.08, 0.16));
    float h = hash12(floor(vWPos.xz / 20.0));
    vec3 c1 = 0.5 + 0.5 * cos(6.2831 * (h + vec3(0.0, 0.33, 0.67)));
    vec3 c2 = 0.5 + 0.5 * cos(6.2831 * (h + 0.5 + vec3(0.0, 0.33, 0.67)));
    float shape = step(length(bu - vec2(0.3, 0.5)), 0.25) + step(0.6, bu.x) * step(abs(fract(bu.y * 4.0) - 0.5), 0.2) * step(bu.x, 0.92);
    fD = mix(c1, c2, clamp(shape, 0.0, 1.0));
    fE = fD * (0.15 + uNight * 1.6); fR = 0.5;
  }
}
`;

export function createFacadeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0, envMapIntensity: 1.0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = G.uTime; shader.uniforms.uNight = G.uNight; shader.uniforms.uLitFrac = G.uLitFrac;
    shader.uniforms.uNeon = G.uNeon; shader.uniforms.uWet = G.uWet;
    Object.assign(shader.uniforms, M);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_DECL)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_DECL)
      .replace('#include <map_fragment>', FRAG_MAIN + '\ndiffuseColor.rgb = fD;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = fR;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = fM;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(fNw, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= fAO; reflectedLight.indirectSpecular *= mix(1.0, fAO, 0.6) * fSpec;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = fE;');
  };
  m.customProgramCacheKey = () => 'facade-v9';
  return m;
}
