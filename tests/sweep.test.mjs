// Study plans (src/sweep.js): expanding the insurer's, vendor's and
// operator's files into runs, enforcing who may set what, and running and
// assessing a plan.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import * as rumoca from "@cognipilot/rumoca";
import { parseSimulation } from "../src/simulation.js";
import { composeStudy, parseParameters } from "../src/study.js";
import { expandPlan, generator, runPlan, summarize } from "../src/sweep.js";

const wasm = new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"));
rumoca.initSync({ module: readFileSync(wasm) });

const models = new URL("../src/models/", import.meta.url);
const library = [
  readFileSync(new URL("RiskLab.mo", models), "utf8"),
  ...["robots/", "scenarios/"].flatMap((dir) =>
    readdirSync(new URL(dir, models))
      .filter((f) => f.endsWith(".mo"))
      .map((f) => readFileSync(new URL(dir + f, models), "utf8")),
  ),
];
const plans = new URL("../src/plans/", import.meta.url);
const read = (path, base = plans) => JSON.parse(readFileSync(new URL(path, base), "utf8"));
const assessment = new URL("../src/assessment/", import.meta.url);

/** A plan and its three files, ready for expandPlan. */
function load(name) {
  const plan = read(name);
  return { plan, insurer: read(plan.insurer), vendor: read(plan.vendor), operator: read(plan.operator) };
}

const study = composeStudy(library, { robot: "ExampleRobots.TwoLayerAMR", scenario: "ExampleScenarios.PersonStepsOut" });
const parameters = parseParameters(rumoca.model_parameter_metadata(study.source, study.model));
const simulate = (overrides) =>
  parseSimulation(rumoca.simulate_model(study.source, study.model, 60, 0.001, "auto", JSON.stringify(overrides)));

