// Runs studies (a robot model placed into a scenario model) through the
// published Rumoca WebAssembly package, in Node, and checks the results
// against closed-form answers worked out by hand.
//
// SimpleAMR in PersonAhead, with sensor range R, delay t_r, deceleration a,
// starting speed v0 and the person d metres ahead:
//   detection time  t_d = 0 if d <= R, else (d - R) / v0
//   braking starts  at t_d + t_r, after travelling v0 * (t_d + t_r)
//   stopping distance = v0 * (t_d + t_r) + v0^2 / (2a)
//   stopping time     = t_d + t_r + v0 / a
//   impact speed      = sqrt(v0^2 - 2a(d - v0(t_d + t_r))) if the robot reaches d while braking

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import * as rumoca from "@cognipilot/rumoca";
import { finalValue, parseSimulation, stoppingFacts } from "../src/simulation.js";
import { CATALOG, composeStudy, parseParameters } from "../src/study.js";

const wasm = new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"));
rumoca.initSync({ module: readFileSync(wasm) });

// The library: the shared interfaces plus every robot and scenario file.
// The browser app gathers the same files (see src/App.tsx).
const models = new URL("../src/models/", import.meta.url);
const library = [
  readFileSync(new URL("RiskLab.mo", models), "utf8"),
  ...["robots/", "scenarios/"].flatMap((dir) =>
    readdirSync(new URL(dir, models))
      .filter((f) => f.endsWith(".mo"))
      .map((f) => readFileSync(new URL(dir + f, models), "utf8")),
  ),
];

const choice = { robot: "ExampleRobots.SimpleAMR", scenario: "ExampleScenarios.PersonAhead" };

/** Simulates SimpleAMR in PersonAhead with the given overrides. */
function study(overrides = {}) {
  const { source, model } = composeStudy(library, choice);
  return parseSimulation(rumoca.simulate_model(source, model, 60, 0.001, "auto", JSON.stringify(overrides)));
}

function close(actual, expected, tolerance, what) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${what}: ${actual}, closed form ${expected}`);
}

test("with the defaults, the robot stops where the closed form says and reaches the person", () => {
  // Person 1 m ahead, within the 5 m sensor range: detected at once.
  const run = study();
  const facts = stoppingFacts(run, "robot.");
  close(facts.stoppingDistance, 1.6, 1e-3, "stopping distance");
  close(facts.stoppingTime, 1.3, 5e-3, "stopping time");
  close(finalValue(run, "impactSpeed"), Math.sqrt(2.4), 1e-3, "impact speed");
  close(finalValue(run, "impactEnergy"), 0.5 * 1400 * 2.4, 1, "impact energy");
});

test("a person beyond the stopping distance is never reached", () => {
  const run = study({ personDistance: 2 });
  close(stoppingFacts(run, "robot.").stoppingDistance, 1.6, 1e-3, "stopping distance");
  assert.equal(finalValue(run, "impactSpeed"), 0);
  assert.equal(finalValue(run, "impactEnergy"), 0);
});

test("robot parameters and scenario parameters can both be overridden", () => {
  // Robot: half the deceleration, half the mass. Scenario: faster start.
  // v0 = 3, a = 1: stops at 0.9 + 4.5 = 5.4 m; at 1 m, v^2 = 9 - 2*0.1 = 8.8.
  const run = study({ "robot.a_brake": 1, "robot.m": 700, robotSpeed: 3 });
  close(stoppingFacts(run, "robot.").stoppingDistance, 5.4, 1e-3, "stopping distance");
  close(finalValue(run, "impactSpeed"), Math.sqrt(8.8), 1e-3, "impact speed");
  close(finalValue(run, "impactEnergy"), 0.5 * 700 * 8.8, 1, "impact energy");
});

test("a person beyond sensor range is detected only once in range", () => {
  // R = 1.5, d = 3: detected at t = 0.75 after 1.5 m; braking from 2.1 m;
  // stops at 2.1 + 1 = 3.1 m, at t = 2.05; at 3 m, v^2 = 4 - 4*0.9 = 0.4.
  const run = study({ personDistance: 3, "robot.sensorRange": 1.5 });
  const facts = stoppingFacts(run, "robot.");
  close(facts.stoppingDistance, 3.1, 1e-3, "stopping distance");
  close(facts.stoppingTime, 2.05, 5e-3, "stopping time");
  close(finalValue(run, "robot.t_detect"), 0.75, 1e-3, "detection time");
  close(finalValue(run, "impactSpeed"), Math.sqrt(0.4), 1e-3, "impact speed");
});

test("the scenario ends the run once the robot has stopped", () => {
  const run = study();
  close(run.time[run.time.length - 1], 1.3, 5e-3, "end of run");
});

test("the study's parameters are read from the models, and the scenario's settings are hidden", () => {
  const { source, model } = composeStudy(library, choice);
  const params = parseParameters(rumoca.model_parameter_metadata(source, model));
  const names = params.map((p) => p.name).sort();
  assert.deepEqual(names, [
    "personDistance", "robot.a_brake", "robot.m", "robot.sensorRange", "robot.t_react", "robotSpeed",
  ]);
  const brake = params.find((p) => p.name === "robot.a_brake");
  assert.equal(brake?.unit, "m/s2");
  assert.equal(brake?.defaultValue, 2);
  // robot.v0 is set by the scenario (`final v0 = robotSpeed`), so it cannot be overridden.
  assert.throws(() => study({ "robot.v0": 9 }));
});

test("every robot in the catalog runs in every scenario in the catalog", () => {
  for (const scenario of CATALOG.scenarios) {
    for (const robot of CATALOG.robots) {
      const { source, model } = composeStudy(library, { scenario: scenario.model, robot: robot.model });
      const run = parseSimulation(rumoca.simulate_model(source, model, 60, 0.001, "auto", "{}"));
      assert.ok(run.time.length > 1, `${robot.model} in ${scenario.model}`);
    }
  }
});

test("a study refuses names that are not Modelica class names", () => {
  assert.throws(() => composeStudy(library, { ...choice, robot: "x; end Study; model Evil" }));
});
