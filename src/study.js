// Composing a study: one robot model placed into one scenario model.
//
// Robot and scenario models live in separate Modelica packages, written by
// different people (robot vendors and insurers). A study is not a file: it is
// generated here, as a two-line Modelica model that extends the scenario and
// plugs the robot into the scenario's replaceable `RobotModel` slot. Shared by
// the browser app and the Node tests. Plain JavaScript (checked by TypeScript
// through JSDoc) so Node runs it as is.

/** The name of the generated study model. */
export const STUDY_MODEL = "Study";

/**
 * The robots and scenarios on offer. Each `model` is a fully qualified
 * Modelica name; parameters, units and defaults are read from the models
 * themselves (the worker's `describe` request), not repeated here.
 *
 * @type {{ robots: { model: string, title: string }[], scenarios: { model: string, title: string }[] }}
 */
export const CATALOG = {
  robots: [
    { model: "ExampleRobots.SimpleAMR", title: "Example: simple mobile robot" },
    { model: "ExampleRobots.TwoLayerAMR", title: "Example: navigation plus safety layer" },
  ],
  scenarios: [
    { model: "ExampleScenarios.PersonAhead", title: "Example: person standing ahead" },
    { model: "ExampleScenarios.PersonStepsOut", title: "Example: person steps out suddenly" },
  ],
};

const QUALIFIED_NAME = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/;

/**
 * The Modelica source for a study of `robot` in `scenario`: every library
 * file, followed by the generated study model.
 *
 * @param {string[]} librarySources the text of every library .mo file
 * @param {{ scenario: string, robot: string }} choice fully qualified model names
 * @returns {{ source: string, model: string }}
 */
export function composeStudy(librarySources, { scenario, robot }) {
  for (const name of [scenario, robot]) {
    if (!QUALIFIED_NAME.test(name)) throw new Error(`not a Modelica class name: ${name}`);
  }
  const study = [
    `model ${STUDY_MODEL} "${robot} in ${scenario}"`,
    `  extends ${scenario}(redeclare model RobotModel = ${robot});`,
    `end ${STUDY_MODEL};`,
  ].join("\n");
  return { source: [...librarySources, study].join("\n\n"), model: STUDY_MODEL };
}

/**
 * One tunable parameter of a study, as Rumoca's `model_parameter_metadata`
 * reports it. Names inside the robot start with "robot."; the others belong
 * to the scenario. A Boolean parameter (`boolean: true`) is passed to Rumoca
 * as 1 (true) or 0 (false).
 *
 * @typedef {{ name: string, defaultValue: number, boolean: boolean, unit: string | null, min: number | null, max: number | null, description: string | null }} ParameterInfo
 */

/**
 * @param {string} raw the JSON string `model_parameter_metadata` returned
 * @returns {ParameterInfo[]}
 */
export function parseParameters(raw) {
  return JSON.parse(raw).map((/** @type {any} */ p) => ({
    name: p.name,
    defaultValue: Number(p.defaultValue),
    // Rumoca reports a Boolean's declared start value as "true" or "false".
    boolean: p.start === "true" || p.start === "false",
    unit: p.unit ?? null,
    min: p.min == null ? null : Number(p.min),
    max: p.max == null ? null : Number(p.max),
    description: p.description ?? null,
  }));
}
