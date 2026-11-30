// Runs studies (a robot model placed into a scenario model) through the
// published Rumoca WebAssembly package, in Node, and checks the results
// against closed-form answers worked out by hand.
//
// SimpleAMR in PersonAhead, with sensor range R, delay t_r, deceleration a,
// speed limit v0 (it starts the scenario at that speed) and the person d metres ahead:
//   detection time  t_d = 0 if d <= R, else (d - R) / v0
//   braking starts  at t_d + t_r, after travelling v0 * (t_d + t_r)
//   stopping distance = v0 * (t_d + t_r) + v0^2 / (2a)
//   stopping time     = t_d + t_r + v0 / a
//   impact speed      = sqrt(v0^2 - 2a(d - v0(t_d + t_r))) if the robot reaches d while braking

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as rumoca from "@cognipilot/rumoca";
import { finalValue, parseSimulation, stoppingFacts } from "../src/simulation.ts";
import { checkVersions, compatible, composeStudy, discoverCatalog, packageVersions, parseParameters, registerLibrary, RUN_CONTROL_PARAMETERS } from "../src/study.ts";
import { readLibrary } from "../scripts/library.ts";

const wasm = new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"));
rumoca.initSync({ module: readFileSync(wasm) });

// The model library (src/models, in Modelica's standard package layout),
// registered with Rumoca once; then a study needs only its own few lines.
const library = readLibrary();
registerLibrary(rumoca, library);
const CATALOG = discoverCatalog(library);

const choice = { robot: "ExampleRobots.SimpleAMR", scenario: "ExampleScenarios.PersonAhead" };

/** Simulates SimpleAMR in PersonAhead with the given overrides. */
function study(overrides = {}) {
  const { source, model } = composeStudy(choice);
  return parseSimulation(rumoca.simulate_model(source, model, 60, 0.001, "auto", JSON.stringify(overrides)));
}

