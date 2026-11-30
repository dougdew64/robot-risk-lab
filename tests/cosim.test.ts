// Co-simulation: the two-layer controller written in C, compiled to
// WebAssembly (src/controllers/ExampleTwoLayer), drives a Modelica plant
// (ExampleRobots.ControlledAMR) run by Rumoca's steppable session.
//
// The same two layers are also written entirely in Modelica
// (ExampleRobots.TwoLayerAMR), with closed-form answers in study.test.ts.
// The C controller acts only every T = 10 ms, so it notices events up to one
// period late and acts on them up to one period late. These tests check the
// two versions agree to within what that sampling explains, and check one
// case exactly against a hand calculation for the sampled system.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as rumoca from "@cognipilot/rumoca";
import { finalValue, parseSimulation, stoppingFacts } from "../src/simulation.ts";
import { composeStudy, discoverCatalog, registerLibrary } from "../src/study.ts";
import { readLibrary } from "../scripts/library.ts";
import {
  CONTROLLER_PREFIX, controllerInputs, controllerPeriod, controllerPlant, fmi3, runCoSimulation,
  type ControllerExports, type ControllerManifest,
} from "../src/cosim.ts";

const wasm = new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"));
rumoca.initSync({ module: readFileSync(wasm) });

// The model library (src/models, in Modelica's standard package layout),
// registered with Rumoca once; then a study needs only its own few lines.
const library = readLibrary();
registerLibrary(rumoca, library);
const CATALOG = discoverCatalog(library);

const controllerDir = new URL("../src/controllers/ExampleTwoLayer/", import.meta.url);
const manifest: ControllerManifest = JSON.parse(readFileSync(new URL("modelDescription.json", controllerDir), "utf8"));
const { instance } = await WebAssembly.instantiate(readFileSync(new URL("controller.wasm", controllerDir)));
// WebAssembly doesn't describe what a module exports, so TypeScript is told.
const controller = instance.exports as unknown as ControllerExports;
const T = controllerPeriod(manifest);

/** Runs the C controller with the plant in `scenario`. Overrides use the all-Modelica robot's names. */
function cosim(scenario: string, overrides: Record<string, number> = {}) {
  const { source, model } = composeStudy(
    { scenario, robot: controllerPlant(manifest) },
    { inputs: controllerInputs(manifest) },
  );
  // The all-Modelica robot's decision-making parameters ("robot.x") are the
  // controller's ("robot.controller.x"); the body's stay with the plant.
  const body = ["robot.m", "robot.speedLimit", "robot.bumperStiffness", "robot.contactArea"];
  const renamed = Object.fromEntries(
    Object.entries(overrides).map(([k, v]) =>
      k.startsWith("robot.") && !body.includes(k) ? [CONTROLLER_PREFIX + k.slice(6), v] : [k, v],
    ),
  );
  return runCoSimulation({ rumoca, source, model, manifest, controller, overrides: renamed, tEnd: 60 });
}

/** Runs the all-Modelica two-layer robot in `scenario`. */
function modelica(scenario: string, overrides: Record<string, number> = {}) {
  const { source, model } = composeStudy({ scenario, robot: "ExampleRobots.TwoLayerAMR" });
  return parseSimulation(rumoca.simulate_model(source, model, 60, 0.001, "auto", JSON.stringify(overrides)));
}

