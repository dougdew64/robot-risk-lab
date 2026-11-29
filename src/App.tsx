// The live demo: set a mobile robot's emergency-stop parameters, simulate the
// stop with Rumoca, and see whether it reaches a person standing ahead of it.

import { useEffect, useRef, useState } from "react";
import source from "./models/EmergencyStop.mo?raw";
import { impactAt, parseSimulation, stoppingFacts } from "./simulation.js";
import type { SimulateRequest, WorkerMessage } from "./rumoca.worker";

const REPO_URL = "https://github.com/dougdew64/robot-risk-lab";

type Params = { m: number; v0: number; t_react: number; a_brake: number; distance: number };

const FIELDS: { key: keyof Params; label: string; unit: string; step: number }[] = [
  { key: "m", label: "Robot plus payload mass", unit: "kg", step: 50 },
  { key: "v0", label: "Speed at detection", unit: "m/s", step: 0.1 },
  { key: "t_react", label: "Detection-to-braking delay", unit: "s", step: 0.05 },
  { key: "a_brake", label: "Braking deceleration", unit: "m/s²", step: 0.1 },
  { key: "distance", label: "Person's distance at detection", unit: "m", step: 0.1 },
];

type Simulator = { status: "loading" } | { status: "ready" } | { status: "failed"; error: string };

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
  const [simulator, setSimulator] = useState<Simulator>({ status: "loading" });
  const [result, setResult] = useState<Result>({ kind: "idle" });
  const worker = useRef<Worker | null>(null);
  // The inputs of the run in progress, kept to interpret its reply.
  const pending = useRef<Params | null>(null);

  useEffect(() => {
    const w = new Worker(new URL("./rumoca.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.kind === "ready") {
        setSimulator({ status: "ready" });
      } else if (message.kind === "load-failed") {
        setSimulator({ status: "failed", error: message.error });
      } else {
        const run = pending.current;
        const reply = message.reply;
        if (!run) return;
        if (!reply.ok) {
          setResult({ kind: "error", message: reply.error });
          return;
        }
        try {
          const parsed = parseSimulation(reply.raw);
          setResult({ kind: "done", ...stoppingFacts(parsed), impact: impactAt(parsed, run.distance, run.m) });
        } catch (error) {
          setResult({ kind: "error", message: String(error) });
        }
      }
    };
    return () => w.terminate();
  }, []);

  function simulate() {
    const w = worker.current;
    if (!w) return;
    if (!(params.a_brake > 0)) {
      setResult({ kind: "error", message: "Braking deceleration must be greater than zero, or the robot never stops." });
      return;
    }
    // Run long enough for the robot to stop: the delay, the braking time, plus margin.
    const tEnd = params.t_react + params.v0 / params.a_brake + 1;
    const request: SimulateRequest = {
      source,
      model: "EmergencyStop",
      tEnd,
      dt: 0.001,
      overrides: { m: params.m, v0: params.v0, t_react: params.t_react, a_brake: params.a_brake },
    };
    pending.current = params;
    setResult({ kind: "running" });
    w.postMessage(request);
  }

  const muted = { color: "#666", fontSize: "0.9em" };

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto", padding: "0 1rem", lineHeight: 1.5 }}>
      <h1>Robot risk lab</h1>
      <p>
        Physics-based risk analysis for robot insurance. Robots are new enough that there are few past insurance
        claims to learn from, so this project simulates what happens when something goes wrong. It is being built
        toward many robot models and many scenario models, with automatic sweeps over their uncertain inputs.
      </p>
      <p>
        <a href="./docs/architecture.html">How it works: a guided tour</a> ·{" "}
        <a href={REPO_URL}>Source code on GitHub</a>
      </p>

      <h2>Live demo: an emergency stop</h2>
      <p>
        A mobile robot detects a person ahead, waits out its reaction delay, then brakes. Does it stop in time,
        and if not, how hard does it hit? Change the numbers and press Simulate. The simulation runs entirely in
        your browser, using the <a href="https://github.com/CogniPilot/rumoca">Rumoca</a> Modelica compiler.
      </p>

      <p style={muted} role="status">
        {simulator.status === "loading" && "Loading the simulator (about 12 MB, so the first visit takes a few seconds)…"}
        {simulator.status === "ready" && "Simulator loaded."}
        {simulator.status === "failed" && `The simulator failed to load: ${simulator.error}`}
      </p>

      <form onSubmit={(e) => { e.preventDefault(); simulate(); }}>
        {FIELDS.map((f) => (
          <label key={f.key} style={{ display: "flex", justifyContent: "space-between", gap: "1rem", margin: "0.4rem 0" }}>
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
        <button type="submit" disabled={result.kind === "running" || simulator.status === "failed"}>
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
          <p style={muted}>
            One deterministic run with the values above. A risk estimate would sweep these inputs over their
            uncertain ranges rather than trust a single guess.
          </p>
        </section>
      )}
    </main>
  );
}
