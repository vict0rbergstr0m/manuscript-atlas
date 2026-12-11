import { z } from "zod";

export const sizedSettlementTypes = ["city", "town", "port", "village"] as const;
export type SizedSettlementType = typeof sizedSettlementTypes[number];
export const isSizedSettlement = (type?: string): type is SizedSettlementType =>
  sizedSettlementTypes.some((entry) => entry === type);

export const populationSchema = z.number().int().min(50).max(1000000);
export const densitySchema = z.number().min(250).max(50000);
export const settlementSettingsSchema = z.object({
  population: populationSchema.nullable().optional(),
  density: densitySchema.nullable(),
});
export type SettlementSettings = z.infer<typeof settlementSettingsSchema>;
export type SettlementValues = { population?: number | null; density?: number | null };

export const settlementDefaults: Record<SizedSettlementType, { population: number; density: number }> = {
  village: { population: 500, density: 1000 },
  town: { population: 5000, density: 5000 },
  city: { population: 30000, density: 10000 },
  port: { population: 10000, density: 7500 },
};

export function settlementSize(type: SizedSettlementType, values: SettlementValues = {}) {
  const population = values.population ?? settlementDefaults[type].population;
  const density = values.density ?? settlementDefaults[type].density;
  return { population, density, areaKm2: population / density };
}

export const densityExamples = [
  { density: 500, label: "Scattered village" },
  { density: 1000, label: "Village" },
  { density: 5000, label: "Market town" },
  { density: 15000, label: "Compact walled city" },
] as const;

export const sliderPosition = (value: number, min: number, max: number) => Math.log(value / min) / Math.log(max / min) * 100;
export const sliderValue = (position: number, min: number, max: number) => Math.round(min * (max / min) ** (position / 100));
