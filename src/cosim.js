// Co-simulation: a robot's body (a Modelica plant, run by Rumoca) coupled to
// its controller (C/C++ compiled to WebAssembly, with FMI 3.0's co-simulation
// interface), with this code as the "master" that steps them together. Shared
// by the browser worker and the Node tests. Plain JavaScript (checked by
// TypeScript through JSDoc) so Node runs it as is. See
// docs/real-controllers.html.
//
// The master follows FMI 3.0's calling sequence for a co-simulation FMU:
//   fmi3InstantiateCoSimulation
//   fmi3EnterInitializationMode, set parameters, fmi3ExitInitializationMode
//   every communication step (the controller's sample period):
//     read the controller's inputs from the plant, fmi3SetFloat64 them,
//     fmi3GetFloat64 the controller's output and apply it to the plant,
//     advance the plant one step, and fmi3DoStep the controller
//   fmi3Terminate, fmi3FreeInstance

/**
 * A controller's model description (modelDescription.json): what the master
 * needs to know to drive it, in the structure of FMI 3.0's
 * modelDescription.xml, plus this project's own annotations saying how it
 * connects to a robot body.
 *
 * @typedef {{
 *   name: string, valueReference: number, type: "Float64" | "Boolean",
 *   causality: "parameter" | "input" | "output" | "local", variability: string,
 *   start?: number | boolean, unit?: string, min?: number, max?: number, description: string,
 * }} ModelVariable
 * @typedef {{
 *   fmiVersion: string, modelName: string, instantiationToken: string, description: string, version: string,
 *   DefaultExperiment: { stepSize: number },
 *   ModelVariables: ModelVariable[],
 *   Annotations: { "robot-risk-lab": {
 *     plant: string,
 *     inputs: Record<string, string>,
 *     outputs: Record<string, string>,
 *     events: Record<string, string>,
 *   } },
 * }} ControllerManifest
 */

/**
 * The functions a controller's WebAssembly module exports: FMI 3.0's
 * co-simulation functions, plus a scratch buffer for the arrays they take.
 *
 * @typedef {{
 *   memory: WebAssembly.Memory,
 *   rrl_buffer: () => number,
 *   rrl_buffer_size: () => number,
 *   [fmi3Function: string]: any,
 * }} ControllerExports
 */

/** Controller parameters appear among the robot's, under this prefix. */
export const CONTROLLER_PREFIX = "robot.controller.";

const FMI_OK = 0;

/** This project's annotations in a controller's model description. */
function links(/** @type {ControllerManifest} */ manifest) {
  return manifest.Annotations["robot-risk-lab"];
}

/**
 * The robot body (Modelica plant) this controller drives.
 *
 * @param {ControllerManifest} manifest
 * @returns {string}
 */
export function controllerPlant(manifest) {
  return links(manifest).plant;
}

/**
 * The controller's sample period: the co-simulation's communication step.
 *
 * @param {ControllerManifest} manifest
 * @returns {number}
 */
export function controllerPeriod(manifest) {
  return manifest.DefaultExperiment.stepSize;
}

/**
 * The controller's parameters, in the same shape as the models' parameters
 * (see parseParameters in study.js), so the page can show them in its form.
 *
 * @param {ControllerManifest} manifest
 * @returns {import("./study.js").ParameterInfo[]}
 */
export function controllerParameters(manifest) {
  return manifest.ModelVariables.filter((v) => v.causality === "parameter").map((v) => ({
    name: CONTROLLER_PREFIX + v.name,
    defaultValue: Number(v.start ?? 0),
    boolean: v.type === "Boolean",
    unit: v.unit ?? null,
    min: v.min ?? null,
    max: v.max ?? null,
    description: v.description,
  }));
}

/**
 * The study inputs the controller drives, for composeStudy's `inputs` option.
 *
 * @param {ControllerManifest} manifest
 * @returns {string[]}
 */
export function controllerInputs(manifest) {
  return Object.values(links(manifest).outputs);
}

/**
 * A thin wrapper calling a controller's FMI 3.0 functions. FMI passes arrays
 * of value references and values by pointer; they are written into the
 * module's scratch buffer: value references first, then values, 8-byte
 * aligned.
 *
 * @param {ControllerExports} fmu
 */