function close(actual, expected, tolerance, what) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual}, expected ${expected} ± ${tolerance}`);
}

test("a deterministic plan runs every combination: 11 step-out distances x 3 decelerations x 2 payloads", () => {
  const runs = expandPlan(load("ExampleStudy.grid.json"), parameters);
  assert.equal(runs.length, 66);
  const gaps = [...new Set(runs.map((r) => r.stepOutGap))].sort((a, b) => a - b);
  assert.deepEqual(gaps, [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3]);
  assert.deepEqual([...new Set(runs.map((r) => r["robot.a_brake"]))], [1.8, 2.0, 2.2]);
  assert.deepEqual([...new Set(runs.map((r) => r["robot.m"]))], [600, 750]);
  // Parameters nobody set keep the models' defaults.
  assert.ok(runs.every((r) => r["robot.navRange"] === 8 && r["robot.speedLimit"] === 1.5));
});

test("a stochastic plan is reproducible from its seed, and stays within its ranges", () => {
  const files = load("ExampleStudy.random.json");
  const a = expandPlan(files, parameters);
  const b = expandPlan(files, parameters);
  assert.equal(a.length, 200);
  assert.deepEqual(a, b, "the same seed gives the same runs");
  for (const r of a) {
    assert.ok(r.stepOutGap >= 0.5 && r.stepOutGap <= 3);
    assert.ok(r["robot.a_brake"] >= 1.8 && r["robot.a_brake"] <= 2.2);
    assert.ok(r["robot.t_react"] >= 0.08 && r["robot.t_react"] <= 0.12);
    assert.ok(r["robot.m"] >= 550 && r["robot.m"] <= 750);
  }
  const other = expandPlan({ ...files, plan: { ...files.plan, seed: 2 } }, parameters);
  assert.notDeepEqual(a, other, "another seed gives other runs");
  // The normal distribution is centred where the vendor says.
  const mean = a.reduce((sum, r) => sum + r["robot.a_brake"], 0) / a.length;
  close(mean, 2.0, 0.03, "mean braking deceleration");
});

test("the generator is uniform enough: 10,000 draws average about 0.5", () => {
  const random = generator(7);
  let sum = 0;
  for (let i = 0; i < 10000; i++) sum += random();
  close(sum / 10000, 0.5, 0.01, "mean");
});

test("each owner may set only their own parameters", () => {
  const files = load("ExampleStudy.grid.json");
  const withInsurer = (parameters_) => ({ ...files, insurer: { ...files.insurer, parameters: parameters_ } });
  assert.throws(() => expandPlan(withInsurer({ "robot.m": 700 }), parameters), /insurer's file may not set a robot parameter/);
  assert.throws(() => expandPlan(withInsurer({ robotSpeed: 2 }), parameters), /doesn't have/);

  const vendorSets = (spec) => ({ ...files, vendor: { ...files.vendor, specifications: { ...files.vendor.specifications, ...spec } } });
  assert.throws(() => expandPlan(vendorSets({ speedLimit: 2 }), parameters), /configurable, so it's the operator's/);

  const operatorSets = (config) => ({ ...files, operator: { ...files.operator, configuration: { ...files.operator.configuration, ...config } } });
  assert.throws(() => expandPlan(operatorSets({ a_brake: 3 }), parameters), /doesn't let operators configure a_brake/);
  assert.throws(() => expandPlan(operatorSets({ speedLimit: 2.5 }), parameters), /outside the vendor's limits/);
});

test("a plan's distributions must match its method, and its files must match its robot and scenario", () => {
  const grid = load("ExampleStudy.grid.json");
  const random = load("ExampleStudy.random.json");
  assert.throws(() => expandPlan({ ...grid, insurer: random.insurer }, parameters), /deterministic plan can't use UniformDistribution/);
  assert.throws(() => expandPlan({ ...random, vendor: grid.vendor }, parameters), /stochastic plan can't use DistributionSet/);
  assert.throws(
    () => expandPlan({ ...grid, plan: { ...grid.plan, scenario: "ExampleScenarios.PersonAhead" } }, parameters),
    /insurer's file is for/,
  );
});

test("running the grid plan: every run assessed, and spot checks against hand calculations", () => {
  const runs = expandPlan(load("ExampleStudy.grid.json"), parameters);
  const results = runPlan({
    runs,
    simulate,
    bodyRegion: "LowerLeg",
    bodyRegions: read("body-regions.json", assessment),
    guidelines: read("rating-guidelines.json", assessment),
  });
  const summary = summarize(results);
  assert.equal(summary.runs, 66);
  assert.equal(summary.outcomes.avoided + summary.outcomes.mitigated + summary.outcomes.notMitigated, 66);

  const find = (gap, a, m) =>
    results.find((r) => r.overrides.stepOutGap === gap && r.overrides["robot.a_brake"] === a && r.overrides["robot.m"] === m);

  // Step-out 3 m ahead at 1.5 m/s: navigation needs 1.5^2 / (2 * 2) = 0.5625
  // m/s^2 to stop at its 1 m standoff, within its 1 m/s^2, so it stops exactly
  // there: avoided, closest approach 1 m, no near miss, no safety intervention.
  const far = find(3, 2.0, 600).assessment;
  assert.equal(far.outcome, "avoided");
  close(far.nearMiss.closestApproach, 1.0, 1e-3, "closest approach");
  assert.equal(far.nearMiss.isNearMiss, false);
  assert.equal(far.nearMiss.safetyInterventions, 0);

  // Step-out 0.5 m ahead, inside the 0.8 m protective field: the safety layer
  // trips at once. Navigation brakes at 1 m/s^2 for the 0.1 s response time
  // (0.145 m, down to 1.4 m/s), then the safety layer at 1.8 m/s^2 over the
  // remaining 0.355 m: contact at sqrt(1.96 - 3.6 * 0.355) m/s, mitigated.
  const near = find(0.5, 1.8, 750).assessment;
  assert.equal(near.outcome, "mitigated");
  close(near.contact?.speed ?? 0, Math.sqrt(1.96 - 3.6 * 0.355), 1e-3, "contact speed");
  assert.equal(summary.worstContact?.overrides, find(0.5, 1.8, 750).overrides, "the worst contact of the grid");
});
