// Model credibility (src/credibility.js): NASA-STD-7009B's definitions as
// recorded, and checking and reading model dossiers.

import { test } from "node:test";
import assert from "node:assert/strict";

import { checkVersions, discoverCatalog } from "../src/study.js";
import { capabilityProfile, checkDossier, dossiersByModel } from "../src/credibility.js";
import { readController, readDossiers, readLibrary, readStandard } from "../scripts/library.mjs";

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
const changed = (change) => {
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
  assert.equal(standard.criticality.matrix["5"]["V"], "R");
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
  const validation = profile.find((f) => f.id === "validation");
  assert.match(validation.definition, /^The model is conceptually validated\./);
  assert.deepEqual(validation.evidence.map((e) => e.id), ["C1"]);
  assert.equal(twoLayer.example, true, "it says it's an example");
});

test("a dossier must describe the model's current version", () => {
  const stale = changed((d) => { d.modelVersion = "0.0.9"; });
  assert.match(checkDossier(stale, context).join("\n"), /describes ExampleRobots 0\.0\.9, but the library has ExampleRobots 0\.1\.0/);
});

test("every capability factor needs a level from 0 to 4, and a level above 0 needs evidence that exists", () => {
  const problems = (change) => checkDossier(changed(change), context).join("\n");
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
