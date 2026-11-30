// Model credibility, following NASA-STD-7009B (docs/credibility.html).
//
// A robot vendor's model comes with a dossier: which model and software it
// describes, its intended use, assumptions and limitations, the ranges it has
// been verified and validated over, its evidence, and its capability
// assessment under NASA-STD-7009B (five factors, each a level from 0 to 4
// citing evidence). Dossiers live in a Modelica package's Resources folder,
// e.g. src/models/ExampleRobots/Resources/Dossiers/TwoLayerAMR.json.
//
// This module checks dossiers and reads them out against the standard's level
// definitions (src/credibility/nasa-std-7009b.json). Following the standard,
// factors are never combined into a single score. Shared by the page and Node.

import type { Catalog } from "./study.ts";

export type Range = { lowerLimit: number; upperLimit: number };
export type Evidence = {
  id: string;
  kind: string;
  title: string;
  description: string;
  reference?: string;
  date?: string;
  independent?: boolean;
  synthetic?: boolean;
  result?: "pass" | "fail";
  validationPoints?: unknown[];
};
export type FactorAssessment = { level: number; evidence: string[]; rationale: string };
export type Dossier = {
  dossierFormat: string;
  example?: boolean;
  model: string;
  modelVersion: string;
  software: { name: string; version: string } | null;
  vendor: string;
  date: string;
  intendedUse: string;
  assumptions: string[];
  limitations: string[];
  domain: { verified: Record<string, Range>; validated: Record<string, Range> };
  evidence: Evidence[];
  capabilityAssessment: {
    standard: string;
    assessedBy: string;
    independent: boolean;
    date: string;
    factors: Record<string, FactorAssessment>;
  };
};
export type Factor = { id: string; name: string; question: string; levels: Record<string, string> };
export type Criticality = "G" | "Y" | "R";
export type Standard = {
  source: string;
  assessments: { capability: { factors: Factor[] }; results: { factors: Factor[] } };
  /**
   * The criticality matrix: model influence -> decision consequence -> colour.
   * The file also has a "comment" entry, a string.
   */
  criticality: { matrix: Record<string, Record<string, Criticality> | string> };
};

/**
 * The problems with a dossier, if any (an empty list means it passes). The
 * context gives the standard's definitions, the library's catalog and package
 * versions, and each controller's version (by name).
 */
