// The model library, and composing a study: one robot model placed into one
// scenario model.
//
// The library is a set of Modelica packages in Modelica's standard layout
// (design question 6): each package is a folder with a package.mo, and each
// class is a file of its own that starts with a `within` clause. Robot vendors
// and insurers each contribute packages. Here a library is a map from each
// file's path (relative to the library's root, such as
// "ExampleRobots/SimpleAMR.mo") to its text. It is registered with Rumoca once
// (registerLibrary); then a study needs only its own few lines.
//
// A study is not a file: it is generated here, as a Modelica model that
// extends the scenario and plugs the robot into the scenario's replaceable
// `RobotModel` slot. Shared by the browser app and Node. Plain JavaScript
// (checked by TypeScript through JSDoc) so Node runs it as is.

/** The name of the generated study model. */
export const STUDY_MODEL = "Study";

/** The interface every robot extends, by its fully qualified name. */
export const ROBOT_INTERFACE = "RiskLab.Interfaces.MobileRobot";

/**
 * Scenario parameters that control how a run is carried out, rather than
 * describing the situation being tested. The page doesn't offer them.
 */
export const RUN_CONTROL_PARAMETERS = ["endWhenRobotStops"];

/**
 * @typedef {Record<string, string>} Library file path -> text, for every .mo file and package.order file
 * @typedef {{ model: string, title: string, controller?: string }} RobotEntry
 * @typedef {{ model: string, title: string, bodyRegion: string }} ScenarioEntry
 * @typedef {{ robots: RobotEntry[], scenarios: ScenarioEntry[] }} Catalog
 */

/** The library each Rumoca module was last given, so it is registered only once. */
const registered = new WeakMap();

/**
 * Registers the library's files with Rumoca, so that later calls (simulating,
 * listing parameters, stepped sessions) can use its packages. Rumoca keeps
 * them until it is given another library.
 *
 * @param {any} rumoca the initialized Rumoca module
 * @param {Library} library
 */
export function registerLibrary(rumoca, library) {
  const json = JSON.stringify(library);
  if (registered.get(rumoca) === json) return;
  rumoca.sync_workspace_sources(json);
  registered.set(rumoca, json);
}

const QUALIFIED_NAME = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/;

/**
 * The Modelica source for a study of `robot` in `scenario`. The library must
 * be registered with Rumoca (registerLibrary).
 *
 * `inputs` names robot inputs to be supplied from outside the study, such as a
 * controller's command. Modelica only lets a model's top-level inputs be set
 * from outside, so each becomes a top-level input of the study, connected to
 * the robot's input of the same name.
 *
 * With `holdInputsAtZero`, the robot's inputs are instead tied to 0. That's
 * for listing parameters: Rumoca won't list them while an input has no value,
 * and the list doesn't depend on the inputs.
 *
 * @param {{ scenario: string, robot: string }} choice fully qualified model names
 * @param {{ inputs?: string[], holdInputsAtZero?: boolean }} [options]
 * @returns {{ source: string, model: string }}
 */
export function composeStudy({ scenario, robot }, { inputs = [], holdInputsAtZero = false } = {}) {
  for (const name of [scenario, robot]) {
    if (!QUALIFIED_NAME.test(name)) throw new Error(`not a Modelica class name: ${name}`);
  }
  for (const name of inputs) {
    if (!/^[A-Za-z_]\w*$/.test(name)) throw new Error(`not a Modelica variable name: ${name}`);
  }
  const source = [
    `model ${STUDY_MODEL} "${robot} in ${scenario}"`,
    `  extends ${scenario}(redeclare model RobotModel = ${robot});`,
    ...(holdInputsAtZero ? [] : inputs.map((name) => `  input Real ${name} "Supplied from outside the study";`)),
    ...(inputs.length ? ["equation"] : []),
    ...inputs.map((name) => `  robot.${name} = ${holdInputsAtZero ? "0" : name};`),
    `end ${STUDY_MODEL};`,
  ].join("\n");
  return { source, model: STUDY_MODEL };
}

/**
 * The robots and scenarios in a library, discovered from the models
 * themselves (design question 6):
 *   - a robot is a model (not partial) that extends RiskLab.Interfaces.MobileRobot;
 *   - a scenario is a model with a replaceable `RobotModel` slot. It is
 *     partial: until a study plugs a robot in, the slot holds only the
 *     interface, which has no equations for the robot's motion, so the
 *     scenario can't be simulated on its own;
 *   - each one's title is its Modelica description string;
 *   - properties for this project are in a vendor annotation, the Modelica
 *     standard's place for tool-specific information:
 *     annotation(__RiskLab(controller = "...")) for a robot driven by a
 *     controller (src/controllers/), and
 *     annotation(__RiskLab(bodyRegion = "...")) for the body region a
 *     scenario's robot would strike (src/assessment.js).
 *
 * They are listed in each package's own order, from its package.order file
 * (the standard layout's way of ordering a package's classes).
 *
 * Discovery reads each class file's source: in the standard layout, each file
 * holds one class, and its `within` clause names its package. (Rumoca can list
 * classes, but doesn't report what a class extends or its annotations.) A
 * robot must name the interface by its full name, as above.
 *
 * @param {Library} library
 * @returns {Catalog}
 */
