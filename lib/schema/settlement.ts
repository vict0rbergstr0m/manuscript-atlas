import { z } from "zod";

export const sizedSettlementTypes = ["city", "town", "port", "village"] as const;
export type SizedSettlementType = typeof sizedSettlementTypes[number];
export const isSizedSettlement = (type?: string): type is SizedSettlementType =>
  sizedSettlementTypes.some((entry) => entry === type);

export const populationSchema = z.number().int().min(50).max(1000000);
export const densitySchema = z.number().min(250).max(50000);

/** How a city's streets are laid out; organic is the winding medieval default. */
export const streetLayouts = ["organic", "grid", "radial", "mixed"] as const;
export type StreetLayout = typeof streetLayouts[number];
export const wallStyles = ["auto", "none", "palisade", "stone", "double"] as const;
export type WallStyle = typeof wallStyles[number];
export const outskirtsLevels = ["auto", "none", "some", "many"] as const;
export type Outskirts = typeof outskirtsLevels[number];
/** The water of a city: what the world gives it, a river through it, a coast or a lake shore on one side, or none. */
export const waterModes = ["auto", "river", "coast", "lake", "none"] as const;
export type WaterMode = typeof waterModes[number];
export const waterSides = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export type WaterSide = typeof waterSides[number];
/** How well off a quarter is: rich quarters have wide plots and mansions, poor ones crooked huts and shacks; common is the default. */
export const quarterKinds = ["rich", "common", "poor"] as const;
export type QuarterKind = typeof quarterKinds[number];
export const mainStreetsSchema = z.number().int().min(2).max(8);
export const gatesSchema = z.number().int().min(0).max(8);
/** How smooth a wall is drawn: 0 follows the ground's own rugged edge (and is what nothing stored means), 100 is the rounded shape that holds what is inside. */
export const wallShapeSchema = z.number().int().min(0).max(100);

/** What is stored for a city's plan. Nothing stored is today's plan: organic streets, the automatic wall, the roads' own gates and outskirts. */
export type CityPlanValues = { streets?: StreetLayout; mainStreets?: number; wall?: WallStyle; gates?: number; outskirts?: Outskirts; water?: WaterMode; waterSide?: WaterSide; wallShape?: number; quarter?: QuarterKind; ruined?: boolean };
export const planFields = {
  streets: z.enum(streetLayouts).optional(), mainStreets: mainStreetsSchema.optional(), wall: z.enum(wallStyles).optional(),
  gates: gatesSchema.optional(), outskirts: z.enum(outskirtsLevels).optional(),
  water: z.enum(waterModes).optional(), waterSide: z.enum(waterSides).optional(), wallShape: wallShapeSchema.optional(),
  quarter: z.enum(quarterKinds).optional(), ruined: z.boolean().optional(),
};
export const planKeys = ["streets", "mainStreets", "wall", "gates", "outskirts", "water", "waterSide", "wallShape", "quarter", "ruined"] as const;
/** Layout fields as an edit carries them: null puts one back to its default. */
const planEdit = {
  streets: z.enum(streetLayouts).nullable().optional(), mainStreets: mainStreetsSchema.nullable().optional(), wall: z.enum(wallStyles).nullable().optional(),
  gates: gatesSchema.nullable().optional(), outskirts: z.enum(outskirtsLevels).nullable().optional(),
  water: z.enum(waterModes).nullable().optional(), waterSide: z.enum(waterSides).nullable().optional(), wallShape: wallShapeSchema.nullable().optional(),
  quarter: z.enum(quarterKinds).nullable().optional(), ruined: z.boolean().nullable().optional(),
};

export const settlementSettingsSchema = z.object({
  population: populationSchema.nullable().optional(),
  density: densitySchema.nullable().optional(),
  ...planEdit,
});
export type SettlementSettings = z.infer<typeof settlementSettingsSchema>;
export type SettlementValues = { population?: number | null; density?: number | null } & CityPlanValues;

const planDefaults: Record<typeof planKeys[number], unknown> = { streets: "organic", mainStreets: undefined, wall: "auto", gates: undefined, outskirts: "auto", water: "auto", waterSide: undefined, wallShape: 0, quarter: "common", ruined: false };
/** Sets the plan fields an edit names. A null, or the value that is already the default, leaves nothing stored. */
export function applyPlan(target: Record<string, unknown>, settings: Partial<Record<typeof planKeys[number], unknown>>) {
  for (const key of planKeys) {
    const value = settings[key];
    if (value === undefined) continue;
    if (value === null || value === planDefaults[key]) delete target[key];
    else target[key] = value;
  }
}
/** The plan fields that are set, for copying from one place to another. */
export const planOf = (values: CityPlanValues): CityPlanValues => Object.fromEntries(planKeys.flatMap((key) => values[key] === undefined ? [] : [[key, values[key]]]));
/** The plan a city is drawn from: every field settled. */
export function cityPlan(values: CityPlanValues = {}) {
  return { streets: values.streets ?? "organic", mainStreets: values.mainStreets, wall: values.wall ?? "auto", gates: values.gates ?? 0, outskirts: values.outskirts ?? "auto", water: values.water ?? "auto", waterSide: values.waterSide, wallShape: values.wallShape ?? 0, quarter: values.quarter ?? "common", ruined: values.ruined ?? false } as const;
}
export type CityPlan = ReturnType<typeof cityPlan>;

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