export function checkDossier(dossier: Dossier, { standard, catalog, versions, controllerVersions = {} }: {
  standard: Standard;
  catalog: Catalog;
  versions: Record<string, string>;
  controllerVersions?: Record<string, string>;
}): string[] {
  const problems: string[] = [];
  const robot = catalog.robots.find((r) => r.model === dossier.model);
  if (!robot) problems.push(`${dossier.model} isn't a robot in the library`);

  // The dossier must describe the model as it is: the same package version,
  // and for a robot driven by a controller, the same controller version.
  const packageName = dossier.model.split(".")[0];
  if (versions[packageName] !== dossier.modelVersion) {
    problems.push(`the dossier describes ${packageName} ${dossier.modelVersion}, but the library has ${packageName} ${versions[packageName]}`);
  }
  if (robot?.controller) {
    const actual = controllerVersions[robot.controller];
    if (!dossier.software || dossier.software.version !== actual) {
      problems.push(`the dossier describes software ${dossier.software?.version ?? "(none)"}, but the controller ${robot.controller} is version ${actual}`);
    }
  }

  // Evidence: unique ids.
  const ids = new Set<string>();
  for (const e of dossier.evidence ?? []) {
    if (ids.has(e.id)) problems.push(`evidence ${e.id} is listed twice`);
    ids.add(e.id);
  }

  // The capability assessment: every factor of NASA-STD-7009B's, and no others.
  const assessment = dossier.capabilityAssessment;
  if (assessment?.standard !== "NASA-STD-7009B") problems.push("the capability assessment must follow NASA-STD-7009B");
  const factors = standard.assessments.capability.factors;
  const assessed: Record<string, FactorAssessment> = assessment?.factors ?? {};
  for (const f of factors) {
    const a = assessed[f.id];
    if (!a) {
      problems.push(`the capability assessment has no level for ${f.name}`);
      continue;
    }
    if (!Number.isInteger(a.level) || a.level < 0 || a.level > 4) problems.push(`${f.name}: the level must be a whole number from 0 to 4`);
    if (a.level > 0 && !(a.evidence?.length > 0)) problems.push(`${f.name}: a level above 0 must cite evidence`);
    for (const id of a.evidence ?? []) if (!ids.has(id)) problems.push(`${f.name}: cites evidence ${id}, which isn't listed`);
    if (!a.rationale) problems.push(`${f.name}: needs a rationale`);
  }
  for (const id of Object.keys(assessed)) {
    if (!factors.some((f) => f.id === id)) problems.push(`${id} isn't a capability factor of NASA-STD-7009B`);
  }

  // The standard's development review levels 3 and 4 need an independent peer
  // review (UL 4600 likewise expects independent assessment after self-assessment).
  const review = assessed.developmentReview;
  if (review && review.level >= 3) {
    const independent = (dossier.evidence ?? []).some((e) => review.evidence.includes(e.id) && e.kind === "review" && e.independent);
    if (!independent) problems.push("Development Technical Review: levels 3 and 4 need evidence of an independent review");
  }

  // Spot checks (src/spotcheck.ts): validation levels 2 and up compare the
  // model with measurements, so they need a passed spot check against real
  // tests. Synthetic test data never counts. A failed spot check means the
  // model must be revised.
  const validation = assessed.validation;
  if (validation && validation.level >= 2) {
    const real = (dossier.evidence ?? []).some(
      (e) => validation.evidence.includes(e.id) && e.kind === "validation-test" && !e.synthetic && e.result === "pass",
    );
    if (!real) problems.push("M&S Validation: levels 2 and up need a passed spot check against real (not synthetic) tests");
  }
  for (const e of dossier.evidence ?? []) {
    if (e.kind === "validation-test" && e.result === "fail") {
      problems.push(`evidence ${e.id}: a spot check failed, so the model must be revised`);
    }
  }

  // Domain ranges: robot parameters, lower limit not above upper.
  for (const kind of ["verified", "validated"] as const) {
    for (const [name, r] of Object.entries(dossier.domain?.[kind] ?? {})) {
      if (!name.startsWith("robot.")) problems.push(`${kind} range ${name}: must be a robot parameter`);
      if (!(r.lowerLimit <= r.upperLimit)) problems.push(`${kind} range ${name}: the lower limit is above the upper`);
    }
  }
  return problems;
}

/**
 * A dossier's capability assessment read out against the standard: each
 * factor with its level, the standard's definition of that level, and the
 * dossier's rationale and evidence. Factors are kept separate, never combined.
 */
export function capabilityProfile(
  dossier: Dossier,
  standard: Standard,
): { id: string; name: string; level: number; definition: string; rationale: string; evidence: Evidence[] }[] {
  return standard.assessments.capability.factors.map((f) => {
    const a = dossier.capabilityAssessment.factors[f.id];
    return {
      id: f.id,
      name: f.name,
      level: a.level,
      definition: f.levels[String(a.level)],
      rationale: a.rationale,
      evidence: dossier.evidence.filter((e) => a.evidence.includes(e.id)),
    };
  });
}

/**
 * Finds each robot's dossier. A robot without one has no capability
 * assessment: every factor is at level 0, insufficient evidence. Returns
 * model name -> dossier.
 */
export function dossiersByModel(dossiers: Dossier[]): Record<string, Dossier> {
  const byModel: Record<string, Dossier> = {};
  for (const d of dossiers) {
    if (byModel[d.model]) throw new Error(`${d.model} has more than one dossier`);
    byModel[d.model] = d;
  }
  return byModel;
}

// ---------------------------------------------------------------------------
// Context of use, results assessments and the credibility report (stage 3).

export type ContextOfUse = {
  title: string;
  description: string;
  decisionConsequence: "I" | "II" | "III" | "IV" | "V";
  modelInfluence: "1" | "2" | "3" | "4" | "5";
  thresholds: { capability: Record<string, number>; results: Record<string, number> };
};
export type ContextsFile = {
  owner: "insurer";
  name: string;
  version: string;
  example?: boolean;
  note: string;
  contexts: Record<string, ContextOfUse>;
};
/** A study's results assessment. Unlike the capability assessment, its factors needn't cite evidence. */
export type ResultsAssessment = {
  assessedBy: string;
  independent: boolean;
  date: string;
  factors: Record<string, { level: number; rationale: string; evidence?: string[] }>;
};
export type FactorReport = { id: string; name: string; level: number; threshold: number; meets: boolean };

