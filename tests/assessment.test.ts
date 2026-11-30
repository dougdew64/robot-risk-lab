// The assessment: measurements from a run turned into contact forces, ratings,
// outcome categories and near-miss measures (src/assessment.ts). The body
// region values and limits are PLACEHOLDERS; these tests check the method and
// the arithmetic, not the numbers' fitness.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as rumoca from "@cognipilot/rumoca";
import { parseSimulation } from "../src/simulation.ts";
import { composeStudy, discoverCatalog, parseParameters, registerLibrary } from "../src/study.ts";
import { readLibrary } from "../scripts/library.ts";
import { assess, peakContactForce, permissibleSpeed, rate, robotProperties, worst } from "../src/assessment.ts";

const wasm = new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"));
rumoca.initSync({ module: readFileSync(wasm) });

// The model library (src/models, in Modelica's standard package layout),
// registered with Rumoca once; then a study needs only its own few lines.
const library = readLibrary();
registerLibrary(rumoca, library);
const CATALOG = discoverCatalog(library);
const assessmentDir = new URL("../src/assessment/", import.meta.url);
const bodyRegions = JSON.parse(readFileSync(new URL("body-regions.json", assessmentDir), "utf8"));
const guidelines = JSON.parse(readFileSync(new URL("rating-guidelines.json", assessmentDir), "utf8"));

/** Runs a study and assesses it, using the models' defaults plus `overrides`. */
function runAndAssess(robot: string, scenario: string, overrides: Record<string, number> = {}) {
  const { source, model } = composeStudy({ robot, scenario });
  const defaults = Object.fromEntries(
    parseParameters(rumoca.model_parameter_metadata(source, model)).map((p) => [p.name, p.defaultValue]),
  );
  const run = parseSimulation(rumoca.simulate_model(source, model, 60, 0.001, "auto", JSON.stringify(overrides)));
  const bodyRegion = CATALOG.scenarios.find((s) => s.model === scenario)?.bodyRegion ?? "LowerLeg";
  return assess(run, { bodyRegion, robot: robotProperties({ ...defaults, ...overrides }) }, bodyRegions, guidelines);
}