export function discoverCatalog(library) {
  /** @type {Catalog} */
  const catalog = { robots: [], scenarios: [] };
  for (const [path, text] of Object.entries(library)) {
    if (!path.endsWith(".mo") || path.endsWith("package.mo")) continue;
    const code = withoutComments(text);
    const within = code.match(/^\s*within\s+([\w.]+)\s*;/);
    const declaration = code.match(/\b(partial\s+)?model\s+(\w+)\s*("([^"]*)")?/);
    if (!within || !declaration) continue;
    const partial = Boolean(declaration[1]);
    const model = `${within[1]}.${declaration[2]}`;
    const title = declaration[4] ?? model;
    const properties = vendorAnnotation(code);
    if (new RegExp(`\\bextends\\s+${ROBOT_INTERFACE.replaceAll(".", "\\.")}\\b`).test(code)) {
      if (partial) continue; // a vendor's shared base, not a robot
      catalog.robots.push({ model, title, ...(properties.controller ? { controller: properties.controller } : {}) });
    } else if (/\breplaceable\s+model\s+RobotModel\b/.test(code)) {
      if (!partial) throw new Error(`the scenario ${model} must be a partial model: it can't run until a study plugs a robot in`);
      if (!properties.bodyRegion) throw new Error(`the scenario ${model} doesn't name its bodyRegion`);
      catalog.scenarios.push({ model, title, bodyRegion: properties.bodyRegion });
    }
  }
  // Packages alphabetically; within a package, in its package.order.
  const position = (/** @type {string} */ model) => {
    const dot = model.lastIndexOf(".");
    const order = (library[`${model.slice(0, dot).replaceAll(".", "/")}/package.order`] ?? "")
      .split("\n").map((line) => line.trim());
    const index = order.indexOf(model.slice(dot + 1));
    return [model.slice(0, dot), index < 0 ? Infinity : index, model];
  };
  const byPosition = (/** @type {{ model: string }} */ a, /** @type {{ model: string }} */ b) => {
    const [pa, ia, ma] = position(a.model);
    const [pb, ib, mb] = position(b.model);
    return String(pa).localeCompare(String(pb)) || Number(ia) - Number(ib) || String(ma).localeCompare(String(mb));
  };
  catalog.robots.sort(byPosition);
  catalog.scenarios.sort(byPosition);
  return catalog;
}

/**
 * Each package's version, and the versions of other packages it says it was
 * built against, from Modelica's standard annotations in its package.mo:
 *   annotation(version = "0.1.0", uses(RiskLab(version = "0.2.0")))
 *
 * @param {Library} library
 * @returns {Record<string, { version: string | null, uses: Record<string, string> }>}
 */
export function packageVersions(library) {
  /** @type {Record<string, { version: string | null, uses: Record<string, string> }>} */
  const packages = {};
  for (const [path, text] of Object.entries(library)) {
    // Only top-level packages: "RiskLab/package.mo", not "RiskLab/Interfaces/package.mo".
    const top = path.match(/^(\w+)\/package\.mo$/);
    if (!top) continue;
    const code = withoutComments(text);
    const version = code.match(/annotation\s*\(\s*version\s*=\s*"([^"]+)"/);
    /** @type {Record<string, string>} */
    const uses = {};
    const usesClause = code.match(/uses\s*\(((?:[^()]|\([^()]*\))*)\)/);
    if (usesClause) {
      for (const m of usesClause[1].matchAll(/(\w+)\s*\(\s*version\s*=\s*"([^"]+)"\s*\)/g)) uses[m[1]] = m[2];
    }
    packages[top[1]] = { version: version ? version[1] : null, uses };
  }
  return packages;
}

/**
 * Whether a package at version `actual` can be used by one built against
 * `required`, under semantic versioning: the same major version, and at least
 * the required minor version. Before 1.0.0, every minor version may break
 * compatibility, so the minor version must match.
 *
 * @param {string} actual
 * @param {string} required
 * @returns {boolean}
 */
export function compatible(actual, required) {
  const [aMajor, aMinor] = actual.split(".").map(Number);
  const [rMajor, rMinor] = required.split(".").map(Number);
  if (aMajor !== rMajor) return false;
  return aMajor === 0 ? aMinor === rMinor : aMinor >= rMinor;
}

/**
 * Checks every package's `uses` against the versions in the library, and
 * that every top-level package declares a version. Throws on the first
 * problem; returns the versions otherwise.
 *
 * @param {Library} library
 * @returns {Record<string, string>} package name -> version
 */
export function checkVersions(library) {
  const packages = packageVersions(library);
  /** @type {Record<string, string>} */
  const versions = {};
  for (const [name, { version }] of Object.entries(packages)) {
    if (!version) throw new Error(`the package ${name} doesn't declare its version`);
    versions[name] = version;
  }
  for (const [name, { uses }] of Object.entries(packages)) {
    for (const [used, required] of Object.entries(uses)) {
      if (!versions[used]) throw new Error(`${name} uses ${used}, which isn't in the library`);
      if (!compatible(versions[used], required)) {
        throw new Error(`${name} was built against ${used} ${required}, but the library has ${used} ${versions[used]}`);
      }
    }
  }
  return versions;
}

/** Modelica source with its comments removed, for reading declarations. */
function withoutComments(/** @type {string} */ text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

/** The key = "value" pairs of a class's __RiskLab(...) annotation. */
function vendorAnnotation(/** @type {string} */ code) {
  const m = code.match(/__RiskLab\s*\(([^)]*)\)/);
  /** @type {Record<string, string>} */
  const properties = {};
  if (m) for (const p of m[1].matchAll(/(\w+)\s*=\s*"([^"]*)"/g)) properties[p[1]] = p[2];
  return properties;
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