/**
 * A context of use's criticality on NASA-STD-7009B's matrix: "G" (green),
 * "Y" (yellow) or "R" (red, a clear candidate for following the standard
 * completely).
 */
export function criticality(context: ContextOfUse, standard: Standard): Criticality {
  const row = standard.criticality.matrix[context.modelInfluence];
  const colour = typeof row === "object" ? row[context.decisionConsequence] : undefined;
  if (!colour) throw new Error(`no criticality for influence ${context.modelInfluence}, consequence ${context.decisionConsequence}`);
  return colour;
}

/**
 * Where a study's robot parameters lie relative to the dossier's domain: for
 * every robot parameter the plan sets, whether all its values fall within the
 * model's validated ranges, its verified ranges, or neither. A parameter the
 * dossier doesn't list is outside both.
 *
 * @param runs a plan's runs (from expandPlan)
 * @param planned the robot parameters the plan's files set ("robot.x")
 */
export function domainCheck(
  runs: Record<string, number>[],
  planned: string[],
  dossier: Dossier | undefined,
): { withinValidated: boolean; withinVerified: boolean; outside: { name: string; lowest: number; highest: number }[] } {
  const within = (ranges: Record<string, Range>) =>
    planned.every((name) => ranges[name] && runs.every((r) => r[name] >= ranges[name].lowerLimit && r[name] <= ranges[name].upperLimit));
  const verified: Record<string, Range> = dossier?.domain.verified ?? {};
  const outside = planned
    .filter((name) => !verified[name] || runs.some((r) => r[name] < verified[name].lowerLimit || r[name] > verified[name].upperLimit))
    .map((name) => ({
      name,
      lowest: Math.min(...runs.map((r) => r[name])),
      highest: Math.max(...runs.map((r) => r[name])),
    }));
  return { withinValidated: within(dossier?.domain.validated ?? {}), withinVerified: within(verified), outside };
}

/**
 * Problems with a results assessment: missing or invalid levels, and claims
 * the study itself contradicts. Following the standard's definitions:
 *   - Use Assessment 4 needs the study within the validated domain, and 3
 *     within the verified domain (or validated);
 *   - Uncertainty Characterization 3 or more needs uncertainty propagated to
 *     the results (a stochastic plan), and 2 needs some propagation (any plan
 *     that varies a parameter);
 *   - Results Robustness 2 or more needs sensitivities quantified (a plan
 *     that varies a parameter).
 */
export function checkResultsAssessment(assessment: ResultsAssessment, { standard, method, varied, domain }: {
  standard: Standard;
  method: "deterministic" | "stochastic";
  varied: number;
  domain: ReturnType<typeof domainCheck>;
}): string[] {
  const problems: string[] = [];
  const factors = standard.assessments.results.factors;
  for (const f of factors) {
    const a = assessment.factors[f.id];
    if (!a) problems.push(`the results assessment has no level for ${f.name}`);
    else {
      if (!Number.isInteger(a.level) || a.level < 0 || a.level > 4) problems.push(`${f.name}: the level must be a whole number from 0 to 4`);
      if (!a.rationale) problems.push(`${f.name}: needs a rationale`);
    }
  }
  for (const id of Object.keys(assessment.factors)) {
    if (!factors.some((f) => f.id === id)) problems.push(`${id} isn't a results factor of NASA-STD-7009B`);
  }
  const level = (id: string) => assessment.factors[id]?.level ?? 0;
  if (level("useAssessment") >= 4 && !domain.withinValidated) problems.push("M&S Use Assessment: level 4 needs the study within the model's validated domain");
  if (level("useAssessment") >= 3 && !domain.withinVerified && !domain.withinValidated) problems.push("M&S Use Assessment: level 3 needs the study within the model's verified domain");
  if (level("uncertainty") >= 3 && method !== "stochastic") problems.push("M&S Uncertainty Characterization: level 3 or more needs uncertainty propagated to the results, by a stochastic plan");
  if (level("uncertainty") >= 2 && varied === 0) problems.push("M&S Uncertainty Characterization: level 2 needs some propagation of uncertainty, so a plan that varies a parameter");
  if (level("robustness") >= 2 && varied === 0) problems.push("M&S Results Robustness: level 2 or more needs sensitivities quantified, so a plan that varies a parameter");
  return problems;
}