function close(actual: number, expected: number, tolerance: number, what: string) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual}, expected ${expected} ± ${tolerance}`);
}

const lowerLeg = { effectiveMass: 70, stiffness: 60000, description: "test" };

test("peak contact force follows the transient contact model, and permissible speed inverts it", () => {
  // mu = 1 / (1/1400 + 1/70) = 66.667 kg; k = 1 / (1/50000 + 1/60000) = 27272.7 N/m.
  const mu = 1 / (1 / 1400 + 1 / 70);
  const k = 1 / (1 / 50000 + 1 / 60000);
  const force = peakContactForce({ speed: 1.5, robotMass: 1400, robotStiffness: 50000, region: lowerLeg });
  close(force, 1.5 * Math.sqrt(mu * k), 1e-9, "peak force");
  const speed = permissibleSpeed({ forceLimit: force, robotMass: 1400, robotStiffness: 50000, region: lowerLeg });
  close(speed, 1.5, 1e-12, "permissible speed");
  // Energy check: the reduced mass's kinetic energy becomes spring energy, F^2 / 2k.
  close((force * force) / (2 * k), 0.5 * mu * 1.5 * 1.5, 1e-9, "energy");
});

test("ratings follow IIHS-style boundaries: a value on a boundary gets the better rating", () => {
  // Boundaries at 0.8, 1.0 and 1.2 times the limit.
  assert.equal(rate(80, 100, guidelines), "Good");
  assert.equal(rate(80.1, 100, guidelines), "Acceptable");
  assert.equal(rate(100, 100, guidelines), "Acceptable");
  assert.equal(rate(120, 100, guidelines), "Marginal");
  assert.equal(rate(120.1, 100, guidelines), "Poor");
  assert.equal(worst(["Good", "Marginal", "Acceptable"], guidelines), "Marginal");
});

test("a heavy robot reaching a person after braking: contact, mitigated, rated by its worst measure", () => {
  // SimpleAMR (1400 kg, 2 m/s) and a person 1 m ahead: contact at sqrt(2.4) m/s
  // (study.test.ts). Peak force = sqrt(2.4) * sqrt(mu * k) = 2089 N, over 1.2
  // times the 400 N placeholder limit: Poor. Pressure = 2089 / 0.01 m^2 =
  // 208.9 kPa, about 0.1 of the 2 MPa limit: Good. The region gets the worse.
  const a = runAndAssess("ExampleRobots.SimpleAMR", "ExampleScenarios.PersonAhead");
  const expectedForce = Math.sqrt(2.4) * Math.sqrt((1 / (1 / 1400 + 1 / 70)) * (1 / (1 / 50000 + 1 / 60000)));
  assert.equal(a.outcome, "mitigated", "it slowed from 2 m/s to 1.55 m/s before contact");
  assert.ok(a.contact);
  close(a.contact.speed, Math.sqrt(2.4), 1e-3, "contact speed");
  close(a.contact.peakForce, expectedForce, 1, "peak force");
  close(a.contact.peakPressure, expectedForce / 0.01, 100, "peak pressure");
  assert.deepEqual(a.contact.ratings, { peakForce: "Poor", peakPressure: "Good" });
  assert.equal(a.contact.regionRating, "Poor");
  assert.equal(a.placeholder, true, "the assessment says its values are placeholders");
});

test("contact at full speed is not mitigated", () => {
  // Sensor range 0.5 m, person 1 m ahead: detected at 0.25 s, braking from
  // 0.55 s, but the robot reaches the person at 0.5 s, still at 2 m/s.
  const a = runAndAssess("ExampleRobots.SimpleAMR", "ExampleScenarios.PersonAhead", { "robot.sensorRange": 0.5 });
  assert.equal(a.outcome, "not mitigated");
  close(a.contact?.speed ?? 0, 2, 1e-3, "contact speed");
});

test("a near miss: the safety layer stops the robot 0.09 m short, a surrogate recorded apart from harm", () => {
  // TwoLayerAMR, navigation fault, person 6 m ahead (study.test.ts): stops 0.0875 m short.
  const a = runAndAssess("ExampleRobots.TwoLayerAMR", "ExampleScenarios.PersonAhead", {
    personDistance: 6,
    "robot.navFault": 1,
  });
  assert.equal(a.outcome, "avoided");
  assert.equal(a.contact, null);
  close(a.nearMiss.closestApproach, 0.0875, 1e-3, "closest approach");
  assert.equal(a.nearMiss.isNearMiss, true);
  assert.equal(a.nearMiss.safetyInterventions, 1);
});

test("navigation stopping 1 m short is neither contact nor near miss, and the safety layer never acts", () => {
  const a = runAndAssess("ExampleRobots.TwoLayerAMR", "ExampleScenarios.PersonAhead", { personDistance: 6 });
  assert.equal(a.outcome, "avoided");
  close(a.nearMiss.closestApproach, 1.0, 1e-3, "closest approach");
  assert.equal(a.nearMiss.isNearMiss, false);
  assert.equal(a.nearMiss.safetyInterventions, 0);
});

test("a robot without a safety layer reports no count of interventions", () => {
  const a = runAndAssess("ExampleRobots.SimpleAMR", "ExampleScenarios.PersonAhead", { personDistance: 2 });
  assert.equal(a.outcome, "avoided");
  assert.equal(a.nearMiss.safetyInterventions, null);
});

test("every scenario's body region has placeholder data and limits, and both files say they are placeholders", () => {
  assert.equal(bodyRegions.placeholder, true);
  assert.equal(guidelines.placeholder, true);
  assert.match(bodyRegions.note, /PLACEHOLDER/);
  assert.match(guidelines.note, /PLACEHOLDER/);
  for (const s of CATALOG.scenarios) {
    assert.ok(bodyRegions.regions[s.bodyRegion], `${s.model}: body region data`);
    assert.ok(guidelines.limits[s.bodyRegion], `${s.model}: limits`);
  }
});
