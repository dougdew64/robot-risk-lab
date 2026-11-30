// Study plans: running a study many times, with its uncertain inputs varied.
//
// Three owners each state their own uncertainties, in their own file, kept
// apart from the models (docs/design-questions.html, question 3):
//   insurer  - distributions over the scenario's parameters (the test suite);
//   vendor   - the robot's specifications, with tolerances, and which
//              settings an operator may configure, within what limits;
//   operator - the configuration actually used (speed limit, payload, ...).
// A plan names one file of each, a method, a number of runs and a seed.
//
// Distributions follow the vocabulary of ASAM OpenSCENARIO XML's parameter
// value distribution file, written as JSON:
//   deterministic: DistributionSet { elements }, DistributionRange { stepWidth, range }
//   stochastic:    UniformDistribution { range }, NormalDistribution
//                  { expectedValue, variance, range? }, ProbabilityDistributionSet
//                  { elements: [{ value, weight }] }
// where range is { lowerLimit, upperLimit }. A plain number is a fixed value.
// A deterministic plan runs every combination (a grid); a stochastic plan
// draws `runs` samples from a seeded generator, so a plan always produces the
// same runs. Shared by the browser worker and Node.

import { assess, robotProperties, type Assessment, type BodyRegions, type RatingGuidelines } from "./assessment.ts";
import type { ResultsAssessment } from "./credibility.ts";
import type { Run } from "./simulation.ts";

export type Range = { lowerLimit: number; upperLimit: number };
export type Distribution =
  | number
  | { DistributionSet: { elements: number[] } }
  | { DistributionRange: { stepWidth: number; range: Range } }
  | { UniformDistribution: { range: Range } }
  | { NormalDistribution: { expectedValue: number; variance: number; range?: Range } }
  | { ProbabilityDistributionSet: { elements: { value: number; weight: number }[] } };
export type InsurerFile = { owner: "insurer"; name: string; version: string; scenario: string; parameters: Record<string, Distribution> };
export type VendorFile = {
  owner: "vendor";
  name: string;
  version: string;
  robot: string;
  specifications: Record<string, Distribution>;
  configurable: Record<string, Range>;
};
export type OperatorFile = { owner: "operator"; name: string; version: string; robot: string; configuration: Record<string, Distribution> };
export type StudyPlan = {
  name: string;
  title: string;
  description: string;
  robot: string;
  scenario: string;
  insurer: string;
  vendor: string;
  operator: string;
  method: "deterministic" | "stochastic";
  runs?: number;
  seed?: number;
  contexts?: string;
  contextOfUse?: string;
  resultsAssessment?: ResultsAssessment;
};
export type ParameterLimits = { name: string; defaultValue: number; min: number | null; max: number | null };
/** One run of a plan: its parameter values, and its assessment. */
export type RunResult = { overrides: Record<string, number>; assessment: Assessment };

const DETERMINISTIC = ["DistributionSet", "DistributionRange"];
const STOCHASTIC = ["UniformDistribution", "NormalDistribution", "ProbabilityDistributionSet"];

/**
 * The robot parameters a plan's vendor and operator files set ("robot.x"):
 * the ones whose values a credibility report checks against the model's
 * verified and validated ranges.
 */
export function plannedRobotParameters({ vendor, operator }: { vendor: VendorFile; operator: OperatorFile }): string[] {
  return [...Object.keys(vendor.specifications), ...Object.keys(operator.configuration)].map((n) => `robot.${n}`);
}

/** The most runs a plan may expand to. */
export const MAX_RUNS = 10000;

/**
 * Expands a plan into its runs: one set of parameter overrides per run. Every
 * run also contains every parameter's value (defaults included), so each run
 * is a complete, concrete scenario.
 *
 * @param parameters the study's parameters (from Rumoca's metadata, plus a
 *   controller's), giving names, defaults and physical limits
 */
