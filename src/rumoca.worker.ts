// Runs Rumoca off the main thread, so a long compile or simulation never
// freezes the page. It tells the page when the simulator has loaded; then it
// answers three kinds of request:
//   describe:   list a model's tunable parameters (names, units, defaults, ...)
//   simulate:   run a model and return the raw result
//   cosimulate: run a model as a co-simulation with a robot controller
//               compiled to WebAssembly (see src/cosim.js)
//   sweep:      run a study plan, assessing every run (see src/sweep.js),
//               reporting progress as it goes
// Each request carries an id, and its reply carries the same id, so the page
// can tell which request a reply answers.

import init, {
  WasmSimulationSession,
  model_parameter_metadata,
  simulate_model,
  sync_workspace_sources,
} from "@cognipilot/rumoca";
import { controllerParameters, runCoSimulation, type ControllerExports } from "./cosim.js";
import { parseSimulation, runToJson } from "./simulation.js";
import { checkVersions, parseParameters, registerLibrary } from "./study.js";
import { DOSSIERS, LIBRARY } from "./library";
import { expandPlan, plannedRobotParameters, runPlan, summarize } from "./sweep.js";
import { credibilityReport, dossiersByModel, type Dossier, type Standard } from "./credibility.js";
import standard from "./credibility/nasa-std-7009b.json";
import { CONTROLLERS } from "./controllers";
import { planFiles } from "./plans";
import bodyRegions from "./assessment/body-regions.json";
import ratingGuidelines from "./assessment/rating-guidelines.json";

export type WorkerRequest =
  | { kind: "describe"; id: number; source: string; model: string }
  | {
      kind: "simulate";
      id: number;
      source: string;
      model: string;
      tEnd: number;
      dt: number;
      overrides: Record<string, number>;
    }
  | {
      kind: "cosimulate";
      id: number;
      source: string;
      model: string;
      controller: string;
      tEnd: number;
      overrides: Record<string, number>;
    }
  | {
      kind: "sweep";
      id: number;
      plan: string;
      source: string;
      model: string;
      // The study for listing its parameters (see composeStudy's holdInputsAtZero).
      listingSource: string;
      controller: string | null;
      bodyRegion: string;
    };

// The raw JSON string Rumoca returned, or what went wrong.
export type Outcome = { ok: true; raw: string } | { ok: false; error: string };

// Everything the worker sends to the page.
export type WorkerMessage =
  | { kind: "ready" }
  | { kind: "load-failed"; error: string }
  | { kind: "described"; id: number; outcome: Outcome }
  | { kind: "simulated"; id: number; outcome: Outcome }
  | { kind: "progress"; id: number; done: number; total: number }
  | { kind: "swept"; id: number; outcome: Outcome };

function send(message: WorkerMessage) {
  self.postMessage(message);
}

// init() fetches and instantiates the .wasm once, then the model library is
// registered with Rumoca, so studies need only their own few lines. Every
// request awaits it.
const ready = init().then(() => registerLibrary({ sync_workspace_sources }, LIBRARY));
ready.then(
  () => send({ kind: "ready" }),
  (error) => send({ kind: "load-failed", error: String(error) }),
);

// Each controller's WebAssembly module, fetched and instantiated once.
const controllers = new Map<string, Promise<ControllerExports>>();
function loadController(name: string): Promise<ControllerExports> {
  const entry = CONTROLLERS[name];
  if (!entry) return Promise.reject(new Error(`no controller named ${name}`));
  if (!controllers.has(name)) {
    controllers.set(
      name,
      WebAssembly.instantiateStreaming(fetch(entry.wasmUrl)).then(
        ({ instance }) => instance.exports as unknown as ControllerExports,
      ),
    );
  }
  return controllers.get(name)!;
}

async function answer(request: WorkerRequest): Promise<string> {
  await ready;
  switch (request.kind) {
    case "describe":
      return model_parameter_metadata(request.source, request.model);
    case "simulate":
      return simulate_model(
        request.source,
        request.model,
        request.tEnd,
        request.dt,
        "auto",
        JSON.stringify(request.overrides),
      );
    case "cosimulate": {
      const controller = await loadController(request.controller);
      const run = runCoSimulation({
        rumoca: { WasmSimulationSession },
        source: request.source,
        model: request.model,
        manifest: CONTROLLERS[request.controller].manifest,
        controller,
        overrides: request.overrides,
        tEnd: request.tEnd,
      });
      // In the same shape as simulate_model's result, so the page reads both alike.
      return runToJson(run);
    }
    case "sweep": {
      const controller = request.controller ? await loadController(request.controller) : null;
      const manifest = request.controller ? CONTROLLERS[request.controller].manifest : null;
      const parameters = [
        ...parseParameters(model_parameter_metadata(request.listingSource, request.model)),
        ...(manifest ? controllerParameters(manifest) : []),
      ];
      const files = planFiles(request.plan);
      const runs = expandPlan(files, parameters);
      const simulate = (overrides: Record<string, number>) =>
        controller && manifest
          ? runCoSimulation({
              rumoca: { WasmSimulationSession },
              source: request.source,
              model: request.model,
              manifest,
              controller,
              overrides,
              tEnd: 60,
            })
          : parseSimulation(simulate_model(request.source, request.model, 60, 0.001, "auto", JSON.stringify(overrides)));
      let reported = 0;
      const results = runPlan({
        runs,
        simulate,
        bodyRegion: request.bodyRegion,
        bodyRegions,
        guidelines: ratingGuidelines as Parameters<typeof runPlan>[0]["guidelines"],
        // At most about 50 progress messages, however many runs.
        onProgress: (done, total) => {
          if (done === total || done - reported >= total / 50) {
            reported = done;
            send({ kind: "progress", id: request.id, done, total });
          }
        },
      });
      const plan = files.plan;
      const credibility =
        files.contexts && plan.contextOfUse && plan.resultsAssessment
          ? credibilityReport({
              standard: standard as Standard,
              contexts: files.contexts,
              contextOfUse: plan.contextOfUse,
              dossier: dossiersByModel(DOSSIERS as Dossier[])[plan.robot],
              model: plan.robot,
              resultsAssessment: plan.resultsAssessment,
              method: plan.method,
              runs,
              planned: plannedRobotParameters(files),
              placeholders: bodyRegions.placeholder || ratingGuidelines.placeholder,
            })
          : null;
      return JSON.stringify({
        summary: summarize(results),
        credibility,
        versions: {
          packages: Object.entries(checkVersions(LIBRARY)).map(([name, version]) => `${name} ${version}`).join(", "),
          ...(manifest ? { controller: `${manifest.modelName} ${manifest.version}` } : {}),
          insurer: `${files.insurer.name} ${files.insurer.version}`,
          vendor: `${files.vendor.name} ${files.vendor.version}`,
          operator: `${files.operator.name} ${files.operator.version}`,
          bodyRegions: bodyRegions.version,
          ratingGuidelines: ratingGuidelines.version,
        },
      });
    }
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  let outcome: Outcome;
  try {
    outcome = { ok: true, raw: await answer(request) };
  } catch (error) {
    outcome = { ok: false, error: String(error) };
  }
  const kind = request.kind === "describe" ? "described" : request.kind === "sweep" ? "swept" : "simulated";
  send({ kind, id: request.id, outcome });
};
