// Runs Rumoca off the main thread, so a long compile or simulation never
// freezes the page. It tells the page when the simulator has loaded; then it
// answers two kinds of request:
//   describe: list a model's tunable parameters (names, units, defaults, ...)
//   simulate: run a model and return the raw result
// Each request carries an id, and its reply carries the same id, so the page
// can tell which request a reply answers.

import init, { model_parameter_metadata, simulate_model } from "@cognipilot/rumoca";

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

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  let outcome: Outcome;
  try {
    await ready;
    const raw =
      request.kind === "describe"
        ? model_parameter_metadata(request.source, request.model)
        : simulate_model(
            request.source,
            request.model,
            request.tEnd,
            request.dt,
            "auto",
            JSON.stringify(request.overrides),
          );
    outcome = { ok: true, raw };
  } catch (error) {
    outcome = { ok: false, error: String(error) };
  }
  send(
    request.kind === "describe"
      ? { kind: "described", id: request.id, outcome }
      : { kind: "simulated", id: request.id, outcome },
  );
};
