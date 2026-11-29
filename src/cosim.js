// Co-simulation: a robot's body (a Modelica plant, run by Rumoca) coupled to
// its controller (C/C++ compiled to WebAssembly), with this code as the
// "master" that steps them together. Shared by the browser worker and the
// Node tests. Plain JavaScript (checked by TypeScript through JSDoc) so Node
// runs it as is. See docs/real-controllers.md.
//
// Every sample period, the master:
//   1. reads the controller's inputs from the plant (for example, the
//      distance to the nearest obstacle and the robot's speed),
//   2. calls the controller's `step`, which returns its command,
//   3. applies the command to the plant as an input, and
//   4. advances the plant by one period, holding the command constant.

/**
 * A controller's manifest (controller.json): what the master needs to know to
 * drive it, in the way FMI's modelDescription.xml describes an FMU.
 *
 * @typedef {{
 *   name: string, description: string, version: string, plant: string, period: number,
 *   inputs: { name: string, from: string }[],
 *   outputs: { name: string, to: string }[],
 *   parameters: { id: number, name: string, unit?: string, default: number, min?: number, max?: number, boolean?: boolean, description: string }[],
 *   events: { name: string, as: string }[],
 * }} ControllerManifest
 */

/**
 * The functions a controller's WebAssembly module exports.
 *
 * @typedef {{
 *   reset: () => void,
 *   set_parameter: (id: number, value: number) => number,
 *   step: (t: number, ...inputs: number[]) => number,
 *   [event: string]: Function,
 * }} ControllerExports
 */

/** Controller parameters appear among the robot's, under this prefix. */
export const CONTROLLER_PREFIX = "robot.controller.";

/**
 * The controller's parameters, in the same shape as the models' parameters
 * (see parseParameters in study.js), so the page can show them in its form.
 *
 * @param {ControllerManifest} manifest
 * @returns {import("./study.js").ParameterInfo[]}
 */
export function controllerParameters(manifest) {
  return manifest.parameters.map((p) => ({
    name: CONTROLLER_PREFIX + p.name,
    defaultValue: p.default,
    boolean: p.boolean === true,
    unit: p.unit ?? null,
    min: p.min ?? null,
    max: p.max ?? null,
    description: p.description,
  }));
}

/**
 * The study inputs the controller drives, for composeStudy's `inputs` option.
 *
 * @param {ControllerManifest} manifest
 * @returns {string[]}
 */
export function controllerInputs(manifest) {
  return manifest.outputs.map((o) => o.to);
}

/**
 * Runs a study as a co-simulation and returns the run in the same shape as
 * parseSimulation does, so the same functions read it. The controller's
 * recorded events appear as series too, under the names its manifest gives.
 *
 * @param {{
 *   rumoca: any,
 *   source: string,
 *   model: string,
 *   manifest: ControllerManifest,
 *   controller: ControllerExports,
 *   overrides: Record<string, number>,
 *   tEnd: number,
 * }} options `rumoca` is the initialized Rumoca module; `source` and `model`
 *   come from composeStudy, with the controller's inputs exposed; `overrides`
 *   may include controller parameters (names starting with CONTROLLER_PREFIX).
 * @returns {import("./simulation.js").Run}
 */
export function runCoSimulation({ rumoca, source, model, manifest, controller, overrides, tEnd }) {
  if (manifest.outputs.length !== 1) throw new Error("only controllers with one output are supported so far");
  const output = manifest.outputs[0];

  // Split the overrides between the controller and the Modelica models.
  /** @type {Record<string, number>} */
  const modelParameters = {};
  /** @type {Record<string, number>} */
  const controllerValues = {};
  for (const [name, value] of Object.entries(overrides)) {
    if (name.startsWith(CONTROLLER_PREFIX)) controllerValues[name.slice(CONTROLLER_PREFIX.length)] = value;
    else modelParameters[name] = value;
  }

  // The controller keeps state between runs, so start it afresh and set
  // every parameter, using defaults for any not overridden.
  controller.reset();
  for (const p of manifest.parameters) {
    if (controller.set_parameter(p.id, controllerValues[p.name] ?? p.default) !== 0) {
      throw new Error(`the controller rejected parameter ${p.name}`);
    }
  }

  // Rumoca's session refuses every read once a model calls terminate(), so
  // the scenario's own end-of-test rule is turned off and the master ends the
  // run itself, after reading the final state.
  const session = rumoca.WasmSimulationSession.withInteractiveConfiguration(
    source,
    model,
    JSON.stringify({
      parameters: { ...modelParameters, endWhenRobotStops: 0 },
      initial_inputs: [[output.to, 0]],
    }),
  );
  try {
    /** @type {string[]} */
    const names = JSON.parse(session.variable_names());
    /** @type {number[]} */
    const time = [];
    /** @type {Record<string, number[]>} */
    const series = Object.fromEntries([...names, ...manifest.events.map((e) => e.as)].map((n) => [n, []]));

    const record = () => {
      time.push(session.time());
      for (const n of names) series[n].push(session.get(n));
      for (const e of manifest.events) series[e.as].push(controller[e.name]());
    };

    for (let k = 0; ; k++) {
      record();
      const t = session.time();
      // Stop once the robot has stopped (after the first sample) or time is up.
      if ((k > 0 && session.get("robot.v") <= 0) || t >= tEnd - 1e-9) break;
      const inputs = manifest.inputs.map((i) => session.get(i.from));
      const command = controller.step(t, ...inputs);
      session.set_input(output.to, command);
      session.step(manifest.period);
    }
    return { time, series };
  } finally {
    session.free();
  }
}