function close(actual: number, expected: number, tolerance: number, what: string) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual}, expected ${expected} ± ${tolerance}`);
}

const NEVER = 1e9;
const CASES: [string, string, Record<string, number>][] = [
  ["person standing 6 m ahead", "ExampleScenarios.PersonAhead", { personDistance: 6, "robot.speedLimit": 1.5 }],
  ["… with a navigation fault", "ExampleScenarios.PersonAhead", { personDistance: 6, "robot.speedLimit": 1.5, "robot.navFault": 1 }],
  ["… at 2 m/s", "ExampleScenarios.PersonAhead", { personDistance: 6, "robot.speedLimit": 2, "robot.navFault": 1 }],
  ["person steps out", "ExampleScenarios.PersonStepsOut", {}],
  ["… with a navigation fault", "ExampleScenarios.PersonStepsOut", { "robot.navFault": 1 }],
];

for (const [label, scenario, overrides] of CASES) {
  test(`C controller agrees with the all-Modelica robot, within sampling: ${label}`, () => {
    const a = modelica(scenario, overrides);
    const b = cosim(scenario, overrides);
    const v0 = overrides["robot.speedLimit"] ?? 1.5;
    // Up to one period late to notice, and one more to act: at most 2T at speed v0.
    close(stoppingFacts(b, "robot.").stoppingDistance, stoppingFacts(a, "robot.").stoppingDistance, 2 * v0 * T + 1e-3, "stopping distance");
    close(stoppingFacts(b, "robot.").stoppingTime, stoppingFacts(a, "robot.").stoppingTime, 2 * T + 1e-3, "stopping time");
    for (const event of ["robot.t_navBrake", "robot.t_safetyTrip"]) {
      const ta = finalValue(a, event);
      const tb = finalValue(b, event);
      if (ta === NEVER) assert.equal(tb, NEVER, `${event} never happens`);
      else close(tb, ta, T + 1e-6, event);
    }
    assert.equal(finalValue(b, "impactSpeed") > 0, finalValue(a, "impactSpeed") > 0, "both reach the person, or neither");
  });
}

test("the sampled system matches a hand calculation exactly", () => {
  // Navigation fault, person 6 m ahead, 1.5 m/s, sampled every 10 ms.
  // The gap 6 - 1.5t first reaches 0.8 m at t = 3.4667 s, so the first sample
  // to see it is t = 3.47 s. Braking starts at the first sample at least
  // t_react = 0.1 s later, t = 3.57 s, at x = 1.5 * 3.57 = 5.355 m. It then
  // stops after 1.5^2 / (2 * 2) = 0.5625 m, at x = 5.9175 m, t = 4.32 s.
  const run = cosim("ExampleScenarios.PersonAhead", { personDistance: 6, "robot.speedLimit": 1.5, "robot.navFault": 1 });
  close(finalValue(run, "robot.t_safetyTrip"), 3.47, 1e-6, "safety trip");
  close(stoppingFacts(run, "robot.").stoppingDistance, 5.9175, 1e-6, "stopping distance");
  close(stoppingFacts(run, "robot.").stoppingTime, 4.32, 1e-6, "stopping time");
});

test("sampling makes a real difference to harm: the C controller reaches the person faster", () => {
  // Navigation fault, person 6.005 m ahead, 2 m/s.
  // Continuous: the gap reaches 0.8 m at t = 2.6025 s; braking starts 0.1 s
  // later at x = 5.405 m, 0.6 m from the person: v^2 = 4 - 4 * 0.6 = 1.6.
  // Sampled every 10 ms: the first sample to see the gap within 0.8 m is
  // t = 2.61 s; braking starts at t = 2.71 s, x = 5.42 m, 0.585 m from the
  // person: v^2 = 4 - 4 * 0.585 = 1.66. Noticing and acting at sample times
  // adds about 2% to the impact speed. Timing is part of the physics.
  const overrides = { personDistance: 6.005, "robot.speedLimit": 2, "robot.navFault": 1 };
  close(finalValue(modelica("ExampleScenarios.PersonAhead", overrides), "impactSpeed"), Math.sqrt(1.6), 1e-3, "continuous");
  close(finalValue(cosim("ExampleScenarios.PersonAhead", overrides), "impactSpeed"), Math.sqrt(1.66), 1e-3, "sampled");
});

test("the controller's WebAssembly exports FMI 3.0's co-simulation functions", () => {
  for (const name of [
    "fmi3GetVersion", "fmi3InstantiateCoSimulation", "fmi3FreeInstance", "fmi3EnterInitializationMode",
    "fmi3ExitInitializationMode", "fmi3Reset", "fmi3Terminate", "fmi3SetFloat64", "fmi3GetFloat64",
    "fmi3SetBoolean", "fmi3GetBoolean", "fmi3DoStep",
  ]) {
    assert.equal(typeof controller[name], "function", `exports ${name}`);
  }
  // fmi3GetVersion returns a C string: "3.0".
  const at = controller.fmi3GetVersion();
  const bytes = new Uint8Array(controller.memory.buffer, at, 3);
  assert.equal(new TextDecoder().decode(bytes), "3.0");
  assert.equal(manifest.fmiVersion, "3.0");
});

test("the controller follows FMI 3.0's calling sequence, addressed by value references", () => {
  const fmu = fmi3(controller);
  const vr = (name: string) => manifest.ModelVariables.find((v) => v.name === name)!.valueReference;
  fmu.instantiate();
  fmu.enterInitializationMode(0);
  // Every parameter's start value in the model description matches the C code.
  for (const p of manifest.ModelVariables.filter((v) => v.causality === "parameter" && v.type === "Float64")) {
    assert.deepEqual(fmu.getFloat64([p.valueReference]), [p.start], p.name);
  }
  fmu.exitInitializationMode();
  // An obstacle 0.5 m ahead at 1.5 m/s: inside the 0.8 m protective field, so
  // the safety layer trips at once; for its 0.1 s response time navigation
  // brakes at its maximum, 1 m/s^2.
  fmu.setFloat64([vr("distance"), vr("speed")], [0.5, 1.5]);
  assert.deepEqual(fmu.getFloat64([vr("a_cmd")]), [-1]);
  assert.deepEqual(fmu.getFloat64([vr("t_safetyTrip"), vr("t_navBrake")]), [0, 0]);
  // Ten steps of 10 ms later, the safety layer brakes at 2 m/s^2.
  for (let k = 0; k < 10; k++) fmu.doStep(k * 0.01, 0.01);
  fmu.setFloat64([vr("distance"), vr("speed")], [0.4, 1.4]);
  assert.deepEqual(fmu.getFloat64([vr("a_cmd")]), [-2]);
  // Outputs and recorded events can't be set; unknown value references are rejected.
  assert.throws(() => fmu.setFloat64([vr("a_cmd")], [0]), /FMI status 3/);
  assert.throws(() => fmu.getFloat64([99]), /FMI status 3/);
  fmu.terminate();
  fmu.freeInstance();
});

test("every catalog robot with a controller names that controller's plant", () => {
  const robots = CATALOG.robots.filter((r) => r.controller);
  assert.ok(robots.length > 0);
  for (const r of robots) {
    assert.equal(r.controller, manifest.modelName);
    assert.equal(r.model, controllerPlant(manifest));
  }
});

test("a controller's study can list its parameters, with the controller's command held at zero", () => {
  const { source, model } = composeStudy(
    { scenario: "ExampleScenarios.PersonStepsOut", robot: controllerPlant(manifest) },
    { inputs: controllerInputs(manifest), holdInputsAtZero: true },
  );
  const names = JSON.parse(rumoca.model_parameter_metadata(source, model)).map((p: { name: string }) => p.name);
  assert.ok(names.includes("robot.m") && names.includes("stepOutGap"), names.join(", "));
});

test("a controller's robot runs in every scenario in the catalog", () => {
  for (const s of CATALOG.scenarios) {
    const run = cosim(s.model);
    assert.ok(stoppingFacts(run, "robot.").stoppingTime > 0, s.model);
  }
});
