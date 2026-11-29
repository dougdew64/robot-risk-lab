// Model credibility, following NASA-STD-7009B (docs/credibility.md).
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
// factors are never combined into a single score. Plain JavaScript, shared by
// the page and Node.

/**
 * @typedef {{ lowerLimit: number, upperLimit: number }} Range
 * @typedef {{ id: string, kind: string, title: string, description: string, reference?: string, date?: string, independent?: boolean }} Evidence
 * @typedef {{ level: number, evidence: string[], rationale: string }} FactorAssessment
 * @typedef {{
 *   dossierFormat: string, example?: boolean, model: string, modelVersion: string,
 *   software: { name: string, version: string } | null,
 *   vendor: string, date: string, intendedUse: string, assumptions: string[], limitations: string[],
 *   domain: { verified: Record<string, Range>, validated: Record<string, Range> },
 *   evidence: Evidence[],
 *   capabilityAssessment: {
 *     standard: string, assessedBy: string, independent: boolean, date: string,
 *     factors: Record<string, FactorAssessment>,
 *   },
 * }} Dossier
 * @typedef {{ id: string, name: string, question: string, levels: Record<string, string> }} Factor
 * @typedef {{
 *   source: string,
 *   assessments: { capability: { factors: Factor[] }, results: { factors: Factor[] } },
 *   criticality: any,
 * }} Standard
 */

/**
 * The problems with a dossier, if any (an empty list means it passes).
 *
 * @param {Dossier} dossier
 * @param {{
 *   standard: Standard,
 *   catalog: import("./study.js").Catalog,
 *   versions: Record<string, string>,
 *   controllerVersions?: Record<string, string>,
 * }} context the standard's definitions, the library's catalog and package
 *   versions, and each controller's version (by name)
 * @returns {string[]}
 */
export function checkDossier(dossier, { standard, catalog, versions, controllerVersions = {} }) {
  /** @type {string[]} */
  const problems = [];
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
  const ids = new Set();
  for (const e of dossier.evidence ?? []) {
    if (ids.has(e.id)) problems.push(`evidence ${e.id} is listed twice`);
    ids.add(e.id);
  }

  // The capability assessment: every factor of NASA-STD-7009B's, and no others.
  const assessment = dossier.capabilityAssessment;
  if (assessment?.standard !== "NASA-STD-7009B") problems.push("the capability assessment must follow NASA-STD-7009B");
  const factors = standard.assessments.capability.factors;
  const assessed = assessment?.factors ?? {};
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

  // Domain ranges: robot parameters, lower limit not above upper.
  for (const kind of /** @type {const} */ (["verified", "validated"])) {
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
 *
 * @param {Dossier} dossier
 * @param {Standard} standard
 * @returns {{ id: string, name: string, level: number, definition: string, rationale: string, evidence: Evidence[] }[]}
 */
export function capabilityProfile(dossier, standard) {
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
 * assessment: every factor is at level 0, insufficient evidence.
 *
 * @param {Dossier[]} dossiers
 * @returns {Record<string, Dossier>} model name -> dossier
 */
export function dossiersByModel(dossiers) {
  /** @type {Record<string, Dossier>} */
  const byModel = {};
  for (const d of dossiers) {
    if (byModel[d.model]) throw new Error(`${d.model} has more than one dossier`);
    byModel[d.model] = d;
  }
  return byModel;
}
