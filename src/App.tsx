// The live demo: choose a robot and a scenario, adjust their parameters, and
// simulate the study with Rumoca. The form is built from the parameters the
// chosen models declare, so it works for any robot and scenario in the catalog.

import { useEffect, useRef, useState } from "react";
import { finalValue, parseSimulation, stoppingFacts } from "./simulation.ts";
import { RUN_CONTROL_PARAMETERS, checkVersions, composeStudy, parseParameters, type ParameterInfo } from "./study.ts";
import { CATALOG, DOSSIERS, LIBRARY } from "./library";
import { capabilityProfile, dossiersByModel, type Dossier, type Standard, credibilityReport } from "./credibility.ts";
import standardJson from "./credibility/nasa-std-7009b.json";
import { controllerInputs, controllerParameters } from "./cosim.ts";
import { CONTROLLERS } from "./controllers";
import { PLANS } from "./plans";
import { assess, robotProperties, type Assessment } from "./assessment.ts";
import bodyRegions from "./assessment/body-regions.json";
import ratingGuidelines from "./assessment/rating-guidelines.json";
import type { WorkerMessage, WorkerRequest } from "./rumoca.worker";

const REPO_URL = "https://github.com/dougdew64/robot-risk-lab";

// The model packages' versions, checked for compatibility when the page
// loads (design question 6). Every result says which versions it used.
const VERSIONS: Record<string, string> = checkVersions(LIBRARY);

// NASA-STD-7009B's credibility factors, and each robot model's dossier (docs/credibility.html).
const STANDARD = standardJson as Standard;
const DOSSIER_BY_MODEL = dossiersByModel(DOSSIERS as Dossier[]);

/** The versions a result used: every package, and the controller if any. */
function versionsText(controller: { manifest: { modelName: string; version: string } } | null) {
  const packages = Object.entries(VERSIONS).map(([name, version]) => `${name} ${version}`).join(", ");
  return controller ? `${packages}; controller ${controller.manifest.modelName} ${controller.manifest.version}` : packages;
}

// The page asks for at most this many seconds of simulated time. Scenarios
// normally end the run sooner, once their outcome is known.
const MAX_DURATION = 60;

type Choice = { robot: string; scenario: string };

type SweepSummary = ReturnType<typeof import("./sweep.ts").summarize>;
type CredibilityReport = ReturnType<typeof credibilityReport>;
type Sweep =
  | { kind: "idle" }
  | { kind: "running"; done: number; total: number }
  | { kind: "error"; message: string }
  | { kind: "done"; summary: SweepSummary; credibility: CredibilityReport | null; versions: Record<string, string> };

// A request without its id: Omit applied to each kind of request separately.
type Unnumbered<T> = T extends unknown ? Omit<T, "id"> : never;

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
      finalGap: number | null;
      assessment: Assessment;
      navBrakeTime: number | null;
      safetyTripTime: number | null;
    };

/** "m/s2" → "m/s²", for display. */
function prettyUnit(unit: string | null): string {
  return unit ? unit.replace(/([a-z])2\b/g, "$1²").replace(/([a-z])3\b/g, "$1³") : "";
}

function label(p: ParameterInfo): string {
  const text = p.description ?? p.name;
  return p.unit ? `${text} (${prettyUnit(p.unit)})` : text;
}

/**
 * The study for a choice of robot and scenario. A robot driven by a controller
 * exposes the controller's command as a study input, and runs as a
 * co-simulation.
 */
function studyFor(choice: Choice, { forListing = false } = {}) {
  const name = CATALOG.robots.find((r) => r.model === choice.robot)?.controller;
  const controller = name ? { name, ...CONTROLLERS[name] } : null;
  const inputs = controller ? controllerInputs(controller.manifest) : [];
  return { ...composeStudy(choice, { inputs, holdInputsAtZero: forListing }), controller };
}

