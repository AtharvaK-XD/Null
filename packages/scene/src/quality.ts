/** Quality tiers (master prompt §28.1). */
export type QualityTierName = 'ultra' | 'high' | 'medium' | 'mobile' | 'low';

export interface QualityTier {
  name: QualityTierName;
  dpr: [number, number];
  transmissionSamples: number; // 0 → physical fallback
  coreSteps: number;
  reflectorRes: number; // 0 → env only
  ao: 'full' | 'half' | 'off';
  dof: boolean;
  bloomIntensity: number;
  volumetric: boolean;
  dust: number;
  accretion: number;
  pointLights: number;
  contactShadows: number;
  chromatic: boolean;
  grain: number;
}

export const TIERS: Record<QualityTierName, QualityTier> = {
  ultra: { name: 'ultra', dpr: [1, 2], transmissionSamples: 10, coreSteps: 48, reflectorRes: 1024, ao: 'full', dof: true, bloomIntensity: 0.9, volumetric: true, dust: 1200, accretion: 4000, pointLights: 8, contactShadows: 512, chromatic: true, grain: 0.035 },
  high: { name: 'high', dpr: [1, 1.75], transmissionSamples: 6, coreSteps: 32, reflectorRes: 768, ao: 'full', dof: true, bloomIntensity: 0.9, volumetric: true, dust: 800, accretion: 2500, pointLights: 6, contactShadows: 512, chromatic: true, grain: 0.035 },
  medium: { name: 'medium', dpr: [1, 1.5], transmissionSamples: 4, coreSteps: 20, reflectorRes: 512, ao: 'half', dof: false, bloomIntensity: 0.85, volumetric: false, dust: 400, accretion: 1500, pointLights: 4, contactShadows: 256, chromatic: false, grain: 0.03 },
  mobile: { name: 'mobile', dpr: [1, 2], transmissionSamples: 3, coreSteps: 12, reflectorRes: 256, ao: 'off', dof: false, bloomIntensity: 0.6, volumetric: false, dust: 120, accretion: 600, pointLights: 3, contactShadows: 128, chromatic: false, grain: 0.02 },
  low: { name: 'low', dpr: [0.75, 1], transmissionSamples: 0, coreSteps: 8, reflectorRes: 0, ao: 'off', dof: false, bloomIntensity: 0.6, volumetric: false, dust: 0, accretion: 300, pointLights: 2, contactShadows: 0, chromatic: false, grain: 0.02 },
};

export const TIER_ORDER: QualityTierName[] = ['low', 'mobile', 'medium', 'high', 'ultra'];

export const stepTier = (t: QualityTierName, dir: 1 | -1): QualityTierName => {
  const i = TIER_ORDER.indexOf(t);
  return TIER_ORDER[Math.max(0, Math.min(TIER_ORDER.length - 1, i + dir))] as QualityTierName;
};
