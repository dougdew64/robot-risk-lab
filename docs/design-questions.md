# Design questions

Robot models (contributed by robot vendors) and scenario models (contributed by insurers, as a
risk-analysis test suite) are separate but combined for simulation. That raises six questions. This
file records, for each one, what the project does today, which precedents to learn from, and what is
still open. Decisions marked **provisional** were made to get the first step working and are
expected to change.

## Step 1: what exists

- [`src/models/RiskLab.mo`](../src/models/RiskLab.mo): the shared interface,
  `RiskLab.Interfaces.MobileRobot`, version 0.1.
- [`src/models/robots/ExampleRobots.mo`](../src/models/robots/ExampleRobots.mo): one example robot,
  `ExampleRobots.SimpleAMR`.
- [`src/models/scenarios/ExampleScenarios.mo`](../src/models/scenarios/ExampleScenarios.mo): one
  example scenario, `ExampleScenarios.PersonAhead`.
- [`src/study.js`](../src/study.js): composes a study as
  `model Study extends <scenario>(redeclare model RobotModel = <robot>); end Study;`.

The mechanism is standard Modelica: the interface is a `partial model`, a robot `extends` it, and a
scenario holds the robot in a `replaceable model RobotModel` slot that a study fills with
`redeclare`. Rumoca 0.10.4 supports all of this; [`tests/study.test.mjs`](../tests/study.test.mjs)
checks the results against closed-form answers.

---

## 1. How detailed is the interface?

What passes between a robot and a scenario. It is the hardest decision to change later, because
every robot and every scenario depends on it.

**Today (provisional).** `MobileRobot` 0.1 is one-dimensional: a robot moving along a straight path.

| Direction | Variables |
|---|---|
| Scenario → robot | `obstacleDistance`: distance along the path to the nearest obstacle ahead |
| Scenario sets, at the start | `v0`: the robot's starting speed (the scenario binds it with `final`) |
| Robot → scenario | `x`, `v`: distance travelled and speed; `m`: mass, for harm assessment |

**Precedents to study.** FMI, for how model interfaces are declared and versioned. ASAM
OpenSCENARIO, for how a scenario describes a world without describing the vehicle under test.

**Open.**
- What comes next: two-dimensional motion, the robot's footprint, a sensor's field of view,
  occlusion?
- Separate interfaces per robot type (mobile robots, arms, delivery robots), or one general
  interface?
- How interface versions are managed. `RiskLab` carries `annotation(version = "0.1.0")`, but nothing
  checks it yet.
- The convention that every scenario names its slot `RobotModel` is part of the contract, but is
  written down only here.

## 2. Who owns the harm calculation?

**Today (provisional).** The scenario. `PersonAhead` records `impactSpeed` and `impactEnergy` when
the robot reaches the person, using the robot's `m` and `v` from the interface. The robot model
doesn't compute its own harm. The scenario also decides when its test is over: it calls
`terminate()` once the robot has stopped.

**Precedents to study.** IIHS and Euro NCAP: the testing body, not the manufacturer, defines and
measures the outcomes. ISO/TS 15066's force and pressure limits as acceptance criteria.

**Open.**
- Kinetic energy is a stand-in. Real harm criteria need contact force and pressure, which depend on
  the robot's contact stiffness and geometry. Should the interface carry those?
- Should harm calculations live in each scenario, or in a shared library that all scenarios use?
- How a scenario declares its outcomes, so the page and sweeps can find them without
  scenario-specific code. Today the page looks for `impactSpeed` by name.

## 3. Who states which uncertainties?

Sweeps vary parameters and initial conditions across their plausible ranges. Each range has an
owner.

**Today (provisional).** Parameters and their limits are declared in the models, using standard
Modelica attributes (`unit`, `min`, `max`). The page reads them through Rumoca's
`model_parameter_metadata`, and they split along the same line as the models:

- Robot parameters (`robot.m`, `robot.sensorRange`, `robot.t_react`, `robot.a_brake`): the vendor's.
- Scenario parameters (`personDistance`, `robotSpeed`): the insurer's.

No ranges or distributions exist yet, and there are no sweeps.

**Open.**
- Where ranges live: in the models, or in a separate study configuration?
- Operator settings (speed limit, payload) belong to neither the vendor nor the insurer. Where do
  they go? `robotSpeed` is a scenario parameter today, but it's arguably the operator's speed limit.
- Distributions (uniform, normal, from data) versus plain ranges.

## 4. Trust and model credibility

A vendor's model of its own robot may be optimistic.

**Today.** Nothing beyond the project's own tests, which check that the simulation is computed
correctly, not that a model matches a real robot.

**Precedents to study.** How IIHS and Euro NCAP handle manufacturer-supplied data versus their own
physical tests. Established practice for credibility of computational models.

**Open.**
- What evidence a robot model needs (physical test data, independent review) before an insurer
  relies on it.
- How a study reports credibility alongside its results.

## 5. Intellectual property and black-box models

**Today.** All models are Modelica source, readable by anyone.

**Precedents to study.** FMI, which exists largely so organizations can exchange compiled models
without revealing their internals. Rumoca's package mentions FMI internally; whether it can import
FMI models has not been checked.

**Open.**
- Will vendors need to supply black-box robot models?
- Should parts of an insurer's test suite stay private, so robots can't be tuned to pass it?

## 6. How contributions are organized

**Today (provisional).** One Modelica package per contributor, one file per package:

- `src/models/RiskLab.mo`: the shared interfaces, owned by this project.
- `src/models/robots/`: robot packages (today, `ExampleRobots`).
- `src/models/scenarios/`: scenario packages (today, `ExampleScenarios`).

The page and the tests gather every file in these folders. The list of robots and scenarios to
offer is `CATALOG` in [`src/study.js`](../src/study.js); their parameters come from the models
themselves.

**Open.**
- Larger packages will want Modelica's standard directory layout (`package.mo` files and `within`
  clauses). Rumoca's `simulate_model` takes a single source string; its source-root functions may
  support the standard layout, but that hasn't been tried.
- Versioning each contributor's package, and recording which versions a study used.
- Whether the catalog should be discovered from the models rather than listed by hand.