export default function App() {
  const [choice, setChoice] = useState<Choice>({
    robot: CATALOG.robots[0].model,
    scenario: CATALOG.scenarios[0].model,
  });
  const [simulator, setSimulator] = useState<Simulator>({ status: "loading" });
  const [parameters, setParameters] = useState<ParameterInfo[] | null>(null);
  const [values, setValues] = useState<Record<string, number>>({});
  const [result, setResult] = useState<Result>({ kind: "idle" });
  const worker = useRef<Worker | null>(null);
  // The id of the latest request from the form; replies to older requests are
  // ignored. Study plans are tracked separately, so changing the form doesn't
  // discard a plan's result.
  const latest = useRef(0);
  const latestSweep = useRef(0);
  const nextId = useRef(0);
  const [planName, setPlanName] = useState(PLANS[0]?.name ?? "");
  const [sweep, setSweep] = useState<Sweep>({ kind: "idle" });
  // The choice the latest request was made for.
  const requested = useRef<Choice>(choice);
  // The parameter values of the run in progress, for its assessment.
  const simulated = useRef<Record<string, number>>({});

  useEffect(() => {
    const w = new Worker(new URL("./rumoca.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.kind === "ready") {
        setSimulator({ status: "ready" });
      } else if (message.kind === "load-failed") {
        setSimulator({ status: "failed", error: message.error });
      } else if (message.kind === "progress" || message.kind === "swept") {
        if (message.id !== latestSweep.current) return;
        if (message.kind === "progress") {
          setSweep({ kind: "running", done: message.done, total: message.total });
        } else if (!message.outcome.ok) {
          setSweep({ kind: "error", message: message.outcome.error });
        } else {
          setSweep({ kind: "done", ...JSON.parse(message.outcome.raw) });
        }
      } else if (message.id !== latest.current) {
        return; // a reply to a request that has since been replaced
      } else if (message.kind === "described") {
        if (!message.outcome.ok) {
          setResult({ kind: "error", message: message.outcome.error });
          return;
        }
        // The models' parameters, less those that control the run, plus the
        // controller's parameters if the robot has one.
        const { controller } = studyFor(requested.current);
        const params = [
          ...parseParameters(message.outcome.raw).filter((p) => !RUN_CONTROL_PARAMETERS.includes(p.name)),
          ...(controller ? controllerParameters(controller.manifest) : []),
        ];
        setParameters(params);
        setValues(Object.fromEntries(params.map((p) => [p.name, p.defaultValue])));
      } else {
        if (!message.outcome.ok) {
          setResult({ kind: "error", message: message.outcome.error });
          return;
        }
        try {
          const run = parseSimulation(message.outcome.raw);
          // Outcomes the example scenarios and robots record, read when present.
          const read = (name: string) => (name in run.series ? finalValue(run, name) : null);
          const when = (name: string) => {
            const t = read(name);
            return t != null && t < 1e8 ? t : null; // 1e9 means "never"
          };
          const impactSpeed = read("impactSpeed") ?? 0;
          setResult({
            kind: "done",
            ...stoppingFacts(run, "robot."),
            impact: impactSpeed > 0 ? { speed: impactSpeed, energy: read("impactEnergy") ?? 0 } : null,
            finalGap: read("gap"),
            navBrakeTime: when("robot.t_navBrake"),
            safetyTripTime: when("robot.t_safetyTrip"),
            assessment: assess(
              run,
              {
                bodyRegion: CATALOG.scenarios.find((sc) => sc.model === requested.current.scenario)?.bodyRegion ?? "",
                robot: robotProperties(simulated.current),
              },
              bodyRegions,
              ratingGuidelines as Parameters<typeof assess>[3],
            ),
          });
        } catch (error) {
          setResult({ kind: "error", message: String(error) });
        }
      }
    };
    return () => w.terminate();
  }, []);

  function post(request: Unnumbered<WorkerRequest>) {
    nextId.current += 1;
    if (request.kind === "sweep") latestSweep.current = nextId.current;
    else latest.current = nextId.current;
    worker.current?.postMessage({ ...request, id: nextId.current } as WorkerRequest);
  }

  // Whenever the robot or scenario changes, ask which parameters the study has.
  useEffect(() => {
    setParameters(null);
    setResult({ kind: "idle" });
    requested.current = choice;
    const { source, model } = studyFor(choice, { forListing: true });
    post({ kind: "describe", source, model });
  }, [choice]);

  function simulate() {
    if (!parameters) return;
    for (const p of parameters) {
      const value = values[p.name];
      const text = p.description ?? p.name;
      if (!Number.isFinite(value)) {
        setResult({ kind: "error", message: `${text} needs a number.` });
        return;
      }
      if (p.min != null && value < p.min) {
        setResult({ kind: "error", message: `${text} must be at least ${p.min} ${prettyUnit(p.unit)}.` });
        return;
      }
      if (p.max != null && value > p.max) {
        setResult({ kind: "error", message: `${text} must be at most ${p.max} ${prettyUnit(p.unit)}.` });
        return;
      }
    }
    setResult({ kind: "running" });
    simulated.current = values;
    const { source, model, controller } = studyFor(choice);
    // Parameters the models don't declare (the controller's) aren't Modelica overrides.
    if (controller) {
      post({ kind: "cosimulate", source, model, controller: controller.name, tEnd: MAX_DURATION, overrides: values });
    } else {
      post({ kind: "simulate", source, model, tEnd: MAX_DURATION, dt: 0.001, overrides: values });
    }
  }

  function runSweep() {
    const plan = PLANS.find((p) => p.name === planName);
    if (!plan) return;
    const planChoice = { robot: plan.robot, scenario: plan.scenario };
    const { source, model, controller } = studyFor(planChoice);
    const listing = studyFor(planChoice, { forListing: true });
    setSweep({ kind: "running", done: 0, total: 0 });
    post({
      kind: "sweep",
      plan: plan.name,
      source,
      model,
      listingSource: listing.source,
      controller: controller?.name ?? null,
      bodyRegion: CATALOG.scenarios.find((sc) => sc.model === plan.scenario)?.bodyRegion ?? "",
    });
  }

  const muted = { color: "#666", fontSize: "0.9em" };
  const row = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", margin: "0.4rem 0" };

  function fields(group: ParameterInfo[]) {
    return group.map((p) =>
      p.boolean ? (
        <label key={p.name} style={row}>
          <span>{label(p)}</span>
          <input
            type="checkbox"
            checked={values[p.name] === 1}
            onChange={(e) => setValues({ ...values, [p.name]: e.target.checked ? 1 : 0 })}
          />
        </label>
      ) : (
        <label key={p.name} style={row}>
          <span>{label(p)}</span>
          <input
            type="number"
            step="any"
            min={p.min ?? undefined}
            max={p.max ?? undefined}
            value={values[p.name] ?? ""}
            onChange={(e) => setValues({ ...values, [p.name]: e.target.valueAsNumber })}
            style={{ width: "7rem" }}
          />
        </label>
      ),
    );
  }

  const scenarioParams = parameters?.filter((p) => !p.name.startsWith("robot.")) ?? [];
  const robotParams = parameters?.filter((p) => p.name.startsWith("robot.")) ?? [];

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto", padding: "0 1rem", lineHeight: 1.5 }}>
      <h1>Robot risk lab</h1>
      <p>
        Physics-based risk analysis for autonomous robots, for insurance. Autonomous robots are new enough that
        there are few past insurance claims to learn from, and autonomy changes the risk itself: how often
        accidents happen comes to depend on the robot's own decisions. So this project simulates what happens when
        something goes wrong. Robot models, written by robot makers, are placed into scenario models, written by
        insurers as a test suite, and simulated together, including robots whose navigation decides how to move,
        with a safety layer to catch the decisions that go wrong.
      </p>
      <p>
        <a href="./docs/architecture.html">How it works: a guided tour</a> ·{" "}
        <a href={REPO_URL}>Source code on GitHub</a>
      </p>

      <h2>Live demo: will the robot stop in time?</h2>
      <p>
        Choose a robot and a scenario, change the numbers, and press Simulate. The simulation runs entirely in
        your browser, using the <a href="https://github.com/CogniPilot/rumoca">Rumoca</a> Modelica compiler.
      </p>

      <p style={muted} role="status">
        {simulator.status === "loading" && "Loading the simulator (about 12 MB, so the first visit takes a few seconds)…"}
        {simulator.status === "ready" && "Simulator loaded."}
        {simulator.status === "failed" && `The simulator failed to load: ${simulator.error}`}
      </p>

      {/* noValidate: the page checks values against the models' declared limits itself,
          and explains any problem in words, rather than the browser blocking the submit. */}
      <form noValidate onSubmit={(e) => { e.preventDefault(); simulate(); }}>
        <label style={row}>
          <span>Scenario</span>
          <select value={choice.scenario} onChange={(e) => setChoice({ ...choice, scenario: e.target.value })}>
            {CATALOG.scenarios.map((s) => <option key={s.model} value={s.model}>{s.title}</option>)}
          </select>
        </label>
        {fields(scenarioParams)}

        <label style={{ ...row, marginTop: "1rem" }}>
          <span>Robot</span>
          <select value={choice.robot} onChange={(e) => setChoice({ ...choice, robot: e.target.value })}>
            {CATALOG.robots.map((r) => <option key={r.model} value={r.model}>{r.title}</option>)}
          </select>
        </label>
        {studyFor(choice).controller && (
          <p style={muted}>
            This robot's decisions come from a controller written in C and compiled to WebAssembly. It runs in your
            browser every 10 ms, alongside Rumoca simulating the robot's body.
          </p>
        )}
        {fields(robotParams)}

        {!parameters && simulator.status !== "failed" && <p style={muted}>Reading the models' parameters…</p>}

        <button
          type="submit"
          style={{ marginTop: "1rem" }}
          disabled={!parameters || result.kind === "running" || simulator.status === "failed"}
        >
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
            <p>
              Stops before reaching the person
              {result.finalGap != null && <>, <b>{result.finalGap.toFixed(2)} m</b> short</>}.
            </p>
          )}
          {result.navBrakeTime != null && (
            <p>Navigation began braking at {result.navBrakeTime.toFixed(2)} s.</p>
          )}
          {result.safetyTripTime != null && (
            <p>
              The safety layer's protective field was violated at {result.safetyTripTime.toFixed(2)} s, and the
              safety layer took over braking.
            </p>
          )}
