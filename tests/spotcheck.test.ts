// Spot checks (src/spotcheck.ts, scripts/spotcheck.ts): the seed commitment,
// the random selection, comparing measurements with predictions, and the
// evidence they give a model's dossier.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { commitment, compareRun, kpis, selectRuns, validationEvidence, type SpotCheckProtocol } from "../src/spotcheck.ts";
import { checkDossier, dossiersByModel, type Evidence } from "../src/credibility.ts";
import { checkVersions, discoverCatalog } from "../src/study.ts";
import { assess, robotProperties } from "../src/assessment.ts";
import { stoppingFacts } from "../src/simulation.ts";
import { readController, readDossiers, readLibrary, readStandard } from "../scripts/library.ts";
import { bodyRegions, guidelines, preparePlan } from "../scripts/plan.ts";

/** A JSON file's contents. (`any`: TypeScript can't know what a file holds.) */
const read = (path: string): any => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
type SelectedRun = { run: number; parameters: Record<string, number> };
const protocol: SpotCheckProtocol = read("../src/plans/insurer/ExampleInsurer.spotchecks.json");
const example = "../src/plans/spotchecks/ExampleStudy.grid/";
const SEED = "example-seed-published-for-the-demo";

test("the commitment fixes the seed without revealing it", async () => {
  assert.equal(await commitment(SEED), protocol.seedCommitment);
  assert.notEqual(await commitment("example-seed-published-for-the-demo."), protocol.seedCommitment, "any change shows");
  assert.match(protocol.seedCommitment, /^[0-9a-f]{64}$/, "a SHA-256 hash");
});

test("the revealed seed selects the same runs every time, and a wrong seed is refused", async () => {
  const a = await selectRuns(protocol, 66, SEED);
  assert.deepEqual(a, await selectRuns(protocol, 66, SEED));
  assert.equal(a.length, protocol.count);
  assert.equal(new Set(a).size, a.length, "distinct runs");
  assert.ok(a.every((r) => r >= 0 && r < 66));
  await assert.rejects(selectRuns(protocol, 66, "a guess"), /doesn't match the protocol's commitment/);
  // The example selection is the one this seed gives.
  assert.deepEqual(read(`${example}selection.json`).runs.map((r: SelectedRun) => r.run), a);
});

test("comparison: within tolerance passes, outside fails, and the outcome category must match exactly", () => {
  const predicted = { stoppingDistance: 2.0, stoppingTime: 2.0, contactSpeed: 0, closestApproach: 0.5, outcome: "avoided" };
  const within = compareRun(predicted, { ...predicted, stoppingDistance: 2.1, closestApproach: 0.45 }, protocol);
  assert.equal(within.pass, true);
  assert.equal(within.kpis.stoppingDistance.pass, true, "0.1 m difference, 0.1 m tolerance");
  const outside = compareRun(predicted, { ...predicted, stoppingDistance: 2.11 }, protocol);
  assert.equal(outside.pass, false);
  const other = compareRun(predicted, { ...predicted, outcome: "mitigated" }, protocol);
  assert.equal(other.kpis.outcome.pass, false);
});

test("the example: five runs pass against synthetic data, recorded as synthetic evidence in the dossier", () => {
  const comparison = read(`${example}comparison.json`);
  assert.equal(comparison.synthetic, true);
  assert.equal(comparison.points.length, 5);
  assert.ok(comparison.points.every((p: { pass: boolean }) => p.pass));
  const physical = read(`${example}physical.synthetic.json`);
  assert.equal(physical.synthetic, true);
  assert.match(physical.comment, /SYNTHETIC/);
  const dossier = dossiersByModel(readDossiers())["ExampleRobots.TwoLayerAMR"];
  const evidence = dossier.evidence.find((e) => e.kind === "validation-test")!;
  assert.equal(evidence.synthetic, true);
  assert.equal(evidence.result, "pass");
  assert.equal(dossier.capabilityAssessment.factors.validation.level, 1, "synthetic data doesn't raise validation");
});

test("the example's predictions were made by the library's current model versions", () => {
  const predictions = read(`${example}predictions.json`);
  assert.deepEqual(predictions.versions.packages, checkVersions(readLibrary()));
  assert.equal(predictions.predictions.length, 66);
});

test("a much weaker real robot fails its spot checks, but only where the safety layer brakes", async () => {
  // A "real" robot braking 20% weaker than the vendor claims. Where the person
  // steps out 2.5 m ahead, navigation stops the robot gently, the safety
  // layer never brakes, and the weakness doesn't show: which runs are checked
  // matters, which is why the selection must be unpredictable.
  const prepared = await preparePlan(new URL("../src/plans/ExampleStudy.grid.json", import.meta.url).pathname);
  const predictions = read(`${example}predictions.json`);
  const measure = (overrides: Record<string, number>) => {
    const run = prepared.simulate(overrides);
    const a = assess(run, { bodyRegion: prepared.scenario.bodyRegion, robot: robotProperties(overrides) }, bodyRegions, guidelines);
    return kpis(stoppingFacts(run, "robot."), a);
  };
  const selected: SelectedRun[] = read(`${example}selection.json`).runs;
  const results = selected.map(({ run, parameters }) => {
    const weak = { ...parameters, "robot.a_brake": parameters["robot.a_brake"] * 0.8 };
    return { run, gap: parameters.stepOutGap, ...compareRun(predictions.predictions[run].kpis, measure(weak), protocol) };
  });
  assert.ok(results.some((r) => !r.pass), "some runs fail");
  assert.ok(results.filter((r) => r.gap === 2.5).every((r) => r.pass), "far step-outs don't reveal it");
});

test("the dossier rules: synthetic evidence can't raise validation, real evidence can, and a failure must be fixed", async () => {
  const library = readLibrary();
  const { manifest } = await readController("ExampleTwoLayer");
  const context = {
    standard: readStandard(),
    catalog: discoverCatalog(library),
    versions: checkVersions(library),
    controllerVersions: { ExampleTwoLayer: manifest.version },
  };
  const base = dossiersByModel(readDossiers())["ExampleRobots.TwoLayerAMR"];
  const withValidation = (evidence: Evidence) => {
    const d = structuredClone(base);
    d.evidence.push(evidence);
    d.capabilityAssessment.factors.validation = { level: 2, evidence: [evidence.id], rationale: "x" };
    return d;
  };
  const points = [{ run: 1, parameters: {}, pass: true }];
  const synthetic = validationEvidence({ id: "S1", protocol, plan: "p", date: "2026-11-29", synthetic: true, points });
  assert.match(checkDossier(withValidation(synthetic), context).join("\n"), /need a passed spot check against real \(not synthetic\) tests/);
  const real = validationEvidence({ id: "S1", protocol, plan: "p", date: "2026-11-29", synthetic: false, points });
  assert.deepEqual(checkDossier(withValidation(real), context), []);
  const failed = validationEvidence({ id: "S2", protocol, plan: "p", date: "2026-11-29", synthetic: false, points: [{ run: 1, parameters: {}, pass: false }] });
  const d = structuredClone(base);
  d.evidence.push(failed);
  assert.match(checkDossier(d, context).join("\n"), /a spot check failed, so the model must be revised/);
});