export function expandPlan(
  { plan, insurer, vendor, operator }: PlanFiles,
  parameters: ParameterLimits[],
): Record<string, number>[] {
  checkOwners({ plan, insurer, vendor, operator });
  const known = new Map(parameters.map((p) => [p.name, p]));

  const assigned: [string, Distribution][] = [];
  const add = (name: string, d: Distribution, who: string) => {
    if (!known.has(name)) throw new Error(`${who} sets ${name}, which this study doesn't have`);
    if (assigned.some(([n]) => n === name)) throw new Error(`${name} is set twice`);
    assigned.push([name, d]);
  };

  // The insurer sets scenario parameters only.
  for (const [name, d] of Object.entries(insurer.parameters)) {
    if (name.startsWith("robot.")) throw new Error(`the insurer's file may not set a robot parameter (${name})`);
    add(name, d, "the insurer's file");
  }
  // The vendor sets the robot's specifications, but not the settings it leaves to operators.
  for (const [name, d] of Object.entries(vendor.specifications)) {
    if (name in vendor.configurable) throw new Error(`${name} is configurable, so it's the operator's to set`);
    add(`robot.${name}`, d, "the vendor's file");
  }
  // The operator sets only what the vendor allows, within the vendor's limits.
  for (const [name, d] of Object.entries(operator.configuration)) {
    const limits = vendor.configurable[name];
    if (!limits) throw new Error(`the vendor doesn't let operators configure ${name}`);
    for (const value of extremes(d)) {
      if (value < limits.lowerLimit || value > limits.upperLimit) {
        throw new Error(`the operator's ${name} (${value}) is outside the vendor's limits ` +
          `(${limits.lowerLimit} to ${limits.upperLimit})`);
      }
    }
    add(`robot.${name}`, d, "the operator's file");
  }

  // Every distribution must suit the plan's method, and stay within the
  // models' physical limits.
  for (const [name, d] of assigned) {
    const kind = typeof d === "number" ? null : Object.keys(d)[0];
    if (kind && plan.method === "deterministic" && !DETERMINISTIC.includes(kind)) {
      throw new Error(`${name}: a deterministic plan can't use ${kind}`);
    }
    if (kind && plan.method === "stochastic" && !STOCHASTIC.includes(kind)) {
      throw new Error(`${name}: a stochastic plan can't use ${kind}`);
    }
    const p = known.get(name)!;
    for (const value of extremes(d)) {
      if ((p.min != null && value < p.min) || (p.max != null && value > p.max)) {
        throw new Error(`${name}: ${value} is outside the model's limits`);
      }
    }
  }

  const defaults = Object.fromEntries(parameters.map((p) => [p.name, p.defaultValue]));
  if (plan.method === "deterministic") {
    // Every combination of every parameter's values.
    let runs: Record<string, number>[] = [{ ...defaults }];
    for (const [name, d] of assigned) {
      const values = deterministicValues(d);
      if (runs.length * values.length > MAX_RUNS) throw new Error(`the plan has more than ${MAX_RUNS} runs`);
      runs = runs.flatMap((run) => values.map((v) => ({ ...run, [name]: v })));
    }
    return runs;
  }
  const count = plan.runs ?? 0;
  if (!(Number.isInteger(count) && count > 0 && count <= MAX_RUNS)) {
    throw new Error(`a stochastic plan needs a number of runs from 1 to ${MAX_RUNS}`);
  }
  const random = generator(plan.seed ?? 1);
  return Array.from({ length: count }, () => {
    const run: Record<string, number> = { ...defaults };
    for (const [name, d] of assigned) run[name] = sample(d, random);
    return run;
  });
}

/** A plan and the three owners' files it names. */
export type PlanFiles = { plan: StudyPlan; insurer: InsurerFile; vendor: VendorFile; operator: OperatorFile };

function checkOwners({ plan, insurer, vendor, operator }: PlanFiles) {
  if (insurer.owner !== "insurer" || vendor.owner !== "vendor" || operator.owner !== "operator") {
    throw new Error("the plan's insurer, vendor and operator files must each have the matching owner");
  }
  if (insurer.scenario !== plan.scenario) throw new Error(`the insurer's file is for ${insurer.scenario}, not ${plan.scenario}`);
  if (vendor.robot !== plan.robot) throw new Error(`the vendor's file is for ${vendor.robot}, not ${plan.robot}`);
  if (operator.robot !== plan.robot) throw new Error(`the operator's file is for ${operator.robot}, not ${plan.robot}`);
  if (plan.method !== "deterministic" && plan.method !== "stochastic") {
    throw new Error(`a plan's method is "deterministic" or "stochastic", not ${plan.method}`);
  }
}

/**
 * The values a deterministic distribution (or fixed value) takes.
 */
function deterministicValues(d: Distribution): number[] {
  if (typeof d === "number") return [d];
  if ("DistributionSet" in d) return d.DistributionSet.elements;
  if ("DistributionRange" in d) {
    const { stepWidth, range } = d.DistributionRange;
    if (!(stepWidth > 0)) throw new Error("a DistributionRange needs a positive stepWidth");
    const values: number[] = [];
    // Steps counted as integers, so floating-point sums don't drop the upper limit.
    const steps = Math.floor((range.upperLimit - range.lowerLimit) / stepWidth + 1e-9);
    for (let i = 0; i <= steps; i++) values.push(+(range.lowerLimit + i * stepWidth).toFixed(12));
    return values;
  }
  throw new Error(`${Object.keys(d)[0]} isn't deterministic`);
}