<AssessmentView assessment={result.assessment} />
          <CapabilityView model={requested.current.robot} />
          <p style={muted}>Models: {versionsText(studyFor(requested.current).controller)}.</p>
          <p style={muted}>
            One deterministic run with the values above. A risk estimate would sweep these inputs over their
            uncertain ranges rather than trust a single guess.
          </p>
        </section>
      )}

      <h2>Study plans: many runs, with uncertain inputs varied</h2>
      <p>
        One run with fixed inputs is not a risk estimate. A study plan runs a study many times. The insurer's file
        varies the scenario, the vendor's file states the robot's specifications with their tolerances, and the
        operator's file gives the robot's configuration. Every run is then assessed.
      </p>
      <label style={row}>
        <span>Study plan</span>
        <select value={planName} onChange={(e) => { setPlanName(e.target.value); setSweep({ kind: "idle" }); }}>
          {PLANS.map((p) => <option key={p.name} value={p.name}>{p.title}</option>)}
        </select>
      </label>
      <p style={muted}>{PLANS.find((p) => p.name === planName)?.description}</p>
      <button
        type="button"
        onClick={runSweep}
        disabled={sweep.kind === "running" || simulator.status !== "ready"}
      >
        {sweep.kind === "running" ? "Running…" : "Run study plan"}
      </button>
      {sweep.kind === "running" && sweep.total > 0 && (
        <p style={muted} role="progressbar" aria-valuenow={sweep.done} aria-valuemax={sweep.total}>
          {sweep.done} of {sweep.total} runs
        </p>
      )}
      {sweep.kind === "error" && <p style={{ color: "crimson" }}>Study plan failed: {sweep.message}</p>}
      {sweep.kind === "done" && <SweepView sweep={sweep} />}
    </main>
  );
}