function close(actual: number, expected: number, tolerance: number, what: string) {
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
  // Robot: half the deceleration, half the mass, and the operator's speed
  // limit raised to 3 m/s. Scenario: the person 1 m ahead (its default, set
  // explicitly). v0 = 3, a = 1: stops at 0.9 + 4.5 = 5.4 m; at 1 m,
  // v^2 = 9 - 2*0.1 = 8.8.
  const run = study({ "robot.a_brake": 1, "robot.m": 700, "robot.speedLimit": 3, personDistance: 1 });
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

test("the study's parameters are read from the models", () => {
  const { source, model } = composeStudy(choice);
  const params = parseParameters(rumoca.model_parameter_metadata(source, model));
  const names = params.map((p) => p.name).sort();
  assert.deepEqual(names, [
    "endWhenRobotStops", "personDistance", "robot.a_brake", "robot.bumperStiffness", "robot.contactArea",
    "robot.m", "robot.sensorRange", "robot.speedLimit", "robot.t_react",
  ]);
  // endWhenRobotStops controls the run rather than describing the situation,
  // so the page doesn't offer it.
  assert.deepEqual(RUN_CONTROL_PARAMETERS, ["endWhenRobotStops"]);
  const brake = params.find((p) => p.name === "robot.a_brake");
  assert.equal(brake?.unit, "m/s2");
  assert.equal(brake?.defaultValue, 2);
  // The robot's speed is the operator's configuration (robot.speedLimit), not
  // the scenario's: the scenario has no speed parameter of its own.
  assert.throws(() => study({ robotSpeed: 3 }));
});

test("every robot in the catalog runs in every scenario in the catalog", () => {
  // Robots driven by a controller run as co-simulations: see cosim.test.ts.
  for (const scenario of CATALOG.scenarios) {
    for (const robot of CATALOG.robots.filter((r) => !r.controller)) {
      const { source, model } = composeStudy({ scenario: scenario.model, robot: robot.model });
      const run = parseSimulation(rumoca.simulate_model(source, model, 60, 0.001, "auto", "{}"));
      assert.ok(run.time.length > 1, `${robot.model} in ${scenario.model}`);
    }
  }
});

test("a study refuses names that are not Modelica class names", () => {
  assert.throws(() => composeStudy({ ...choice, robot: "x; end Study; model Evil" }));
});

// ---------------------------------------------------------------------------
// TwoLayerAMR: navigation (plans a stop `standoff` short of an obstacle at
// deceleration a_nav, up to a_navMax) plus a safety layer (protective field
// P, response time t_s, deceleration a_s). Defaults: m 600, standoff 1,
// a_nav 0.5, a_navMax 1, P 0.8, t_s 0.1, a_s 2.

const twoLayer = { robot: "ExampleRobots.TwoLayerAMR", scenario: "ExampleScenarios.PersonAhead" };
const stepsOut = { robot: "ExampleRobots.TwoLayerAMR", scenario: "ExampleScenarios.PersonStepsOut" };

/** Simulates a study given as { robot, scenario } with the given overrides. */
function run(which: { robot: string; scenario: string }, overrides: Record<string, number> = {}) {
  const { source, model } = composeStudy(which);
  return parseSimulation(rumoca.simulate_model(source, model, 60, 0.001, "auto", JSON.stringify(overrides)));
}

const NEVER = 1e9;

test("navigation alone stops the robot at its standoff distance, and the safety layer never trips", () => {
  // Person 6 m ahead, v0 = 1.5. Navigation brakes at a_nav = 0.5 once the gap
  // is 1 + 1.5^2 / (2 * 0.5) = 3.25 m, i.e. at x = 2.75 m, t = 1.8333 s.
  // It stops at x = 5 m (gap 1 m) at t = 1.8333 + 1.5 / 0.5 = 4.8333 s.
  const r = run(twoLayer, { personDistance: 6, "robot.speedLimit": 1.5 });
  const facts = stoppingFacts(r, "robot.");
  close(facts.stoppingDistance, 5.0, 1e-3, "stopping distance");
  close(facts.stoppingTime, 4.8333, 5e-3, "stopping time");
  close(finalValue(r, "robot.t_navBrake"), 1.8333, 1e-3, "navigation braking starts");
  assert.equal(finalValue(r, "robot.t_safetyTrip"), NEVER, "safety layer never trips");
  assert.equal(finalValue(r, "impactSpeed"), 0);
});

test("with a navigation fault, the safety layer alone stops the robot short of the person", () => {
  // Navigation never sees the person. The robot holds 1.5 m/s until the gap
  // is P = 0.8 m (x = 5.2 m, t = 3.4667 s), then after t_s = 0.1 s brakes at
  // 2 m/s^2: 0.15 + 1.5^2 / 4 = 0.7125 m more, stopping 0.0875 m short.
  const r = run(twoLayer, { personDistance: 6, "robot.speedLimit": 1.5, "robot.navFault": 1 });
  close(stoppingFacts(r, "robot.").stoppingDistance, 5.9125, 1e-3, "stopping distance");
  close(finalValue(r, "robot.t_safetyTrip"), 3.4667, 1e-3, "safety trip");
  assert.equal(finalValue(r, "robot.t_navBrake"), NEVER, "navigation never brakes");
  close(finalValue(r, "gap"), 0.0875, 1e-3, "final gap");
  assert.equal(finalValue(r, "impactSpeed"), 0);
});

test("the safety layer's protection depends on speed: too fast for the protective field and it reaches the person", () => {
  // As above at 2 m/s: after the trip it needs 0.2 + 4 / 4 = 1.2 m, more than
  // the 0.8 m field. Braking starts 0.6 m from the person:
  // v^2 = 4 - 2 * 2 * 0.6 = 1.6, E = 0.5 * 600 * 1.6 = 480 J.
  const r = run(twoLayer, { personDistance: 6, "robot.speedLimit": 2, "robot.navFault": 1 });
  close(finalValue(r, "impactSpeed"), Math.sqrt(1.6), 1e-3, "impact speed");
  close(finalValue(r, "impactEnergy"), 480, 1, "impact energy");
});

test("a person stepping out too close for navigation: navigation brakes, then the safety layer takes over", () => {
  // At t = 1 s the person steps out 1.5 m ahead of the robot (1.5 m/s).
  // Navigation needs 1.5^2 / (2 * 0.5) = 2.25 m/s^2 > a_navMax, so it brakes
  // at once at 1 m/s^2. That isn't enough: the gap reaches P = 0.8 m after
  // 0.7 m, with v1 = sqrt(2.25 - 1.4). Navigation keeps braking at 1 m/s^2
  // for t_s = 0.1 s, then the safety layer brakes at 2 m/s^2.
  const v1 = Math.sqrt(2.25 - 1.4);
  const tTrip = 1 + (1.5 - v1) / 1;
  const v2 = v1 - 0.1;
  const travelled = 0.7 + (v1 * 0.1 - 0.5 * 0.01) + (v2 * v2) / 4;
  const r = run(stepsOut);
  close(finalValue(r, "robot.t_navBrake"), 1.0, 1e-3, "navigation braking starts");
  close(finalValue(r, "robot.t_safetyTrip"), tTrip, 1e-3, "safety trip");
  close(finalValue(r, "gap"), 1.5 - travelled, 1e-3, "final gap");
  close(stoppingFacts(r, "robot.").stoppingTime, tTrip + 0.1 + v2 / 2, 5e-3, "stopping time");
  assert.equal(finalValue(r, "impactSpeed"), 0);
});

test("a person stepping out, with a navigation fault: the safety layer alone copes", () => {
  // The robot holds 1.5 m/s until the gap is 0.8 m (t = 1 + 0.7 / 1.5),
  // then needs 0.7125 m: it stops 1.5 - 0.7 - 0.7125 = 0.0875 m short.
  const r = run(stepsOut, { "robot.navFault": 1 });
  close(finalValue(r, "robot.t_safetyTrip"), 1 + 0.7 / 1.5, 1e-3, "safety trip");
  close(finalValue(r, "gap"), 0.0875, 1e-3, "final gap");
  assert.equal(finalValue(r, "impactSpeed"), 0);
});

test("the simple robot in the step-out scenario detects the person the moment they step out", () => {
  // Within its 5 m range at once: 0.3 s at 1.5 m/s, then 1.5^2 / 4 braking,
  // 1.0125 m in all, stopping 0.4875 m short at t = 1 + 0.3 + 0.75.
  const r = run({ robot: "ExampleRobots.SimpleAMR", scenario: "ExampleScenarios.PersonStepsOut" }, { "robot.speedLimit": 1.5 });
  close(finalValue(r, "robot.t_detect"), 1.0, 1e-3, "detection time");
  close(finalValue(r, "gap"), 0.4875, 1e-3, "final gap");
  close(stoppingFacts(r, "robot.").stoppingTime, 2.05, 5e-3, "stopping time");
});

test("a Boolean parameter is reported as Boolean, so the page can offer a checkbox", () => {
  const { source, model } = composeStudy(twoLayer);
  const params = parseParameters(rumoca.model_parameter_metadata(source, model));
  const fault = params.find((p) => p.name === "robot.navFault");
  assert.equal(fault?.boolean, true);
  assert.equal(fault?.defaultValue, 0);
  assert.equal(params.find((p) => p.name === "robot.a_nav")?.boolean, false);
});

// ---------------------------------------------------------------------------
// The library: Modelica's standard package layout, discovery and versions.

test("the library is in Modelica's standard package layout, and Rumoca reads it", () => {
  assert.ok(library["RiskLab/package.mo"], "a package is a folder with a package.mo");
  assert.match(library["ExampleRobots/SimpleAMR.mo"], /^within ExampleRobots;/, "each class is a file with a within clause");
  // Rumoca lists the registered classes, with the right hierarchy.
  type ClassEntry = { qualified_name: string; children?: ClassEntry[] };
  const names: string[] = [];
  const walk = (classes: ClassEntry[]) => classes.forEach((c) => { names.push(c.qualified_name); walk(c.children ?? []); });
  walk(JSON.parse(rumoca.list_classes()).classes);
  for (const name of ["RiskLab.Interfaces.MobileRobot", "ExampleRobots.SimpleAMR", "ExampleScenarios.PersonStepsOut"]) {
    assert.ok(names.includes(name), name);
  }
});

test("the catalog is discovered from the models, in each package's package.order", () => {
  assert.deepEqual(CATALOG.robots, [
    { model: "ExampleRobots.SimpleAMR", title: "Example: simple mobile robot" },
    { model: "ExampleRobots.TwoLayerAMR", title: "Example: navigation plus safety layer" },
    { model: "ExampleRobots.ControlledAMR", title: "Example: navigation plus safety layer, controller in C (WebAssembly)", controller: "ExampleTwoLayer" },
  ]);
  assert.deepEqual(CATALOG.scenarios, [
    { model: "ExampleScenarios.PersonAhead", title: "Example: person standing ahead", bodyRegion: "LowerLeg" },
    { model: "ExampleScenarios.PersonStepsOut", title: "Example: person steps out suddenly", bodyRegion: "LowerLeg" },
  ]);
});

test("discovery finds a newly added robot and scenario with no other change", () => {
  const extended = {
    ...library,
    "VendorX/package.mo": 'package VendorX "A vendor"\n  annotation(version = "1.0.0", uses(RiskLab(version = "0.2.0")));\nend VendorX;',
    "VendorX/Fast.mo": 'within VendorX;\nmodel Fast "VendorX: fast robot"\n  extends RiskLab.Interfaces.MobileRobot(speedLimit = 3, m = 300, bumperStiffness = 1e5, contactArea = 0.02);\nequation\n  der(x) = v;\n  der(v) = 0;\nend Fast;',
    "VendorX/Base.mo": 'within VendorX;\npartial model Base "Not a robot: partial"\n  extends RiskLab.Interfaces.MobileRobot;\nend Base;',
  };
  const catalog = discoverCatalog(extended);
  assert.ok(catalog.robots.some((r) => r.model === "VendorX.Fast" && r.title === "VendorX: fast robot"));
  assert.ok(!catalog.robots.some((r) => r.model === "VendorX.Base"), "partial models aren't robots");
});

test("a scenario must be partial, because it can't run without a robot", () => {
  const scenario = (prefix: string) => ({
    ...library,
    "InsurerY/package.mo": 'package InsurerY "An insurer"\n  annotation(version = "1.0.0", uses(RiskLab(version = "0.2.0")));\nend InsurerY;',
    "InsurerY/Wall.mo": `within InsurerY;\n${prefix}model Wall "InsurerY: wall ahead"\n  replaceable model RobotModel = RiskLab.Interfaces.MobileRobot;\n  RobotModel robot;\nequation\n  robot.obstacleDistance = 5 - robot.x;\n  annotation(__RiskLab(bodyRegion = "LowerLeg"));\nend Wall;`,
  });
  assert.ok(discoverCatalog(scenario("partial ")).scenarios.some((s) => s.model === "InsurerY.Wall"));
  assert.throws(() => discoverCatalog(scenario("")), /must be a partial model/);
});

test("every package declares its version, and the interface version it uses", () => {
  assert.deepEqual(checkVersions(library), { ExampleRobots: "0.1.0", ExampleScenarios: "0.1.0", RiskLab: "0.2.0" });
  assert.deepEqual(packageVersions(library).ExampleRobots.uses, { RiskLab: "0.2.0" });
});

test("versions are compatible under semantic versioning; before 1.0.0, every minor version may break", () => {
  assert.equal(compatible("1.4.2", "1.2.0"), true, "a newer minor version adds, without breaking");
  assert.equal(compatible("1.1.0", "1.2.0"), false, "an older minor version may lack what's needed");
  assert.equal(compatible("2.0.0", "1.2.0"), false, "a new major version breaks");
  assert.equal(compatible("0.2.5", "0.2.0"), true);
  assert.equal(compatible("0.3.0", "0.2.0"), false);
});

test("a package built against an incompatible interface version is refused", () => {
  const stale = {
    ...library,
    "ExampleRobots/package.mo": library["ExampleRobots/package.mo"].replace('RiskLab(version = "0.2.0")', 'RiskLab(version = "0.1.0")'),
  };
  assert.throws(() => checkVersions(stale), /ExampleRobots was built against RiskLab 0\.1\.0, but the library has RiskLab 0\.2\.0/);
});
