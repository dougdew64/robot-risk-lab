// Runs a study plan in Node and prints a summary.
//
//   npm run sweep -- src/plans/ExampleStudy.grid.json [--out results.json]
//
// The same code runs plans in the browser (the demo page's study plans
// section): only how the files are found differs.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import * as rumoca from "@cognipilot/rumoca";
import { parseSimulation } from "../src/simulation.js";
import { checkVersions, composeStudy, discoverCatalog, parseParameters, registerLibrary } from "../src/study.js";
import { readController, readDossiers, readLibrary, readStandard } from "./library.mjs";
import { controllerInputs, controllerParameters, runCoSimulation } from "../src/cosim.js";
import { expandPlan, plannedRobotParameters, runPlan, summarize } from "../src/sweep.js";
import { credibilityReport, dossiersByModel } from "../src/credibility.js";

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

const library = readLibrary();
const versions = checkVersions(library);
registerLibrary(rumoca, library);
const CATALOG = discoverCatalog(library);

const plan = read(planPath);
const base = dirname(resolve(planPath));
const files = {
  plan,
  insurer: read(resolve(base, plan.insurer)),
  vendor: read(resolve(base, plan.vendor)),
  operator: read(resolve(base, plan.operator)),
  contexts: plan.contexts ? read(resolve(base, plan.contexts)) : null,
};

const robot = CATALOG.robots.find((r) => r.model === plan.robot);
const scenario = CATALOG.scenarios.find((s) => s.model === plan.scenario);
if (!robot || !scenario) throw new Error("the plan's robot and scenario must be in the catalog");

let parameters, simulate;
let controllerVersion = null;
const choice = { robot: plan.robot, scenario: plan.scenario };
if (robot.controller) {
  const { manifest, controller } = await readController(robot.controller);
  controllerVersion = `${manifest.modelName} ${manifest.version}`;
  const inputs = controllerInputs(manifest);
  const listing = composeStudy(choice, { inputs, holdInputsAtZero: true });
  parameters = [...parseParameters(rumoca.model_parameter_metadata(listing.source, listing.model)), ...controllerParameters(manifest)];
  const study = composeStudy(choice, { inputs });
  simulate = (overrides) => runCoSimulation({ rumoca, ...study, manifest, controller, overrides, tEnd: 60 });
} else {
  const study = composeStudy(choice);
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
const bodyRegions = read(new URL("src/assessment/body-regions.json", root));
const guidelines = read(new URL("src/assessment/rating-guidelines.json", root));
const credibility = files.contexts && plan.contextOfUse && plan.resultsAssessment
  ? credibilityReport({
      standard: readStandard(),
      contexts: files.contexts,
      contextOfUse: plan.contextOfUse,
      dossier: dossiersByModel(readDossiers())[plan.robot],
      model: plan.robot,
      resultsAssessment: plan.resultsAssessment,
      method: plan.method,
      runs,
      planned: plannedRobotParameters(files),
      placeholders: bodyRegions.placeholder || guidelines.placeholder,
    })
  : null;

console.log(`${plan.title} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
console.log(`files: insurer ${files.insurer.name} ${files.insurer.version}, vendor ${files.vendor.name} ` +
  `${files.vendor.version}, operator ${files.operator.name} ${files.operator.version}`);
console.log(`models: ${Object.entries(versions).map(([p, v]) => `${p} ${v}`).join(", ")}` +
  (controllerVersion ? `; controller ${controllerVersion}` : ""));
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
if (credibility) {
  const colour = { G: "green", Y: "yellow", R: "red" }[credibility.criticality];
  console.log(`\ncredibility (NASA-STD-7009B), context of use: ${credibility.contextOfUse} ` +
    `(consequence ${credibility.context.decisionConsequence}, influence ${credibility.context.modelInfluence}: ${colour})`);
  for (const [label, factors] of [["capability", credibility.capability], ["results", credibility.results]]) {
    console.log(`  ${label}: ` + factors.map((f) => `${f.name.replace("M&S ", "")} ${f.level}/${f.threshold}${f.meets ? "" : " GAP"}`).join("; "));
  }
  for (const p of credibility.problems) console.log(`  problem: ${p}`);
  for (const p of credibility.placards) console.log(`  placard: ${p}`);
  for (const d of credibility.disclosure) console.log(`  disclosure: ${d}`);
}
if (outPath) {
  writeFileSync(outPath, JSON.stringify({ plan, versions: { packages: versions, controller: controllerVersion }, summary, credibility, results }, null, 2));
  console.log(`results written to ${outPath}`);
}

/** The varied parameters of a run, for printing. */
function pick(overrides, scenarioNames, { vendor, operator }) {
  const names = [...scenarioNames, ...Object.keys(vendor.specifications).map((n) => `robot.${n}`),
    ...Object.keys(operator.configuration).map((n) => `robot.${n}`)];
  return Object.fromEntries(names.map((n) => [n, +overrides[n].toFixed(3)]));
}
