// Runs a study plan in Node and prints a summary.
//
//   npm run sweep -- src/plans/ExampleStudy.grid.json [--out results.json]
//
// The same code runs plans in the browser (the demo page's study plans
// section): only how the files are found differs.

import { writeFileSync } from "node:fs";

import { readDossiers, readStandard } from "./library.ts";
import { bodyRegions, guidelines, preparePlan } from "./plan.ts";
import { expandPlan, plannedRobotParameters, runPlan, summarize, type OperatorFile, type VendorFile } from "../src/sweep.ts";
import { credibilityReport, dossiersByModel } from "../src/credibility.ts";

const args = process.argv.slice(2);
const planPath = args.find((a) => !a.startsWith("--"));
const outIndex = args.indexOf("--out");
const outPath = outIndex >= 0 ? args[outIndex + 1] : null;
if (!planPath) {
  console.error("usage: npm run sweep -- <plan.json> [--out results.json]");
  process.exit(2);
}

const { plan, files, scenario, parameters, simulate, versions, controllerVersion } = await preparePlan(planPath);

const runs = expandPlan(files, parameters);
const started = performance.now();
const results = runPlan({
  runs,
  simulate,
  bodyRegion: scenario.bodyRegion,
  bodyRegions,
  guidelines,
  // A progress counter, redrawn in place, when there's a terminal to show it.
  onProgress: process.stderr.isTTY ? (done, total) => process.stderr.write(`\r${done}/${total} runs`) : undefined,
});
if (process.stderr.isTTY) process.stderr.write("\n");
const summary = summarize(results);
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
  for (const [label, factors] of [["capability", credibility.capability], ["results", credibility.results]] as const) {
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
function pick(
  overrides: Record<string, number>,
  scenarioNames: string[],
  { vendor, operator }: { vendor: VendorFile; operator: OperatorFile },
): Record<string, number> {
  const names = [...scenarioNames, ...Object.keys(vendor.specifications).map((n) => `robot.${n}`),
    ...Object.keys(operator.configuration).map((n) => `robot.${n}`)];
  return Object.fromEntries(names.map((n) => [n, +overrides[n].toFixed(3)]));
}
