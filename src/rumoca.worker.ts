// Runs Rumoca off the main thread, so a long compile or simulation never
// freezes the page. The page posts a request; this posts back the raw JSON
// string `simulate_model` returned, or an error message.

import init, { simulate_model } from "@cognipilot/rumoca";

export type SimulateRequest = {
  source: string;
  model: string;
  tEnd: number;
  dt: number;
  overrides: Record<string, number>;
};

export type SimulateReply = { ok: true; raw: string } | { ok: false; error: string };

// init() fetches and instantiates the .wasm once; every request awaits it.
const ready = init();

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
  self.postMessage(reply);
};
