// Setting up a study plan in Node: reading the plan and its files, composing
// its study, listing its parameters, and a function that simulates one run.
// Shared by the command-line tools (sweep.ts, spotcheck.ts). The browser's
// worker does the same with the files Vite gathers.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import * as rumoca from "@cognipilot/rumoca";
import { parseSimulation } from "../src/simulation.ts";
import { checkVersions, composeStudy, discoverCatalog, parseParameters, registerLibrary } from "../src/study.ts";
import { controllerInputs, controllerParameters, runCoSimulation } from "../src/cosim.ts";
import type { Run } from "../src/simulation.ts";
import type { ParameterInfo } from "../src/study.ts";
import { readController, readLibrary } from "./library.ts";

/** A JSON file's contents. (`any`: TypeScript can't know what a file holds.) */
export const read = (path: string | URL): any => JSON.parse(readFileSync(path, "utf8"));
const root = new URL("../", import.meta.url);

/** The harm assessment's body regions and rating guidelines. */
export const bodyRegions = read(new URL("src/assessment/body-regions.json", root));
export const guidelines = read(new URL("src/assessment/rating-guidelines.json", root));

let initialized = false;

/**
 * Everything needed to run a study plan.
 */
export async function preparePlan(planPath: string) {
  if (!initialized) {
    rumoca.initSync({ module: readFileSync(new URL("rumoca_bind_wasm_bg.wasm", import.meta.resolve("@cognipilot/rumoca"))) });
    initialized = true;
  }
  const library = readLibrary();
  const versions = checkVersions(library);
  registerLibrary(rumoca, library);
  const catalog = discoverCatalog(library);

  const plan = read(planPath);
  const base = dirname(resolve(planPath));
  const files = {
    plan,
    insurer: read(resolve(base, plan.insurer)),
    vendor: read(resolve(base, plan.vendor)),
    operator: read(resolve(base, plan.operator)),
    contexts: plan.contexts ? read(resolve(base, plan.contexts)) : null,
  };
  const robot = catalog.robots.find((r) => r.model === plan.robot);
  const scenario = catalog.scenarios.find((s) => s.model === plan.scenario);
  if (!robot || !scenario) throw new Error("the plan's robot and scenario must be in the catalog");

  let parameters: ParameterInfo[];
  let simulate: (overrides: Record<string, number>) => Run;
  let controllerVersion: string | null = null;
  const choice = { robot: plan.robot, scenario: plan.scenario };
  if (robot.controller) {
    const { manifest, controller } = await readController(robot.controller);
    controllerVersion = `${manifest.modelName} ${manifest.version}`;
    const inputs = controllerInputs(manifest);
    const listing = composeStudy(choice, { inputs, holdInputsAtZero: true });
    parameters = [...parseParameters(rumoca.model_parameter_metadata(listing.source, listing.model)), ...controllerParameters(manifest)];
    const study = composeStudy(choice, { inputs });
    simulate = (overrides) => runCoSimulation({ rumoca, ...study, manifest, controller, overrides, tEnd: 60 });
  } else {
    const study = composeStudy(choice);
    parameters = parseParameters(rumoca.model_parameter_metadata(study.source, study.model));
    simulate = (overrides) =>
      parseSimulation(rumoca.simulate_model(study.source, study.model, 60, 0.001, "auto", JSON.stringify(overrides)));
  }
  return { plan, files, robot, scenario, parameters, simulate, versions, controllerVersion };
}