const OUTCOME_TEXT = {
  avoided: "Avoided: no contact.",
  mitigated: "Mitigated: contact, after slowing down.",
  "not mitigated": "Not mitigated: contact without slowing down.",
};

const REGION_NAMES: Record<string, string> = { LowerLeg: "lower leg", Thigh: "thigh" };

/** The assessment of a run: outcome, harm ratings and near-miss measures. */
function AssessmentView({ assessment: a }: { assessment: Assessment }) {
  const muted = { color: "#666", fontSize: "0.9em" };
  return (
    <section style={{ borderTop: "1px solid #ccc", marginTop: "1rem", paddingTop: "0.5rem" }}>
      <h3 style={{ margin: "0.5rem 0" }}>Assessment</h3>
      <p>
        Outcome: <b>{OUTCOME_TEXT[a.outcome]}</b>
      </p>
      {a.contact && (
        <>
          <p>
            Contact with the {REGION_NAMES[a.contact.bodyRegion] ?? a.contact.bodyRegion}: peak force{" "}
            <b>{a.contact.peakForce.toFixed(0)} N</b> (<b>{a.contact.ratings.peakForce}</b>), peak pressure{" "}
            <b>{(a.contact.peakPressure / 1000).toFixed(0)} kPa</b> (<b>{a.contact.ratings.peakPressure}</b>).
            Rating for the body region, its worst measure: <b>{a.contact.regionRating}</b>.
          </p>
          <p>
            The force limit would be reached at a contact speed of {a.contact.permissibleSpeed.toFixed(2)} m/s.
          </p>
        </>
      )}
      <p>
        Near-miss measures (a surrogate, kept apart from harm): closest approach{" "}
        <b>{a.nearMiss.closestApproach.toFixed(2)} m</b>
        {a.outcome === "avoided" && <>, {a.nearMiss.isNearMiss ? "a near miss" : "not a near miss"}</>}
        {a.nearMiss.safetyInterventions != null && <>; safety-layer interventions: {a.nearMiss.safetyInterventions}</>}.
      </p>
      {a.placeholder && (
        <p style={muted}>
          Placeholder values: the body-region data and limits are round numbers for demonstration, not taken from
          ISO/TS 15066, and applying its method to mobile robots is an extrapolation. Ratings follow the style of IIHS
          rating guidelines (body regions v{a.versions.bodyRegions}, rating guidelines v{a.versions.ratingGuidelines}).
        </p>
      )}
    </section>
  );
}

