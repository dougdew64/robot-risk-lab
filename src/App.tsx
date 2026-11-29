// One page: set a mobile robot's emergency-stop parameters, simulate the stop
// with Rumoca, and see whether it reaches a person standing ahead of it.

import { useEffect, useRef, useState } from "react";
import source from "./models/EmergencyStop.mo?raw";
import { impactAt, parseSimulation, stoppingFacts } from "./simulation.js";
import type { SimulateReply, SimulateRequest } from "./rumoca.worker";

type Params = { m: number; v0: number; t_react: number; a_brake: number; distance: number };

const FIELDS: { key: keyof Params; label: string; unit: string; step: number }[] = [
  { key: "m", label: "Robot plus payload mass", unit: "kg", step: 50 },
  { key: "v0", label: "Speed at detection", unit: "m/s", step: 0.1 },
  { key: "t_react", label: "Detection-to-braking delay", unit: "s", step: 0.05 },
  { key: "a_brake", label: "Braking deceleration", unit: "m/s²", step: 0.1 },
  { key: "distance", label: "Person's distance at detection", unit: "m", step: 0.1 },
];

type Result =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "error"; message: string }
  | {
      kind: "done";
      stoppingDistance: number;
      stoppingTime: number;
      impact: { speed: number; energy: number } | null;
    };

export default function App() {
  const [params, setParams] = useState<Params>({ m: 1400, v0: 2, t_react: 0.3, a_brake: 2, distance: 1 });
  const [result, setResult] = useState<Result>({ kind: "idle" });
  const worker = useRef<Worker | null>(null);

  useEffect(() => {
    const w = new Worker(new URL("./rumoca.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    return () => w.terminate();
  }, []);

  function simulate() {
    const w = worker.current;
    if (!w) return;
    // Run long enough for the robot to stop: the delay, the braking time, plus margin.
    const tEnd = params.t_react + params.v0 / params.a_brake + 1;
    const request: SimulateRequest = {
      source,
      model: "EmergencyStop",
      tEnd,
      dt: 0.001,
      overrides: { m: params.m, v0: params.v0, t_react: params.t_react, a_brake: params.a_brake },
    };
    setResult({ kind: "running" });
    w.onmessage = (event: MessageEvent<SimulateReply>) => {
      const reply = event.data;
      if (!reply.ok) {
        setResult({ kind: "error", message: reply.error });
        return;
      }
      try {
        const run = parseSimulation(reply.raw);
        setResult({ kind: "done", ...stoppingFacts(run), impact: impactAt(run, params.distance, params.m) });
      } catch (error) {
        setResult({ kind: "error", message: String(error) });
      }
    };
    w.postMessage(request);
  }

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto", lineHeight: 1.5 }}>
      <h1>Robot risk lab</h1>
      <p>
        A mobile robot detects a person ahead, waits out its reaction delay, then brakes. Does it stop in
        time, and if not, how hard does it hit? Simulated in your browser by the{" "}
        <a href="https://github.com/CogniPilot/rumoca">Rumoca</a> Modelica compiler.
      </p>

      <form onSubmit={(e) => { e.preventDefault(); simulate(); }}>
        {FIELDS.map((f) => (
          <label key={f.key} style={{ display: "flex", justifyContent: "space-between", margin: "0.4rem 0" }}>
            <span>{f.label} ({f.unit})</span>
            <input
              type="number"
              min={0}
              step={f.step}
              value={params[f.key]}
              onChange={(e) => setParams({ ...params, [f.key]: Number(e.target.value) })}
              style={{ width: "7rem" }}
            />
          </label>
        ))}
        <button type="submit" disabled={result.kind === "running"}>
          {result.kind === "running" ? "Simulating…" : "Simulate"}
        </button>
      </form>

      {result.kind === "error" && <p style={{ color: "crimson" }}>Simulation failed: {result.message}</p>}
      {result.kind === "done" && (
        <section>
          <p>
            Stops after <b>{result.stoppingDistance.toFixed(2)} m</b> in {result.stoppingTime.toFixed(2)} s.
          </p>
          {result.impact ? (
            <p>
              Reaches the person at <b>{result.impact.speed.toFixed(2)} m/s</b>, carrying{" "}
              <b>{result.impact.energy.toFixed(0)} J</b> of kinetic energy.
            </p>
          ) : (
            <p>Stops before reaching the person.</p>
          )}
          <p style={{ color: "#666", fontSize: "0.9em" }}>
            One deterministic run with the values above. A risk estimate would sweep these inputs over their
            uncertain ranges rather than trust a single guess.
          </p>
        </section>
      )}
    </main>
  );
}
