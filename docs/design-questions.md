# Design questions

Robot models (contributed by robot vendors) and scenario models (contributed by insurers, as a
risk-analysis test suite) are separate but combined for simulation. That raises six questions. This
file records, for each one, what the project does today, which precedents to learn from, and what is
still open. Decisions marked **provisional** were made to get the first steps working and are
expected to change. The project's focus on autonomy ([`autonomy.md`](autonomy.md)) bears on every
question; each section notes how.

## What exists

- [`src/models/RiskLab.mo`](../src/models/RiskLab.mo): the shared interface,
  `RiskLab.Interfaces.MobileRobot`, version 0.1.
- [`src/models/robots/ExampleRobots.mo`](../src/models/robots/ExampleRobots.mo): two example
  robots. `SimpleAMR` brakes once an obstacle is within sensor range. `TwoLayerAMR` has navigation
  plus a separate safety layer, and a navigation fault can be injected.
- [`src/models/scenarios/ExampleScenarios.mo`](../src/models/scenarios/ExampleScenarios.mo): two
  example scenarios. In `PersonAhead`, a person stands in the robot's path. In `PersonStepsOut`, a
  person steps suddenly into it.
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

**Decided: two levels.** Real robots run real controller software (C/C++, often generated from
Simulink), which expects what real sensors produce, not a perception result. So the interface splits
in two ([`real-controllers.md`](real-controllers.md)):

1. **Inside the robot, defined by each vendor:** controller, plant and sensor models wired through
   the robot's real input and output signals. Scenarios never see this level.
2. **Between robot and world, standardized by this project:** a *description of the world* (where
   objects and people are, their shapes and how they move) that the robot's own sensor models turn
   into sensor data, plus the robot body's motion in return.

Today's `obstacleDistance` interface stays as a deliberately low-fidelity level, for quick
behavioural models and screening sweeps.

**Prototype.** `ExampleRobots.ControlledAMR` is a plant whose acceleration is an `input`, driven by
a controller written in C and compiled to WebAssembly. Its controller still reads
`obstacleDistance`, so level 2 is not yet exercised; level 1 is the controller's manifest
(inputs from `robot.obstacleDistance` and `robot.v`, output to `a_cmd`).

**Precedents to study.** ASAM OSI (Open Simulation Interface), which defines world "ground truth"
and sensor data for automated-driving simulation, and is the closest model for level 2. FMI, for how
component interfaces are declared and versioned. SSP, for how components are wired into a system.
ASAM OpenSCENARIO, for how a scenario describes a world without describing the vehicle under test.

**Open.**
- What the world description contains first: two-dimensional motion, shapes and footprints, moving
  people, occlusion?
- How much of OSI to adopt directly, rather than imitate.
- Separate interfaces per robot type (mobile robots, arms, delivery robots), or one general
  interface?
- How interface versions are managed. `RiskLab` carries `annotation(version = "0.1.0")`, but nothing
  checks it yet.
- The convention that every scenario names its slot `RobotModel` is part of the contract, but is
  written down only here.

**Autonomy.** Today a robot senses only the distance to the nearest obstacle, and perception is
modelled inside the robot (the navigation fault is a robot parameter). Autonomy needs richer
perception inputs, scenarios with agents that respond to the robot, and perhaps a way for a
scenario or test protocol to require a fault: "run this test with navigation failed".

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
  scenario-specific code. A controller's manifest already declares its events (when navigation
  braked, when the safety layer tripped), which the co-simulation records under the same names as
  the all-Modelica robot's; scenarios could declare outcomes the same way. Today the page looks for `impactSpeed`, `gap`, `robot.t_navBrake` and
  `robot.t_safetyTrip` by name.

**Autonomy.** For autonomous robots, how often the robot gets close to harm matters as much as the
harm itself. Each safety-layer stop is a near miss that navigation didn't prevent, so near misses
are an outcome worth measuring, not just contacts.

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

**Autonomy.** The two-layer example shows operator settings matter directly: the same protective
field that stops the robot in time at 1.5 m/s fails at 2 m/s. Faults also become sweep dimensions
(navigation working or failed), and sweeps should search for the worst cases, not only sample
typical ones, because autonomy tends to fail in rare situations.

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

**Autonomy.** UL 4600's *safety case* is a precedent for structuring that evidence. Results must
also record the version of the robot's software, because an update can change the risk without any
physical change.

## 5. Intellectual property and black-box models

**Today.** All models are Modelica source, readable by anyone.

**Decided: controllers are delivered as WebAssembly.** A prototype works
([`real-controllers.md`](real-controllers.md#the-prototype)). Real controllers will be compiled to
WebAssembly, so they can run in the browser and also, unchanged, in Node.js for large studies
([`real-controllers.md`](real-controllers.md)). A vendor can compile its controller to WebAssembly
itself and supply only the binary, which hides more than source code does. It isn't a strong
protection, though, because WebAssembly can be decompiled.

**Precedents to study.** FMI, which exists largely so organizations can exchange compiled models
without revealing their internals. Checked: Rumoca 0.10.4 can't import FMUs (it can export eFMI),
and standard FMUs carry native binaries that a browser can't load, which is why WebAssembly is
the delivery format.

**Open.**
- Is WebAssembly's level of protection enough for vendors, or will some controllers have to run
  only on a vendor's own server?
- Whether to wrap WebAssembly controllers in an FMI-style interface, so the same controller could
  also be used in standard FMI tools.
- Should parts of an insurer's test suite stay private, so robots can't be tuned to pass it?

**Autonomy.** The robot's decision-making is likely the part vendors most want to keep private, and
it may not be expressible as Modelica equations at all (a learned neural network, for example). The
options run from simplified behavioural models in Modelica, through compiled FMI models, to running
the robot's real software in the loop.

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
- Controllers live in `src/controllers/<name>/`, each a compiled `controller.wasm` plus a
  `controller.json` manifest (and, for the example, its C source). A robot in the catalog names its
  controller.

**Autonomy.** Each robot model's version should identify the version of the autonomy software it
represents, so results can be tied to a software release.