/** The summary of a study plan's runs. */
function SweepView({ sweep: { summary: s, credibility, versions } }: { sweep: Extract<Sweep, { kind: "done" }> }) {
  const muted = { color: "#666", fontSize: "0.9em" };
  const percent = (n: number) => `${((100 * n) / s.runs).toFixed(0)}%`;
  const worst = s.worstContact?.assessment.contact;
  return (
    <section>
      <p>
        <b>{s.runs} runs.</b> Avoided: <b>{s.outcomes.avoided}</b> ({percent(s.outcomes.avoided)}). Mitigated:{" "}
        <b>{s.outcomes.mitigated}</b> ({percent(s.outcomes.mitigated)}). Not mitigated:{" "}
        <b>{s.outcomes.notMitigated}</b> ({percent(s.outcomes.notMitigated)}).
      </p>
      {Object.keys(s.regionRatings).length > 0 && (
        <p>
          Body-region ratings of the contacts:{" "}
          {(["Good", "Acceptable", "Marginal", "Poor"] as const)
            .filter((r) => s.regionRatings[r])
            .map((r) => `${r} ${s.regionRatings[r]}`)
            .join(", ")}
          .
        </p>
      )}
      {worst && (
        <p>
          Worst contact: {worst.peakForce.toFixed(0)} N at {worst.speed.toFixed(2)} m/s ({worst.regionRating}).
        </p>
      )}
      <p>
        Near-miss measures (a surrogate, kept apart from harm): <b>{s.nearMisses}</b> near misses; safety-layer
        interventions: <b>{s.safetyInterventions}</b>.
      </p>
      <p style={muted}>
        Models: {versions.packages}
        {versions.controller && <>; controller {versions.controller}</>}. Files: insurer {versions.insurer}; vendor{" "}
        {versions.vendor}; operator {versions.operator}. Assessment with
        placeholder body regions v{versions.bodyRegions} and rating guidelines v{versions.ratingGuidelines}.
      </p>
      {credibility && <CredibilityView report={credibility} />}
    </section>
  );
}

