// Quality presets. The game also runs dynamic resolution scaling on top.
export const QUALITY_PRESETS = {
  low: {
    label: 'Low', pixelRatio: 0.75, shadowMap: 1024, shadowRange: 120, csm: 0, csmFar: 0, csmSize: 2048, bloom: false, ao: false, aa: 'fxaa', msaa: 0,
    localLights: 0, headlightShadows: false, buildingTextures: true, matSize: 512, matDataSize: 256, facadeKit: 0, houseYards: false, shopSigns: true, groundCover: false, streetDressing: false, cityReflections: false, waterReflection: 0, atmosphere: false, godRays: false, contactShadows: true, sharpen: 0.15,
    viewDistance: 2600, detailRadius: 300, palmRadius: 500, trafficCount: 26, pedCount: 50, waterSegments: 96, clouds: false,
  },
  medium: {
    label: 'Medium', pixelRatio: 1.0, shadowMap: 2048, shadowRange: 200, csm: 0, csmFar: 0, csmSize: 2048, bloom: true, ao: false, aa: 'fxaa', msaa: 0,
    localLights: 8, headlightShadows: false, buildingTextures: true, matSize: 512, matDataSize: 512, facadeKit: 1, houseYards: true, shopSigns: true, groundCover: false, streetDressing: true, cityReflections: false, waterReflection: 0, atmosphere: true, godRays: false, contactShadows: true, sharpen: 0.2,
    viewDistance: 3800, detailRadius: 380, palmRadius: 800, trafficCount: 40, pedCount: 80, waterSegments: 160, clouds: true,
  },
  high: {
    label: 'High', pixelRatio: 1.0, shadowMap: 4096, shadowRange: 300, csm: 3, csmFar: 1500, csmSize: 2048, bloom: true, ao: true, aa: 'smaa', msaa: 4,
    localLights: 16, headlightShadows: false, buildingTextures: true, matSize: 1024, matDataSize: 512, facadeKit: 2, houseYards: true, shopSigns: true, groundCover: true, streetDressing: true, cityReflections: true, waterReflection: 0.5, atmosphere: true, godRays: true, contactShadows: true, sharpen: 0.25,
    viewDistance: 5200, detailRadius: 460, palmRadius: 1100, trafficCount: 55, pedCount: 110, waterSegments: 220, clouds: true,
  },
  ultra: {
    label: 'Ultra', pixelRatio: 1.25, shadowMap: 4096, shadowRange: 400, csm: 4, csmFar: 2200, csmSize: 2048, bloom: true, ao: true, aa: 'smaa', msaa: 4,
    localLights: 24, headlightShadows: true, buildingTextures: true, matSize: 1024, matDataSize: 1024, facadeKit: 2, houseYards: true, shopSigns: true, groundCover: true, streetDressing: true, cityReflections: true, waterReflection: 0.75, atmosphere: true, godRays: true, contactShadows: true, sharpen: 0.3,
    viewDistance: 7000, detailRadius: 560, palmRadius: 1500, trafficCount: 70, pedCount: 140, waterSegments: 280, clouds: true,
  },
};
export const DEFAULT_QUALITY = 'high';