/**
 * The credibility report for a study plan's results: each factor's level
 * against its threshold for the plan's context of use, the gaps, any
 * problems with the assessments, placards, and what the results rely on.
 * Factors are reported separately, never combined.
 *
 * `planned` lists the robot parameters the plan's files set; `placeholders`
 * says whether the assessment used placeholder values.
 */
export function credibilityReport(input: {
  standard: Standard;
  contexts: ContextsFile;
  contextOfUse: string;
  dossier: Dossier | undefined;
  model: string;
  resultsAssessment: ResultsAssessment;
  method: "deterministic" | "stochastic";
  runs: Record<string, number>[];
  planned: string[];
  placeholders: boolean;
}) {
  const { standard, contexts, contextOfUse, dossier, model, resultsAssessment, method, runs, planned, placeholders } = input;
  const context = contexts.contexts[contextOfUse];
  if (!context) throw new Error(`the contexts of use don't include ${contextOfUse}`);

  const varied = Object.keys(runs[0] ?? {}).filter((name) => runs.some((r) => r[name] !== runs[0][name])).length;
  const domain = domainCheck(runs, planned, dossier);

  const against = (factors: Factor[], thresholds: Record<string, number>, level: (id: string) => number): FactorReport[] =>
    factors.map((f) => {
      const threshold = thresholds[f.id] ?? 0;
      return { id: f.id, name: f.name, level: level(f.id), threshold, meets: level(f.id) >= threshold };
    });
  const capability = against(
    standard.assessments.capability.factors,
    context.thresholds.capability,
    (id) => dossier?.capabilityAssessment.factors[id]?.level ?? 0,
  );
  const results = against(
    standard.assessments.results.factors,
    context.thresholds.results,
    (id) => resultsAssessment.factors[id]?.level ?? 0,
  );

  const problems = [
    ...(dossier ? [] : [`${model} has no dossier, so it has no capability assessment: every capability factor is at level 0`]),
    ...checkResultsAssessment(resultsAssessment, { standard, method, varied, domain }),
  ];

  // Placards: results used outside the model's domain are marked as such.
  const placards: string[] = [];
  if (!domain.withinValidated) {
    placards.push(domain.withinVerified
      ? "Outside the model's validated domain: these results haven't been compared with the real robot under these conditions."
      : `Outside the model's validated and verified domains (${domain.outside.map((o) => o.name).join(", ")}).`);
  }

  // Disclosure (NASA-STD-7009B reporting; ASOP 56's disclosure of reliance on others' models).
  const disclosure = [
    dossier
      ? `These results rely on a model supplied by its vendor (${model} ${dossier.modelVersion}, representing software ${dossier.software?.version ?? "(not stated)"}), and on the vendor's stated specifications.`
      : `These results rely on a model supplied by its vendor (${model}) with no dossier.`,
    ...(dossier ? [`The model's capability assessment was ${dossier.capabilityAssessment.independent ? "assessed independently" : "self-assessed by its vendor"} (${dossier.capabilityAssessment.assessedBy}, ${dossier.capabilityAssessment.date}).`] : []),
    `The results assessment was ${resultsAssessment.independent ? "assessed independently" : "self-assessed"} (${resultsAssessment.assessedBy}, ${resultsAssessment.date}).`,
    ...(dossier?.example ? ["The model's dossier is an example, describing a model with no real robot behind it."] : []),
    ...(contexts.example ? [`The thresholds are examples (${contexts.name} ${contexts.version}), not recommendations: NASA-STD-7009B sets no required levels.`] : []),
    ...(placeholders ? ["The harm assessment uses placeholder body-region values and limits."] : []),
  ];

  return {
    contextOfUse,
    context: { title: context.title, decisionConsequence: context.decisionConsequence, modelInfluence: context.modelInfluence },
    criticality: criticality(context, standard),
    capability,
    results,
    gaps: [...capability, ...results].filter((f) => !f.meets).map((f) => `${f.name}: level ${f.level}, threshold ${f.threshold}`),
    problems,
    domain,
    placards,
    disclosure,
  };
}
