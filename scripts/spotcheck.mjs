// Spot checks: verifying a vendor's model against physical tests, after Euro
// NCAP's virtual testing (src/spotcheck.js; docs/credibility.html).
//
//   npm run spotcheck -- predict <plan.json> --out <predictions.json>
//       The vendor: predict every run of the plan, with the versions used.
//   npm run spotcheck -- select <predictions.json> --protocol <protocol.json> --seed <seed> --out <selection.json>
//       The insurer: reveal the seed (checked against the protocol's
//       commitment) and select the runs to test physically.
//   npm run spotcheck -- synthesize <selection.json> --truth <json> --noise <n> --out <physical.json>
//       Stands in for physical testing: SYNTHETIC measurements from a
//       simulated "real" robot whose parameters differ from the vendor's
//       (e.g. --truth '{"robot.a_brake":{"scale":0.97}}'), with seeded noise.
//   npm run spotcheck -- compare <predictions.json> <physical.json> --protocol <protocol.json> --out <comparison.json>
//       Compare the measurements with the predictions, and produce the
//       evidence to add to the model's dossier.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { assess, robotProperties } from "../src/assessment.js";
import { stoppingFacts } from "../src/simulation.js";
import { compareRun, kpis, selectRuns, validationEvidence } from "../src/spotcheck.js";
import { expandPlan, generator } from "../src/sweep.js";
import { bodyRegions, guidelines, preparePlan, read } from "./plan.mjs";

const [command, ...rest] = process.argv.slice(2);
const positional = rest.filter((a, i) => !a.startsWith("--") && !rest[i - 1]?.startsWith("--"));
const option = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const required = (value, what) => {
  if (value === undefined) {
    console.error(`missing ${what}; see the usage at the top of scripts/spotcheck.mjs`);
    process.exit(2);
  }
  return value;
};
const write = (path, data) => {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  console.log(`written to ${path}`);
};
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

/** Simulates and assesses one run of a prepared plan, returning its KPIs. */
function measure(prepared, overrides) {
  const run = prepared.simulate(overrides);
  const assessment = assess(run, { bodyRegion: prepared.scenario.bodyRegion, robot: robotProperties(overrides) }, bodyRegions, guidelines);
  return kpis(stoppingFacts(run, "robot."), assessment);
}

if (command === "predict") {
  const planPath = required(positional[0], "the plan");
  const prepared = await preparePlan(planPath);
  const runs = expandPlan(prepared.files, prepared.parameters);
  const predictions = runs.map((parameters, run) => ({ run, parameters, kpis: measure(prepared, parameters) }));
  write(required(option("out"), "--out"), {
    comment: "A vendor's predictions for every run of a study plan, submitted before the spot checks are selected.",
    plan: planPath,
    model: prepared.plan.robot,
    versions: { packages: prepared.versions, controller: prepared.controllerVersion },
    predictions,
  });
} else if (command === "select") {
  const predictionsPath = required(positional[0], "the predictions");
  const predictions = read(predictionsPath);
  const protocol = read(required(option("protocol"), "--protocol"));
  const seed = required(option("seed"), "--seed");
  const selected = await selectRuns(protocol, predictions.predictions.length, seed);
  write(required(option("out"), "--out"), {
    comment: "The runs selected for physical testing by the revealed seed. Anyone can check the seed against the protocol's commitment and repeat the selection.",
    protocol: `${protocol.name} ${protocol.version}`,
    seed,
    predictions: predictionsPath,
    predictionsSha256: sha256(predictionsPath),
    plan: predictions.plan,
    runs: selected.map((run) => ({ run, parameters: predictions.predictions[run].parameters })),
  });
} else if (command === "synthesize") {
  const selection = read(required(positional[0], "the selection"));
  const truth = JSON.parse(required(option("truth"), "--truth"));
  const noiseSeed = Number(option("noise") ?? 1);
  const prepared = await preparePlan(selection.plan);
  const random = generator(noiseSeed);
  // Normal noise (Box-Muller), as a measurement would have.
  const noise = (sd) => sd * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const NOISE = { stoppingDistance: 0.01, stoppingTime: 0.01, contactSpeed: 0.02, closestApproach: 0.01 };
  const measurements = selection.runs.map(({ run, parameters }) => {
    const real = { ...parameters };
    for (const [name, change] of Object.entries(truth)) {
      if (!(name in real)) throw new Error(`the truth changes ${name}, which the runs don't have`);
      real[name] = real[name] * (change.scale ?? 1) + (change.add ?? 0);
    }
    const exact = measure(prepared, real);
    const measured = { ...exact };
    for (const [kpi, sd] of Object.entries(NOISE)) measured[kpi] = Math.max(0, exact[kpi] + noise(sd));
    return { run, parameters, kpis: measured };
  });
  write(required(option("out"), "--out"), {
    comment: "SYNTHETIC measurements standing in for physical tests. No real robot was tested: these come from simulating a hypothetical 'real' robot whose parameters differ from the vendor's as given in truth, with normal measurement noise of the given standard deviations.",
    synthetic: true,
    truth,
    noise: { seed: noiseSeed, standardDeviations: NOISE },
    selection: positional[0],
    measurements,
  });
} else if (command === "compare") {
  const predictions = read(required(positional[0], "the predictions"));
  const physical = read(required(positional[1], "the physical measurements"));
  const protocol = read(required(option("protocol"), "--protocol"));
  // The predictions must come from the model as it is now.
  const prepared = await preparePlan(predictions.plan);
  if (JSON.stringify(prepared.versions) !== JSON.stringify(predictions.versions.packages) ||
      prepared.controllerVersion !== predictions.versions.controller) {
    throw new Error("the predictions were made with other model versions than the library's");
  }
  const points = physical.measurements.map(({ run, parameters, kpis: measured }) => {
    const result = compareRun(predictions.predictions[run].kpis, measured, protocol);
    return { run, parameters, pass: result.pass, kpis: result.kpis };
  });
  const evidence = validationEvidence({
    id: `S-${protocol.name}-${new Date().toISOString().slice(0, 10)}`,
    protocol,
    plan: predictions.plan,
    date: new Date().toISOString().slice(0, 10),
    synthetic: physical.synthetic === true,
    points: points.map(({ run, parameters, pass }) => ({ run, parameters, pass })),
  });
  for (const p of points) {
    const failed = Object.entries(p.kpis).filter(([, k]) => !k.pass).map(([name]) => name);
    console.log(`run ${p.run}: ${p.pass ? "pass" : `FAIL (${failed.join(", ")})`}`);
  }
  console.log(`${points.filter((p) => p.pass).length} of ${points.length} passed${physical.synthetic ? " (SYNTHETIC test data)" : ""}`);
  write(required(option("out"), "--out"), {
    comment: "Spot-check comparisons. evidence is the item to add to the model's dossier.",
    protocol: `${protocol.name} ${protocol.version}`,
    predictions: positional[0],
    physical: positional[1],
    synthetic: physical.synthetic === true,
    points,
    evidence,
  });
} else {
  console.error("usage: npm run spotcheck -- predict | select | synthesize | compare (see scripts/spotcheck.mjs)");
  process.exit(2);
}
