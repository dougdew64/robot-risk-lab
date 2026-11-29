// Runs the EmergencyStop model through the published Rumoca WebAssembly
// package, in Node, and checks the result against the closed form in the
// model's header. The closed form is the independent oracle: a test that only
// checked "the simulation returned something" would pass on a wrong answer.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as rumoca from "@cognipilot/rumoca";
import { impactAt, parseSimulation, stoppingFacts } from "../src/simulation.js";

// The .wasm sits beside the package's entry module; in a browser, init() fetches it.
const wasm = new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"));
rumoca.initSync({ module: readFileSync(wasm) });

const source = readFileSync(new URL("../src/models/EmergencyStop.mo", import.meta.url), "utf8");

test("the robot stops where the closed form says it does", () => {
  const v0 = 2.0, tReact = 0.3, aBrake = 2.0;
  const raw = rumoca.simulate_model(source, "EmergencyStop", 3.0, 0.001, "auto", "{}");
  const run = parseSimulation(raw);
  const facts = stoppingFacts(run);

  const distance = v0 * tReact + (v0 * v0) / (2 * aBrake); // 1.6 m
  const time = tReact + v0 / aBrake; // 1.3 s
  assert.ok(Math.abs(facts.stoppingDistance - distance) < 1e-3,
    `stopping distance ${facts.stoppingDistance} m, closed form ${distance} m`);
  assert.ok(Math.abs(facts.stoppingTime - time) < 5e-3,
    `stopping time ${facts.stoppingTime} s, closed form ${time} s`);
});

test("a parameter override reaches the simulation", () => {
  // Halving the deceleration must lengthen the braking phase: 0.6 + 2.0 = 2.6 m.
  const raw = rumoca.simulate_model(source, "EmergencyStop", 3.0, 0.001, "auto",
    JSON.stringify({ a_brake: 1.0 }));
  const facts = stoppingFacts(parseSimulation(raw));
  assert.ok(Math.abs(facts.stoppingDistance - 2.6) < 1e-3,
    `stopping distance ${facts.stoppingDistance} m with a_brake = 1, closed form 2.6 m`);
});

test("impact speed at a person inside the stopping distance matches the closed form", () => {
  // Defaults: 0.6 m covered during the delay, then v^2 = v0^2 - 2*a*(d - 0.6).
  // A person 1.0 m ahead: v = sqrt(4 - 2*2*0.4) = sqrt(2.4) m/s.
  const run = parseSimulation(rumoca.simulate_model(source, "EmergencyStop", 3.0, 0.001, "auto", "{}"));
  const hit = impactAt(run, 1.0, 1400);
  assert.ok(hit, "a person 1.0 m ahead is inside the 1.6 m stopping distance");
  assert.ok(Math.abs(hit.speed - Math.sqrt(2.4)) < 1e-2, `impact speed ${hit.speed} m/s`);
  assert.equal(impactAt(run, 2.0, 1400), null, "a person 2.0 m ahead is never reached");
});
