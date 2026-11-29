// Runs Rumoca off the main thread, so a long compile or simulation never
// freezes the page. It tells the page when the simulator has loaded; then it
// answers three kinds of request:
//   describe:   list a model's tunable parameters (names, units, defaults, ...)
//   simulate:   run a model and return the raw result
//   cosimulate: run a model as a co-simulation with a robot controller
//               compiled to WebAssembly (see src/cosim.js)
// Each request carries an id, and its reply carries the same id, so the page
// can tell which request a reply answers.

import init, { WasmSimulationSession, model_parameter_metadata, simulate_model } from "@cognipilot/rumoca";
import { runCoSimulation, type ControllerExports } from "./cosim.js";
import { runToJson } from "./simulation.js";
import { CONTROLLERS } from "./controllers";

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
    };

// The raw JSON string Rumoca returned, or what went wrong.
export type Outcome = { ok: true; raw: string } | { ok: false; error: string };

// Everything the worker sends to the page.
export type WorkerMessage =
  | { kind: "ready" }
  | { kind: "load-failed"; error: string }
  | { kind: "described"; id: number; outcome: Outcome }
  | { kind: "simulated"; id: number; outcome: Outcome };

function send(message: WorkerMessage) {
  self.postMessage(message);
}

// init() fetches and instantiates the .wasm once; every request awaits it.
const ready = init();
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
  send({ kind: request.kind === "describe" ? "described" : "simulated", id: request.id, outcome });
};