/**
 * The smallest and largest values a distribution can produce (for checking
 * limits). A normal distribution without a range is unbounded.
 */
function extremes(d: Distribution): number[] {
  if (typeof d === "number") return [d];
  if ("DistributionSet" in d) return d.DistributionSet.elements;
  if ("ProbabilityDistributionSet" in d) return d.ProbabilityDistributionSet.elements.map((e) => e.value);
  const range =
    "DistributionRange" in d ? d.DistributionRange.range
    : "UniformDistribution" in d ? d.UniformDistribution.range
    : d.NormalDistribution.range;
  return range ? [range.lowerLimit, range.upperLimit] : [-Infinity, Infinity];
}

/**
 * One sample from a stochastic distribution (or a fixed value).
 *
 * @param random uniform on [0, 1)
 */
function sample(d: Distribution, random: () => number): number {
  if (typeof d === "number") return d;
  if ("UniformDistribution" in d) {
    const { lowerLimit, upperLimit } = d.UniformDistribution.range;
    return lowerLimit + (upperLimit - lowerLimit) * random();
  }
  if ("NormalDistribution" in d) {
    const { expectedValue, variance, range } = d.NormalDistribution;
    // Truncated to the range, if given, by drawing again.
    for (let i = 0; i < 10000; i++) {
      // Box-Muller transform: two uniform samples give one normal sample.
      const z = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
      const value = expectedValue + Math.sqrt(variance) * z;
      if (!range || (value >= range.lowerLimit && value <= range.upperLimit)) return value;
    }
    throw new Error("a NormalDistribution's range is too narrow to sample");
  }
  if ("ProbabilityDistributionSet" in d) {
    const { elements } = d.ProbabilityDistributionSet;
    const total = elements.reduce((sum, e) => sum + e.weight, 0);
    let r = random() * total;
    for (const e of elements) {
      r -= e.weight;
      if (r < 0) return e.value;
    }
    return elements[elements.length - 1].value;
  }
  throw new Error(`${Object.keys(d)[0]} isn't stochastic`);
}

/**
 * A small, seeded pseudo-random generator (mulberry32), uniform on [0, 1).
 * The same seed always gives the same sequence, in any browser or in Node.
 */
export function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Runs and assesses each of a plan's runs. `simulate` runs one study, by
 * Rumoca's simulate_model or as a co-simulation.
 */
export function runPlan({ runs, simulate, bodyRegion, bodyRegions, guidelines, onProgress }: {
  runs: Record<string, number>[];
  simulate: (overrides: Record<string, number>) => Run;
  bodyRegion: string;
  bodyRegions: BodyRegions;
  guidelines: RatingGuidelines;
  onProgress?: (done: number, total: number) => void;
}): RunResult[] {
  return runs.map((overrides, i) => {
    const run = simulate(overrides);
    const assessment = assess(run, { bodyRegion, robot: robotProperties(overrides) }, bodyRegions, guidelines);
    onProgress?.(i + 1, runs.length);
    return { overrides, assessment };
  });
}

/**
 * Summarizes the assessments of a plan's runs.
 */
export function summarize(results: RunResult[]) {
  const count = (f: (r: RunResult) => boolean) => results.filter(f).length;
  const regionRatings: Record<string, number> = {};
  for (const r of results) {
    const rating = r.assessment.contact?.regionRating;
    if (rating) regionRatings[rating] = (regionRatings[rating] ?? 0) + 1;
  }
  const contacts = results.filter((r) => r.assessment.contact);
  const avoided = results.filter((r) => !r.assessment.contact);
  const byForce = [...contacts].sort(
    (a, b) => (b.assessment.contact?.peakForce ?? 0) - (a.assessment.contact?.peakForce ?? 0),
  );
  const byApproach = [...avoided].sort(
    (a, b) => a.assessment.nearMiss.closestApproach - b.assessment.nearMiss.closestApproach,
  );
  return {
    runs: results.length,
    outcomes: {
      avoided: count((r) => r.assessment.outcome === "avoided"),
      mitigated: count((r) => r.assessment.outcome === "mitigated"),
      notMitigated: count((r) => r.assessment.outcome === "not mitigated"),
    },
    regionRatings,
    nearMisses: count((r) => r.assessment.nearMiss.isNearMiss),
    safetyInterventions: results.reduce((sum, r) => sum + (r.assessment.nearMiss.safetyInterventions ?? 0), 0),
    worstContact: byForce[0] ?? null,
    closestAvoided: byApproach[0] ?? null,
  };
}
