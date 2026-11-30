// Model credibility (src/credibility.ts): NASA-STD-7009B's definitions as
// recorded, and checking and reading model dossiers.

import { test } from "node:test";
import assert from "node:assert/strict";

import { readFileSync } from "node:fs";

import * as rumoca from "@cognipilot/rumoca";
import { checkVersions, composeStudy, discoverCatalog, parseParameters, registerLibrary } from "../src/study.ts";
import {
  capabilityProfile, checkDossier, checkResultsAssessment, credibilityReport, criticality, domainCheck, dossiersByModel,
  type Dossier,
} from "../src/credibility.ts";
import { expandPlan, plannedRobotParameters } from "../src/sweep.ts";
import { readController, readDossiers, readLibrary, readStandard } from "../scripts/library.ts";

const library = readLibrary();
const standard = readStandard();
const dossiers = readDossiers();
const { manifest } = await readController("ExampleTwoLayer");
const context = {
  standard,
  catalog: discoverCatalog(library),
  versions: checkVersions(library),
  controllerVersions: { ExampleTwoLayer: manifest.version },
};
const twoLayer = dossiersByModel(dossiers)["ExampleRobots.TwoLayerAMR"];
/** A deep copy of the example dossier, changed by `change`. */
const changed = (change: (d: Dossier) => void) => {
  const copy = structuredClone(twoLayer);
  change(copy);
  return copy;
};

test("the standard's definitions are recorded completely: 5 capability and 6 results factors, levels 0 to 4", () => {
  const { capability, results } = standard.assessments;
  assert.deepEqual(capability.factors.map((f) => f.id), [
    "dataPedigree", "verification", "validation", "developmentReview", "developmentManagement",
  ]);
  assert.deepEqual(results.factors.map((f) => f.id), [
    "useAssessment", "inputPedigree", "uncertainty", "robustness", "useReview", "useManagement",
  ]);
  for (const f of [...capability.factors, ...results.factors]) {
    assert.deepEqual(Object.keys(f.levels).sort(), ["0", "1", "2", "3", "4"], f.name);
    assert.equal(f.levels["0"], "Insufficient evidence.", f.name);
  }
  // The criticality matrix covers every influence (1-5) and consequence (I-V).
  for (const influence of ["1", "2", "3", "4", "5"]) {
    assert.deepEqual(Object.keys(standard.criticality.matrix[influence]), ["I", "II", "III", "IV", "V"]);
  }
  // Pricing a policy for a robot with no claims history: a controlling
  // model (5) and possible death (V) is red.
  assert.equal((standard.criticality.matrix["5"] as Record<string, string>)["V"], "R");
});

test("every dossier in the library passes its checks", () => {
  assert.ok(dossiers.length > 0);
  for (const d of dossiers) assert.deepEqual(checkDossier(d, context), [], d.model);
});

test("the example dossier's capability assessment reads out against the standard, factor by factor", () => {
  const profile = capabilityProfile(twoLayer, standard);
  assert.deepEqual(profile.map((f) => [f.id, f.level]), [
    ["dataPedigree", 0], ["verification", 2], ["validation", 1], ["developmentReview", 0], ["developmentManagement", 1],
  ]);
  const validation = profile.find((f) => f.id === "validation")!;
  assert.match(validation.definition, /^The model is conceptually validated\./);
  // The conceptual model, and spot checks against synthetic data (which don't raise the level).
  assert.deepEqual(validation.evidence.map((e) => e.id), ["C1", "S-ExampleInsurer.spotchecks-2026-11-29"]);
  assert.equal(twoLayer.example, true, "it says it's an example");
});

test("a dossier must describe the model's current version", () => {
  const stale = changed((d) => { d.modelVersion = "0.0.9"; });
  assert.match(checkDossier(stale, context).join("\n"), /describes ExampleRobots 0\.0\.9, but the library has ExampleRobots 0\.1\.0/);
});

