// Quality presets. The game also runs dynamic resolution scaling on top.
export const QUALITY_PRESETS = {
  low: {
    label: 'Low', pixelRatio: 0.75, shadowMap: 1024, shadowRange: 120, bloom: false, ao: false, aa: 'fxaa',
    viewDistance: 2600, detailRadius: 300, palmRadius: 500, trafficCount: 26, pedCount: 50, waterSegments: 96, clouds: false,
  },
  medium: {
    label: 'Medium', pixelRatio: 1.0, shadowMap: 2048, shadowRange: 200, bloom: true, ao: false, aa: 'fxaa',
    viewDistance: 3800, detailRadius: 380, palmRadius: 800, trafficCount: 40, pedCount: 80, waterSegments: 160, clouds: true,
  },
  high: {
    label: 'High', pixelRatio: 1.0, shadowMap: 4096, shadowRange: 300, bloom: true, ao: false, aa: 'smaa',
    viewDistance: 5200, detailRadius: 460, palmRadius: 1100, trafficCount: 55, pedCount: 110, waterSegments: 220, clouds: true,
  },
  ultra: {
    label: 'Ultra', pixelRatio: 1.25, shadowMap: 4096, shadowRange: 400, bloom: true, ao: true, aa: 'smaa',
    viewDistance: 7000, detailRadius: 560, palmRadius: 1500, trafficCount: 70, pedCount: 140, waterSegments: 280, clouds: true,
  },
};
export const DEFAULT_QUALITY = 'high';
