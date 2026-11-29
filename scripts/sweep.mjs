// Runs a study plan in Node and prints a summary.
//
//   npm run sweep -- src/plans/ExampleStudy.grid.json [--out results.json]
//
// The same code runs plans in the browser (the demo page's study plans
// section): only how the files are found differs.

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import * as rumoca from "@cognipilot/rumoca";
import { parseSimulation } from "../src/simulation.js";
import { CATALOG, composeStudy, parseParameters } from "../src/study.js";
import { controllerInputs, controllerParameters, runCoSimulation } from "../src/cosim.js";
import { expandPlan, runPlan, summarize } from "../src/sweep.js";

const args = process.argv.slice(2);
const planPath = args.find((a) => !a.startsWith("--"));
const outIndex = args.indexOf("--out");
const outPath = outIndex >= 0 ? args[outIndex + 1] : null;
if (!planPath) {
  console.error("usage: npm run sweep -- <plan.json> [--out results.json]");
  process.exit(2);
}

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const root = new URL("../", import.meta.url);
rumoca.initSync({ module: readFileSync(new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"))) });

const models = new URL("src/models/", root);
const library = [
  readFileSync(new URL("RiskLab.mo", models), "utf8"),
  ...["robots/", "scenarios/"].flatMap((dir) =>
    readdirSync(new URL(dir, models)).filter((f) => f.endsWith(".mo")).map((f) => readFileSync(new URL(dir + f, models), "utf8")),
  ),
];

const plan = read(planPath);
const base = dirname(resolve(planPath));
const files = {
  plan,
  insurer: read(resolve(base, plan.insurer)),
  vendor: read(resolve(base, plan.vendor)),
  operator: read(resolve(base, plan.operator)),
};

const robot = CATALOG.robots.find((r) => r.model === plan.robot);
const scenario = CATALOG.scenarios.find((s) => s.model === plan.scenario);
if (!robot || !scenario) throw new Error("the plan's robot and scenario must be in the catalog");

let parameters, simulate;
const choice = { robot: plan.robot, scenario: plan.scenario };
if (robot.controller) {
  const dir = new URL(`src/controllers/${robot.controller}/`, root);
  const manifest = read(new URL("modelDescription.json", dir));
  const controller = (await WebAssembly.instantiate(readFileSync(new URL("controller.wasm", dir)))).instance.exports;
  const inputs = controllerInputs(manifest);
  const listing = composeStudy(library, choice, { inputs, holdInputsAtZero: true });
  parameters = [...parseParameters(rumoca.model_parameter_metadata(listing.source, listing.model)), ...controllerParameters(manifest)];
  const study = composeStudy(library, choice, { inputs });
  simulate = (overrides) => runCoSimulation({ rumoca, ...study, manifest, controller, overrides, tEnd: 60 });
} else {
  const study = composeStudy(library, choice);
  parameters = parseParameters(rumoca.model_parameter_metadata(study.source, study.model));
  simulate = (overrides) =>
    parseSimulation(rumoca.simulate_model(study.source, study.model, 60, 0.001, "auto", JSON.stringify(overrides)));
}

const runs = expandPlan(files, parameters);
const started = performance.now();
const results = runPlan({
  runs,
  simulate,
  bodyRegion: scenario.bodyRegion,
  bodyRegions: read(new URL("src/assessment/body-regions.json", root)),
  guidelines: read(new URL("src/assessment/rating-guidelines.json", root)),
  // A progress counter, redrawn in place, when there's a terminal to show it.
  onProgress: process.stderr.isTTY ? (done, total) => process.stderr.write(`\r${done}/${total} runs`) : undefined,
});
if (process.stderr.isTTY) process.stderr.write("\n");
const summary = summarize(results);

console.log(`${plan.title} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
console.log(`files: insurer ${files.insurer.name} ${files.insurer.version}, vendor ${files.vendor.name} ` +
  `${files.vendor.version}, operator ${files.operator.name} ${files.operator.version}`);
console.log(`runs: ${summary.runs}  (${plan.method}${plan.method === "stochastic" ? `, seed ${plan.seed ?? 1}` : ""})`);
console.log(`outcomes: avoided ${summary.outcomes.avoided}, mitigated ${summary.outcomes.mitigated}, ` +
  `not mitigated ${summary.outcomes.notMitigated}`);
console.log(`body-region ratings of contacts (PLACEHOLDER values): ${JSON.stringify(summary.regionRatings)}`);
console.log(`near misses (surrogate): ${summary.nearMisses}; safety-layer interventions: ${summary.safetyInterventions}`);
if (summary.worstContact) {
  const c = summary.worstContact;
  console.log(`worst contact: ${c.assessment.contact?.peakForce.toFixed(0)} N at ${c.assessment.contact?.speed.toFixed(2)} m/s, ` +
    `with ${JSON.stringify(pick(c.overrides, Object.keys(files.insurer.parameters), files))}`);
}
if (outPath) {
  writeFileSync(outPath, JSON.stringify({ plan, summary, results }, null, 2));
  console.log(`results written to ${outPath}`);
}

/** The varied parameters of a run, for printing. */
function pick(overrides, scenarioNames, { vendor, operator }) {
  const names = [...scenarioNames, ...Object.keys(vendor.specifications).map((n) => `robot.${n}`),
    ...Object.keys(operator.configuration).map((n) => `robot.${n}`)];
  return Object.fromEntries(names.map((n) => [n, +overrides[n].toFixed(3)]));
}
