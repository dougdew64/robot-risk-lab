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

**Decided: follow IIHS, measure then rate.** IIHS separates *measuring* from *rating*, and the
testing body owns both. A test protocol defines the test and the instrumented dummies, which record
physical measurements by body region. Separate, published, versioned *rating guidelines* turn the
measurements into ratings (Good, Acceptable, Marginal, Poor), with boundaries tied to injury
reference values. A body region's rating is its worst single measure. This project follows the same
structure:

1. **Scenarios are the test protocols, and they measure.** They record contact speed, the body
   region struck, the closest approach, and safety-layer interventions. They don't rate.
2. **A shared, versioned assessment library** (`RiskLab.Assessment`, not yet written) holds the
   body-region data and the contact calculation. **Separate rating guidelines** turn measurements
   into ratings per body region, worst measure wins. Both belong to the testing side, not to robot
   vendors and not to individual scenarios.
3. **The robot interface gains contact properties** (for example, bumper stiffness and contact
   area) alongside mass, because contact force depends on them.

**Decided: move toward the standards' criteria.** ISO/TS 15066, now incorporated into ISO
10218-2:2025, gives the accepted method for robot–human contact. Each body region has a maximum
permissible force and pressure, an effective mass and an effective stiffness. The contact is treated
as an inelastic collision with the body region acting as a spring, giving a permissible energy of
F²/2k and from it a maximum permissible contact speed. Three cautions, to be stated wherever the
criteria appear:

- **The values are placeholders.** The project doesn't have access to the text of ISO/TS 15066 or
  ISO 10218-2:2025, and the published summaries can't be relied on for the numbers. Every value
  must be marked as a placeholder until checked against the standard.
- **Applying it to mobile robots is an extrapolation.** ISO 10218-2:2025 excludes robots on mobile
  platforms. How ANSI/A3 R15.08 treats contact with a person hasn't been established.
- **The standard describes its limits as preliminary**, based on a literature survey.

**Decided: near misses are a separate, labelled surrogate measure.** IIHS doesn't count near misses:
its crash ratings measure injury. Its crash *prevention* tests grade outcomes short of harm, by
whether the vehicle avoids a collision or reduces its speed before it. NHTSA and naturalistic
driving research (SHRP2) do count near-crashes, as surrogates for crashes, which are 10–15 times
rarer. NHTSA cautions that analyses mixing crashes and near-crashes underestimate how much a factor
raises crash risk, and that the most severe near-crashes are the best surrogates. So:

- Each run is classified in the style of IIHS's crash prevention tests: **avoided**, **mitigated**
  (contact at reduced speed) or **not mitigated**.
- Near-miss measures (closest approach, safety-layer interventions) are recorded separately and
  labelled as surrogates, never mixed into harm.

**Today.** Scenarios still compute `impactSpeed` and `impactEnergy` themselves, and the page looks
for `impactSpeed`, `gap`, `robot.t_navBrake` and `robot.t_safetyTrip` by name. A controller's
manifest already declares its events, which the co-simulation records under the same names as the
all-Modelica robot's; scenarios could declare their measurements the same way.

**Open.**
- Which body region a scenario strikes, and how: a fixed choice per scenario, as IIHS fixes its
  dummies, or a parameter a sweep varies?
- What threshold makes a closest approach count as a near miss.
- Whether the rating guidelines are Modelica, or a data file applied to results after the run (as
  IIHS's are a separate document from its test protocols).

**Sources.** [IIHS moderate overlap 2.0 rating guidelines](https://iihs.org/media/6e36bcef-fcdd-4a22-a2b2-cf9390b6ff6c/zVAeaQ/Ratings/Protocols/current/Moderate%202.0%20Rating%20guidelines%20Phase%202_FINAL_May2024.pdf);
[IIHS pedestrian front crash prevention](https://iihs.org/ratings/about-our-tests/front-crash-prevention-pedestrian);
[NHTSA DOT HS 811 382, near-crashes as crash surrogates](https://www.nhtsa.gov/sites/nhtsa.gov/files/documents/dot_hs_811_382.pdf);
[ISO 10218-2:2025](https://www.iso.org/standard/73934.html);
[A3, ISO/TS 15066 explained](https://www.automate.org/tech-papers/iso-ts-15066-explained).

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
