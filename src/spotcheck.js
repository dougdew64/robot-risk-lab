// Spot checks: verifying a vendor's model against physical tests, after Euro
// NCAP's virtual testing (design question 4; docs/credibility.html).
//
// The workflow, in the order the parties act:
//   1. The insurer publishes a spot-check protocol: the quantities compared
//      (key performance indicators, KPIs), each with a tolerance, how many
//      runs are checked, and a commitment to a secret seed: its SHA-256 hash,
//      which fixes the seed without revealing it.
//   2. The vendor submits predictions for every run of a study plan, with the
//      model and software versions that made them.
//   3. The insurer reveals the seed. Anyone can check it against the
//      commitment. It selects the runs to test physically, so the vendor
//      couldn't have known in advance which predictions would be checked.
//   4. The selected runs are tested on the real robot.
//   5. Each selected run's measurements are compared with the vendor's
//      prediction. Passes become validation evidence in the model's dossier; a
//      failure means the model must be revised.
//
// Plain JavaScript, shared by Node and (if wanted) the browser.

import { generator } from "./sweep.js";

/**
 * @typedef {{ tolerance: number, unit?: string } | { exact: true }} KpiRule
 * @typedef {{
 *   owner: "insurer", name: string, version: string, example?: boolean, note: string,
 *   count: number, seedCommitment: string, kpis: Record<string, KpiRule>,
 * }} SpotCheckProtocol
 * @typedef {{ stoppingDistance: number, stoppingTime: number, contactSpeed: number, closestApproach: number, outcome: string }} Kpis
 */

/** What the seed is hashed with, so a commitment can't be mistaken for another hash of the same text. */
const COMMITMENT_PREFIX = "robot-risk-lab spot-check seed:";

/**
 * The commitment to a seed: the SHA-256 hash, in hexadecimal, of the seed
 * with a fixed prefix. Publishing it fixes the seed without revealing it.
 *
 * @param {string} seed
 * @returns {Promise<string>}
 */
export async function commitment(seed) {
  const bytes = new TextEncoder().encode(COMMITMENT_PREFIX + seed);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The runs a revealed seed selects for physical testing: `count` distinct run
 * numbers out of `runCount`, in ascending order. Throws if the seed doesn't
 * match the protocol's commitment.
 *
 * @param {SpotCheckProtocol} protocol
 * @param {number} runCount
 * @param {string} seed
 * @returns {Promise<number[]>}
 */
export async function selectRuns(protocol, runCount, seed) {
  const hash = await commitment(seed);
  if (hash !== protocol.seedCommitment) throw new Error("the seed doesn't match the protocol's commitment");
  if (!(protocol.count > 0 && protocol.count <= runCount)) throw new Error(`can't select ${protocol.count} of ${runCount} runs`);
  // The generator's seed comes from the hash, so every character of the seed counts.
  const random = generator(parseInt(hash.slice(0, 8), 16));
  const indices = Array.from({ length: runCount }, (_, i) => i);
  // A partial Fisher-Yates shuffle: the first `count` places get a random selection.
  for (let i = 0; i < protocol.count; i++) {
    const j = i + Math.floor(random() * (runCount - i));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, protocol.count).sort((a, b) => a - b);
}

/**
 * The KPIs of one run: what a physical test would measure, and what the
 * vendor predicts.
 *
 * @param {{ stoppingDistance: number, stoppingTime: number }} stopping from stoppingFacts
 * @param {import("./assessment.js").Assessment} assessment
 * @returns {Kpis}
 */
export function kpis(stopping, assessment) {
  return {
    stoppingDistance: stopping.stoppingDistance,
    stoppingTime: stopping.stoppingTime,
    contactSpeed: assessment.contact?.speed ?? 0,
    closestApproach: assessment.nearMiss.closestApproach,
    outcome: assessment.outcome,
  };
}

/**
 * Compares measured KPIs with predicted ones under the protocol's rules: a
 * numerical KPI passes if the difference is within its tolerance; an exact
 * one (such as the outcome category) must match.
 *
 * @param {Kpis} predicted
 * @param {Kpis} measured
 * @param {SpotCheckProtocol} protocol
 * @returns {{ pass: boolean, kpis: Record<string, { predicted: number | string, measured: number | string, difference?: number, pass: boolean }> }}
 */
export function compareRun(predicted, measured, protocol) {
  /** @type {Record<string, any>} */
  const result = {};
  for (const [name, rule] of Object.entries(protocol.kpis)) {
    const p = /** @type {any} */ (predicted)[name];
    const m = /** @type {any} */ (measured)[name];
    if (p === undefined || m === undefined) throw new Error(`the KPI ${name} is missing`);
    if ("exact" in rule) result[name] = { predicted: p, measured: m, pass: p === m };
    else {
      const difference = m - p;
      // A difference exactly at the tolerance passes; allow for floating-point
      // rounding (2.1 - 2.0 is 0.10000000000000009).
      result[name] = { predicted: p, measured: m, difference, pass: Math.abs(difference) <= rule.tolerance + 1e-12 };
    }
  }
  return { pass: Object.values(result).every((r) => r.pass), kpis: result };
}

/**
 * The evidence item a set of comparisons adds to a model's dossier, under
 * "evidence", with its validation points. Synthetic test data is marked as
 * such, and checkDossier won't let it support a validation level above 1.
 *
 * @param {{
 *   id: string, protocol: SpotCheckProtocol, plan: string, date: string, synthetic: boolean,
 *   points: { run: number, parameters: Record<string, number>, pass: boolean }[],
 * }} input
 */
export function validationEvidence({ id, protocol, plan, date, synthetic, points }) {
  const passed = points.filter((p) => p.pass).length;
  return {
    id,
    kind: "validation-test",
    title: `Spot checks against ${synthetic ? "SYNTHETIC " : ""}physical tests (${plan})`,
    description:
      `${points.length} runs selected at random by ${protocol.name} ${protocol.version}, after the predictions ` +
      `were submitted, and compared within its tolerances: ${passed} passed, ${points.length - passed} failed.` +
      (synthetic ? " The test data is synthetic: no real robot was tested." : ""),
    synthetic,
    result: passed === points.length ? "pass" : "fail",
    date,
    validationPoints: points,
  };
}
