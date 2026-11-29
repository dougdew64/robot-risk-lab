// Runs Rumoca off the main thread, so a long compile or simulation never
// freezes the page. It tells the page when the simulator has loaded; then, for
// each request the page posts, it posts back the raw JSON string
// `simulate_model` returned, or an error message.

import init, { simulate_model } from "@cognipilot/rumoca";

export type SimulateRequest = {
  source: string;
  model: string;
  tEnd: number;
  dt: number;
  overrides: Record<string, number>;
};

export type SimulateReply = { ok: true; raw: string } | { ok: false; error: string };

// Everything the worker sends to the page.
export type WorkerMessage =
  | { kind: "ready" }
  | { kind: "load-failed"; error: string }
  | { kind: "reply"; reply: SimulateReply };

function send(message: WorkerMessage) {
  self.postMessage(message);
}

// init() fetches and instantiates the .wasm once; every request awaits it.
const ready = init();
ready.then(
  () => send({ kind: "ready" }),
  (error) => send({ kind: "load-failed", error: String(error) }),
);

self.onmessage = async (event: MessageEvent<SimulateRequest>) => {
  const { source, model, tEnd, dt, overrides } = event.data;
  let reply: SimulateReply;
  try {
    await ready;
    const raw = simulate_model(source, model, tEnd, dt, "auto", JSON.stringify(overrides));
    reply = { ok: true, raw };
  } catch (error) {
    reply = { ok: false, error: String(error) };
  }
  send({ kind: "reply", reply });
};