test("every capability factor needs a level from 0 to 4, and a level above 0 needs evidence that exists", () => {
  const problems = (change: (d: Dossier) => void) => checkDossier(changed(change), context).join("\n");
  assert.match(problems((d) => { delete d.capabilityAssessment.factors.validation; }), /no level for M&S Validation/);
  assert.match(problems((d) => { d.capabilityAssessment.factors.validation.level = 5; }), /whole number from 0 to 4/);
  assert.match(problems((d) => { d.capabilityAssessment.factors.dataPedigree.level = 2; }), /Data Pedigree: a level above 0 must cite evidence/);
  assert.match(problems((d) => { d.capabilityAssessment.factors.validation.evidence = ["X9"]; }), /cites evidence X9, which isn't listed/);
  assert.match(problems((d) => { d.capabilityAssessment.factors.useHistory = { level: 1, evidence: [], rationale: "x" }; }), /useHistory isn't a capability factor/);
});

test("development review levels 3 and 4 need an independent review", () => {
  const selfReviewed = changed((d) => {
    d.evidence.push({ id: "R1", kind: "review", title: "Internal review", description: "x", independent: false });
    d.capabilityAssessment.factors.developmentReview = { level: 3, evidence: ["R1"], rationale: "x" };
  });
  assert.match(checkDossier(selfReviewed, context).join("\n"), /need evidence of an independent review/);
  const independent = changed((d) => {
    d.evidence.push({ id: "R1", kind: "review", title: "Independent review", description: "x", independent: true });
    d.capabilityAssessment.factors.developmentReview = { level: 3, evidence: ["R1"], rationale: "x" };
  });
  assert.deepEqual(checkDossier(independent, context), []);
});

test("a controller-driven robot's dossier must describe the controller's current version", () => {
  const forControlled = changed((d) => {
    d.model = "ExampleRobots.ControlledAMR";
    d.software = { name: "ExampleTwoLayer", version: "0.1.0" };
  });
  assert.match(checkDossier(forControlled, context).join("\n"), /software 0\.1\.0, but the controller ExampleTwoLayer is version 0\.2\.0/);
});

// ---------------------------------------------------------------------------
// Context of use, results assessments and the credibility report.

rumoca.initSync({ module: readFileSync(new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"))) });
registerLibrary(rumoca, library);
const plans = new URL("../src/plans/", import.meta.url);
const readPlanFile = (path: string) => JSON.parse(readFileSync(new URL(path, plans), "utf8"));
const loadPlan = (name: string) => {
  const plan = readPlanFile(name);
  return {
    plan,
    insurer: readPlanFile(plan.insurer),
    vendor: readPlanFile(plan.vendor),
    operator: readPlanFile(plan.operator),
    contexts: readPlanFile(plan.contexts),
  };
};
const study = composeStudy({ robot: "ExampleRobots.TwoLayerAMR", scenario: "ExampleScenarios.PersonStepsOut" });
const parameters = parseParameters(rumoca.model_parameter_metadata(study.source, study.model));
/** The credibility report for a plan, without running it: the report needs only its runs' parameters. */
const reportFor = (name: string) => {
  const files = loadPlan(name);
  return credibilityReport({
    standard,
    contexts: files.contexts,
    contextOfUse: files.plan.contextOfUse,
    dossier: dossiersByModel(dossiers)[files.plan.robot],
    model: files.plan.robot,
    resultsAssessment: files.plan.resultsAssessment,
    method: files.plan.method,
    runs: expandPlan(files, parameters),
    planned: plannedRobotParameters(files),
    placeholders: true,
  });
};

test("each context of use has a criticality on NASA's matrix: screening yellow, pricing red", () => {
  const { contexts } = loadPlan("ExampleStudy.grid.json");
  assert.equal(criticality(contexts.contexts.screening, standard), "Y", "consequence IV, influence 2");
  assert.equal(criticality(contexts.contexts.pricing, standard), "R", "consequence V, influence 5");
  assert.equal(contexts.example, true);
  assert.match(contexts.note, /EXAMPLE/);
});

test("the domain check: the grid plan stays within the verified ranges, the random plan doesn't", () => {
  const grid = loadPlan("ExampleStudy.grid.json");
  const gridCheck = domainCheck(expandPlan(grid, parameters), plannedRobotParameters(grid), twoLayer);
  assert.equal(gridCheck.withinVerified, true);
  assert.equal(gridCheck.withinValidated, false, "the example has no validated ranges");
  const random = loadPlan("ExampleStudy.random.json");
  const randomCheck = domainCheck(expandPlan(random, parameters), plannedRobotParameters(random), twoLayer);
  assert.equal(randomCheck.withinVerified, false);
  // t_react isn't verified at all; payloads go down to 550 kg, below the verified 600 kg.
  assert.deepEqual(randomCheck.outside.map((o) => o.name).sort(), ["robot.m", "robot.t_react"]);
});

test("a results assessment can't claim what the study contradicts", () => {
  const assessment = (levels: Record<string, number>) => ({
    assessedBy: "test", independent: false, date: "2026-11-29",
    factors: Object.fromEntries(standard.assessments.results.factors.map((f) => [f.id, { level: levels[f.id] ?? 0, rationale: "x" }])),
  });
  const outside = { withinValidated: false, withinVerified: false, outside: [] };
  const verified = { withinValidated: false, withinVerified: true, outside: [] };
  const check = (
    levels: Record<string, number>,
    study: { method: "deterministic" | "stochastic"; varied: number; domain: ReturnType<typeof domainCheck> },
  ) => checkResultsAssessment(assessment(levels), { standard, ...study }).join("\n");
  assert.match(check({ useAssessment: 3 }, { method: "stochastic", varied: 1, domain: outside }), /level 3 needs the study within the model's verified domain/);
  assert.equal(check({ useAssessment: 3 }, { method: "stochastic", varied: 1, domain: verified }), "");
  assert.match(check({ useAssessment: 4 }, { method: "stochastic", varied: 1, domain: verified }), /level 4 needs the study within the model's validated domain/);
  assert.match(check({ uncertainty: 3 }, { method: "deterministic", varied: 2, domain: verified }), /needs uncertainty propagated .* by a stochastic plan/);
  assert.match(check({ robustness: 2 }, { method: "deterministic", varied: 0, domain: verified }), /sensitivities quantified/);
});

test("the grid plan, for screening: three factors short of their thresholds, and a placard", () => {
  const r = reportFor("ExampleStudy.grid.json");
  assert.equal(r.criticality, "Y");
  assert.deepEqual(r.gaps, [
    "M&S Data Pedigree: level 0, threshold 1",
    "M&S Development Technical Review: level 0, threshold 1",
    "M&S Use/Analysis Technical Review: level 0, threshold 1",
  ]);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.placards, [
    "Outside the model's validated domain: these results haven't been compared with the real robot under these conditions.",
  ]);
  // Factors are reported separately: five capability, six results, never combined.
  assert.equal(r.capability.length, 5);
  assert.equal(r.results.length, 6);
  assert.equal("score" in r, false);
});

test("the random plan, for pricing: every factor short, as it should be for an example model", () => {
  const r = reportFor("ExampleStudy.random.json");
  assert.equal(r.criticality, "R");
  assert.equal(r.gaps.length, 11);
  assert.match(r.placards[0], /Outside the model's validated and verified domains \(robot\.t_react, robot\.m\)/);
});

test("the report discloses what the results rely on", () => {
  const text = reportFor("ExampleStudy.grid.json").disclosure.join("\n");
  assert.match(text, /rely on a model supplied by its vendor \(ExampleRobots\.TwoLayerAMR 0\.1\.0, representing software 0\.1\.0\)/);
  assert.match(text, /self-assessed by its vendor/);
  assert.match(text, /dossier is an example/);
  assert.match(text, /thresholds are examples .* NASA-STD-7009B sets no required levels/);
  assert.match(text, /placeholder body-region values/);
});

test("a study of a robot with no dossier reports every capability factor at level 0, as a problem", () => {
  const grid = loadPlan("ExampleStudy.grid.json");
  const noDossier = credibilityReport({
    standard, contexts: grid.contexts, contextOfUse: "screening", dossier: undefined,
    model: "ExampleRobots.SimpleAMR", resultsAssessment: grid.plan.resultsAssessment,
    method: "deterministic", runs: [{}], planned: [], placeholders: false,
  });
  assert.ok(noDossier.capability.every((f) => f.level === 0));
  assert.match(noDossier.problems[0], /has no dossier/);
});