export function fmi3(fmu) {
  const base = fmu.rrl_buffer();
  const size = fmu.rrl_buffer_size();
  /** @type {number} */
  let instance = 0;

  const check = (/** @type {string} */ name, /** @type {number} */ status) => {
    if (status !== FMI_OK) throw new Error(`the controller's ${name} returned FMI status ${status}`);
  };
  /** Writes value references into the buffer; returns where the values go. */
  const writeRefs = (/** @type {number[]} */ refs, /** @type {number} */ valueBytes) => {
    const valuesAt = base + Math.ceil((refs.length * 4) / 8) * 8;
    if (valuesAt + refs.length * valueBytes - base > size) throw new Error("too many values for the controller's buffer");
    new Uint32Array(fmu.memory.buffer, base, refs.length).set(refs);
    return valuesAt;
  };

  return {
    instantiate() {
      // Names, resource path and callbacks are null: this controller needs none.
      instance = fmu.fmi3InstantiateCoSimulation(0, 0, 0, false, false, false, false, 0, 0, 0, 0, 0);
      if (!instance) throw new Error("the controller could not be instantiated");
    },
    enterInitializationMode(/** @type {number} */ startTime) {
      check("fmi3EnterInitializationMode", fmu.fmi3EnterInitializationMode(instance, false, 0, startTime, false, 0));
    },
    exitInitializationMode() {
      check("fmi3ExitInitializationMode", fmu.fmi3ExitInitializationMode(instance));
    },
    setFloat64(/** @type {number[]} */ refs, /** @type {number[]} */ values) {
      const at = writeRefs(refs, 8);
      new Float64Array(fmu.memory.buffer, at, values.length).set(values);
      check("fmi3SetFloat64", fmu.fmi3SetFloat64(instance, base, refs.length, at, values.length));
    },
    getFloat64(/** @type {number[]} */ refs) {
      const at = writeRefs(refs, 8);
      check("fmi3GetFloat64", fmu.fmi3GetFloat64(instance, base, refs.length, at, refs.length));
      return Array.from(new Float64Array(fmu.memory.buffer, at, refs.length));
    },
    setBoolean(/** @type {number[]} */ refs, /** @type {boolean[]} */ values) {
      const at = writeRefs(refs, 1);
      new Uint8Array(fmu.memory.buffer, at, values.length).set(values.map((v) => (v ? 1 : 0)));
      check("fmi3SetBoolean", fmu.fmi3SetBoolean(instance, base, refs.length, at, values.length));
    },
    doStep(/** @type {number} */ currentCommunicationPoint, /** @type {number} */ communicationStepSize) {
      // Four results come back through pointers: three Booleans and a time.
      const flags = base + size - 16;
      check("fmi3DoStep", fmu.fmi3DoStep(instance, currentCommunicationPoint, communicationStepSize, true,
        flags, flags + 1, flags + 2, flags + 8));
    },
    terminate() {
      check("fmi3Terminate", fmu.fmi3Terminate(instance));
    },
    freeInstance() {
      fmu.fmi3FreeInstance(instance);
    },
  };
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
  const { inputs, outputs, events } = links(manifest);
  const variable = (/** @type {string} */ name) => {
    const v = manifest.ModelVariables.find((mv) => mv.name === name);
    if (!v) throw new Error(`the controller has no variable named ${name}`);
    return v;
  };
  const outputNames = Object.keys(outputs);
  if (outputNames.length !== 1) throw new Error("only controllers with one output are supported so far");
  const output = variable(outputNames[0]);
  const studyInput = outputs[outputNames[0]];
  const inputVariables = Object.keys(inputs).map(variable);
  const eventVariables = Object.keys(events).map(variable);
  const period = controllerPeriod(manifest);

  // Split the overrides between the controller and the Modelica models.
  /** @type {Record<string, number>} */
  const modelParameters = {};
  /** @type {Record<string, number>} */
  const controllerValues = {};
  for (const [name, value] of Object.entries(overrides)) {
    if (name.startsWith(CONTROLLER_PREFIX)) controllerValues[name.slice(CONTROLLER_PREFIX.length)] = value;
    else modelParameters[name] = value;
  }

  // Instantiate the controller and set every parameter, using start values
  // for any not overridden, during initialization, as FMI prescribes.
  const fmu = fmi3(controller);
  fmu.instantiate();
  fmu.enterInitializationMode(0);
  for (const p of manifest.ModelVariables.filter((v) => v.causality === "parameter")) {
    const value = controllerValues[p.name] ?? Number(p.start ?? 0);
    if (p.type === "Boolean") fmu.setBoolean([p.valueReference], [value !== 0]);
    else fmu.setFloat64([p.valueReference], [value]);
  }
  fmu.exitInitializationMode();

  // Rumoca's session refuses every read once a model calls terminate(), so
  // the scenario's own end-of-test rule is turned off and the master ends the
  // run itself, after reading the final state.
  const session = rumoca.WasmSimulationSession.withInteractiveConfiguration(
    source,
    model,
    JSON.stringify({ parameters: { ...modelParameters, endWhenRobotStops: 0 }, initial_inputs: [[studyInput, 0]] }),
  );
  try {
    /** @type {string[]} */
    const names = JSON.parse(session.variable_names());
    /** @type {number[]} */
    const time = [];
    /** @type {Record<string, number[]>} */
    const series = Object.fromEntries([...names, ...Object.values(events)].map((n) => [n, []]));

    const record = () => {
      time.push(session.time());
      for (const n of names) series[n].push(session.get(n));
      const values = fmu.getFloat64(eventVariables.map((v) => v.valueReference));
      eventVariables.forEach((v, i) => series[events[v.name]].push(values[i]));
    };

    for (let k = 0; ; k++) {
      record();
      const t = session.time();
      // Stop once the robot has stopped (after the first sample) or time is up.
      if ((k > 0 && session.get("robot.v") <= 0) || t >= tEnd - 1e-9) break;
      fmu.setFloat64(
        inputVariables.map((v) => v.valueReference),
        inputVariables.map((v) => session.get(inputs[v.name])),
      );
      const [command] = fmu.getFloat64([output.valueReference]);
      session.set_input(studyInput, command);
      session.step(period);
      fmu.doStep(t, period);
    }
    return { time, series };
  } finally {
    session.free();
    fmu.terminate();
    fmu.freeInstance();
  }
}