const CRITICALITY = { G: "green", Y: "yellow", R: "red" } as const;
const CRITICALITY_COLOUR = { G: "#2e7d32", Y: "#b58900", R: "#c62828" } as const;

/**
 * How far a study plan's results can be trusted, following NASA-STD-7009B:
 * each factor's level against its threshold for the plan's context of use.
 * Factors are shown separately, never combined.
 */
function CredibilityView({ report: r }: { report: CredibilityReport }) {
  const muted = { color: "#666", fontSize: "0.9em" };
  const cell = { padding: "0.15rem 0.5rem", borderBottom: "1px solid #ddd", textAlign: "left" as const };
  const table = (label: string, factors: CredibilityReport["capability"]) => (
    <table style={{ borderCollapse: "collapse", margin: "0.5rem 0", fontSize: "0.95em" }} aria-label={label}>
      <thead>
        <tr>
          <th style={cell}>{label}</th>
          <th style={cell}>Level</th>
          <th style={cell}>Threshold</th>
          <th style={cell}></th>
        </tr>
      </thead>
      <tbody>
        {factors.map((f) => (
          <tr key={f.id}>
            <td style={cell}>{f.name.replace("M&S ", "")}</td>
            <td style={cell}>{f.level}</td>
            <td style={cell}>{f.threshold}</td>
            <td style={{ ...cell, color: f.meets ? "#2e7d32" : "#c62828" }}>{f.meets ? "meets" : "gap"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <section style={{ borderTop: "1px solid #ccc", marginTop: "1rem", paddingTop: "0.5rem" }}>
      <h3 style={{ margin: "0.5rem 0" }}>Credibility</h3>
      <p>
        Context of use: <b>{r.context.title}</b>. Decision consequence {r.context.decisionConsequence}, model
        influence {r.context.modelInfluence}: criticality{" "}
        <b style={{ color: CRITICALITY_COLOUR[r.criticality] }}>{CRITICALITY[r.criticality]}</b>.
      </p>
      {table("Model capability (from the vendor's dossier)", r.capability)}
      {table("These results (from the study's assessment)", r.results)}
      <p>
        {r.gaps.length === 0
          ? "Every factor meets its threshold."
          : `${r.gaps.length} of ${r.capability.length + r.results.length} factors fall short of their thresholds.`}
      </p>
      {r.problems.map((p) => <p key={p} style={{ color: "crimson" }}>Problem: {p}</p>)}
      {r.placards.map((p) => <p key={p}><b>Placard:</b> {p}</p>)}
      <ul style={muted}>
        {r.disclosure.map((d) => <li key={d}>{d}</li>)}
      </ul>
      <p style={muted}>
        Levels run from 0 (insufficient evidence) to 4, as defined in NASA-STD-7009B. Following the standard, factors
        aren't combined into a single score.
      </p>
    </section>
  );
}

/** For a single run: the robot model's capability assessment, from its dossier, and what the result relies on. */
function CapabilityView({ model }: { model: string }) {
  const muted = { color: "#666", fontSize: "0.9em" };
  const dossier = DOSSIER_BY_MODEL[model];
  if (!dossier) {
    return (
      <p style={muted}>
        Credibility: this robot model has no dossier, so it has no capability assessment (every NASA-STD-7009B factor
        at level 0). The result relies entirely on the vendor's model, unassessed.
      </p>
    );
  }
  const profile = capabilityProfile(dossier, STANDARD);
  return (
    <p style={muted}>
      Credibility: the model's capability, {dossier.capabilityAssessment.independent ? "independently assessed" : "self-assessed by its vendor"}{" "}
      (NASA-STD-7009B, levels 0 to 4):{" "}
      {profile.map((f) => `${f.name.replace("M&S ", "")} ${f.level}`).join(", ")}.
      {dossier.example && " Its dossier is an example, with no real robot behind it."} A single run has no context of use:
      run a study plan to see the results assessed against thresholds.
    </p>
  );
}
