# Design questions

This project is motivated by the new challenges of analyzing risk when robots are autonomous
([`autonomy.md`](autonomy.md)). Robot models (contributed by robot vendors) and scenario models
(contributed by insurers, as a risk-analysis test suite) are separate but combined for simulation. That raises six questions. This
file records, for each one, what the project does today, which precedents to learn from, and what is
still open. Decisions marked **provisional** were made to get the first steps working and are
expected to change. The project's focus on autonomy ([`autonomy.md`](autonomy.md)) bears on every
question; each section notes how.

## What exists

- [`src/models/RiskLab/`](../src/models/RiskLab/): the shared interface,
  `RiskLab.Interfaces.MobileRobot`, version 0.1.
- [`src/models/ExampleRobots/`](../src/models/ExampleRobots/): three example
  robots. `SimpleAMR` brakes once an obstacle is within sensor range. `TwoLayerAMR` has navigation
  plus a separate safety layer, and a navigation fault can be injected. `ControlledAMR` is a robot
  body driven by a controller in C, compiled to WebAssembly.
- [`src/models/ExampleScenarios/`](../src/models/ExampleScenarios/): two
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

**Today (provisional).** `MobileRobot` 0.2 is one-dimensional: a robot moving along a straight path.

| Direction | Variables |
|---|---|
| Scenario → robot | `obstacleDistance`: distance along the path to the nearest obstacle ahead |
| Operator's configuration | `speedLimit`: the robot travels at it, and every scenario starts the robot at it (question 3) |
| Robot → scenario and assessment | `x`, `v`: distance travelled and speed; `m`: mass; `bumperStiffness`, `contactArea`: its front contact surface, for contact force and pressure (question 2) |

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
2. **A shared, versioned assessment** holds the body-region data and the contact calculation. **Separate rating guidelines** turn measurements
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

**Implemented.**

| Piece | Where | IIHS counterpart |
|---|---|---|
| Measurements: contact speed (`impactSpeed`), distance to the person over time (`gap`) | each scenario model | the test protocol and its instrumented dummy |
| Body region struck | each scenario's annotation `__RiskLab(bodyRegion = ...)` | the protocol's choice of dummy |
| Body-region effective masses and stiffnesses (**placeholders**) | [`src/assessment/body-regions.json`](../src/assessment/body-regions.json) | dummy and injury research |
| Contact force and pressure from the measurements, closest approach, outcome category | [`src/assessment.js`](../src/assessment.js) | criteria computed from dummy readings, such as HIC from accelerations |
| Limits, rating boundaries, near-miss threshold (**placeholders**) | [`src/assessment/rating-guidelines.json`](../src/assessment/rating-guidelines.json), versioned | the rating guidelines |

- The contact model is ISO/TS 15066's transient-contact method: an inelastic collision with the body
  region and the robot's bumper as springs in series, giving a peak force of v·√(μk), where μ is the
  reduced mass and k the combined stiffness.
- **The rating guidelines are a data file applied after the run**, not Modelica, as IIHS's are a
  separate document from its test protocols.
- Ratings use boundaries at 0.8, 1.0 and 1.2 times each limit. Following IIHS, the
  Acceptable/Marginal boundary is the limit itself, and a value on a boundary gets the better rating.
- A run without contact whose closest approach is 0.5 m or less is a near miss (a placeholder
  threshold). Safety-layer interventions are read from `robot.t_safetyTrip`, when the robot has one.
- The page shows each run's assessment, with a placeholder notice. [`tests/assessment.test.mjs`](../tests/assessment.test.mjs)
  checks the arithmetic against hand calculations.

**Open.**
- Real values from ISO/TS 15066 or ISO 10218-2:2025, and whether R15.08 or another mobile-robot
  standard should replace the extrapolation.
- Whether a scenario should strike several body regions, or let a sweep vary the region.
- How scenarios declare their measurements, so the assessment doesn't look them up by name.

**Sources.** [IIHS moderate overlap 2.0 rating guidelines](https://iihs.org/media/6e36bcef-fcdd-4a22-a2b2-cf9390b6ff6c/zVAeaQ/Ratings/Protocols/current/Moderate%202.0%20Rating%20guidelines%20Phase%202_FINAL_May2024.pdf);
[IIHS pedestrian front crash prevention](https://iihs.org/ratings/about-our-tests/front-crash-prevention-pedestrian);
[NHTSA DOT HS 811 382, near-crashes as crash surrogates](https://www.nhtsa.gov/sites/nhtsa.gov/files/documents/dot_hs_811_382.pdf);
[ISO 10218-2:2025](https://www.iso.org/standard/73934.html);
[A3, ISO/TS 15066 explained](https://www.automate.org/tech-papers/iso-ts-15066-explained).

## 3. Who states which uncertainties?

Sweeps vary parameters and initial conditions across their plausible ranges. Each range has an
owner.

**Decided: three owners, each in a separate file, kept apart from the models.**

| Owner | States | Example | Precedent |
|---|---|---|---|
| **Insurer** (the test suite) | Distributions over **scenario** parameters | step-out gap uniform from 0.5 to 3 m | OpenSCENARIO's parameter value distribution files; Euro NCAP's robustness layers |
| **Robot vendor** | The robot's specifications, **with tolerances**, and which settings an operator may configure, within what limits | braking 2.0 ± 0.2 m/s² | a datasheet. These are *claims*; see question 4 |
| **Operator** (the insured) | **Configuration**: speed limit, payload, safety-field settings | speed limit 1.5 m/s | the operational design domain: what they actually run |

- **Models declare what is physically valid** (`min`, `max`). **The files declare what to test.**
  This follows ASAM OpenSCENARIO, whose distribution file is separate from, and refers to, the
  scenario file. SSP likewise keeps parameter values in separate files from the system they
  configure.
- **The robot's speed is the operator's configuration, not the scenario's.** An insurer's test
  shouldn't decide how fast the insured's robot drives. The robot's speed limit moves into the
  robot interface, and scenarios start the robot at that speed.
- **A study plan combines the three files**, with the method, the number of runs and the random
  seed. In automated driving's terms (from the PEGASUS project), a scenario model with parameter
  ranges is a *logical scenario*, and each run of a plan is a *concrete scenario*.

**Decided: the plan format follows OpenSCENARIO's distribution vocabulary, in JSON.** Distributions
are **deterministic** (`DistributionRange`, `DistributionSet`) or **stochastic**
(`UniformDistribution`, `NormalDistribution`, `ProbabilityDistributionSet`, ...), as in
OpenSCENARIO XML's parameter value distribution file. A seed and number of runs are set once for the
whole plan.

**Methods.** Grids and random sampling come straight from OpenSCENARIO. Searching for failures, and
estimating how rare they are, isn't standardized; it will be the project's own addition, built on the
same plan format.

**Autonomy.** The two-layer example shows why operator settings belong in the analysis: the same
protective field that stops the robot in time at 1.5 m/s fails at 2 m/s. Faults also become sweep
dimensions (navigation working or failed), and sweeps should search for the worst cases, not only
sample typical ones, because autonomy tends to fail in rare situations.

**Implemented.** [`src/sweep.js`](../src/sweep.js), shared by the browser and Node.

| File | Owner | Example |
|---|---|---|
| [`src/plans/insurer/`](../src/plans/insurer/) | insurer | `stepOutGap`: `UniformDistribution` from 0.5 to 3 m |
| [`src/plans/vendor/`](../src/plans/vendor/) | robot vendor | `a_brake`: `NormalDistribution`, mean 2.0, variance 0.01, within 1.8 to 2.2; `configurable`: `speedLimit` from 0.3 to 2.0 m/s, ... |
| [`src/plans/operator/`](../src/plans/operator/) | operator | `speedLimit`: 1.5; `m`: `UniformDistribution` from 550 to 750 kg |
| [`src/plans/*.json`](../src/plans/) | whoever runs the study | the three files, method, runs, seed |

- **Ownership is enforced.** The insurer may set only scenario parameters. The vendor may set only
  robot parameters it hasn't left to operators. The operator may set only what the vendor lists as
  configurable, within the vendor's limits. Every value must also be within the model's `min` and
  `max`.
- **Deterministic plans** run every combination of their values (a grid). **Stochastic plans** draw
  their samples from a seeded generator, so a plan always gives the same runs, in any browser or in
  Node.
- Every run is assessed (question 2) and the results summarized: outcome counts, body-region
  ratings, the worst contact, near misses and safety-layer interventions.
- Run a plan with `npm run sweep -- src/plans/ExampleStudy.grid.json`, or in the demo page's "Study
  plans" section. [`tests/sweep.test.mjs`](../tests/sweep.test.mjs) checks the expansion, the
  ownership rules and spot runs against hand calculations.

**Open.**
- Joint distributions: parameters that vary together, which OpenSCENARIO calls multi-parameter
  distributions.
- Fault injection as a sweep dimension. A fault such as `navFault` is a robot parameter today, so
  only the vendor's file could vary it, though it's a test condition (see question 1).
- Searching for failures, and estimating how rare they are.
- Where operator configuration comes from in practice: a policy application, or data from the
  robot's fleet management system.

**Sources.** [ASAM OpenSCENARIO XML, parameter value distribution file](https://openscenario.asam.net/ASAM_OpenSCENARIO_XML/latest/09_reuse_mechanisms/09_03_parameter_distribution.html);
[PEGASUS scenario levels (DLR)](https://elib.dlr.de/196996/1/INSIGHT%20-%202023%20-%20Neurohr.pdf);
[Euro NCAP robustness layers (ESV26-256)](https://static.nhtsa.gov/esv/pdf/ESV/Proceedings/28/ESV26-256.pdf).

## 4. Trust and model credibility

A vendor's model of its own robot may be optimistic.

**Status: implemented, in four stages.** Stage 1 is done: NASA-STD-7009B has been read, and
its definitions are recorded in [`src/credibility/nasa-std-7009b.json`](../src/credibility/nasa-std-7009b.json).
Stage 2 is done: robot models can have a dossier with their capability assessment, checked by
[`src/credibility.js`](../src/credibility.js), with an example for `TwoLayerAMR`. Stage 3 is done:
an insurer's contexts of use set thresholds, study plans carry results assessments, and results
come with a credibility report (levels against thresholds, gaps, placards, disclosure).
Stage 4 is done: spot checks select runs at random from a committed seed, compare measurements with
the vendor's predictions, and record the outcome as validation evidence, demonstrated with synthetic
test data. [`credibility.md`](credibility.md) explains all four.

**Today.** Nothing beyond the project's own tests, which check that the simulation is computed
correctly, not that a model matches a real robot.

**Precedents.**
- **ASME V&V 40** (credibility of computational models, relied on by the FDA for medical devices)
  is *risk-informed*: the evidence a model needs depends on how much the model influences a decision
  and the consequence of a wrong decision, for a stated question and *context of use*. It covers
  physics models, not AI statistical models.
- **NASA-STD-7009B** (2024) assesses credibility in two separate assessments: the model's
  *capability* (five factors, done by its release) and the *results* of a particular use (six
  factors). Each factor has levels 0 to 4 with written definitions, and factors are not to be
  combined. The standard sets no required levels; users set thresholds, guided by *criticality*
  (the consequence of a wrong decision combined with the model's influence on it). Its earlier
  versions had a single eight-factor scale, which the research summary first described; reading
  version B itself corrected that.
- **Euro NCAP's virtual testing** accepts manufacturers' own simulation results. Manufacturers
  qualify their models against physical tests and submit a dossier; Euro NCAP picks scenarios at
  random for physical verification and compares them using defined metrics; a failed comparison
  means the manufacturer must re-simulate. Dummy models must pass prescribed qualification
  procedures.
- **UL 4600** requires a *safety case* (claims, argument and evidence), checked by self-assessment
  and then independent assessment.
- **ASOP 56**, the US actuarial standard on modelling, covers an actuary relying on a model developed
  by others: they must be satisfied with its integrity, disclose the reliance, and manage model risk
  through testing, output validation, review by another professional, and governance.

**Decided: five parts, each from a precedent.**

1. **A dossier for each robot model** (Euro NCAP's dossier; UL 4600's safety case). The vendor
   supplies a file beside its specifications, recording which software version the model represents,
   the evidence that it matches the real robot (physical tests compared with predictions), and its
   assumptions, known limitations and operational design domain.
2. **Credibility assessed with NASA-STD-7009B's two assessments**, each factor with a level and the
   evidence behind it, using the standard's level definitions as written. The robot vendor's
   dossier carries the *capability* assessment (five factors); each study's results carry a
   *results* assessment (six factors), done by whoever runs the study. Factors are never combined
   into a single score.
3. **Required credibility depends on use** (ASME V&V 40; NASA-STD-7009B's criticality). A study plan
   states its context of use, such as screening or pricing. Each context has a criticality (decision
   consequence and model influence) and thresholds for each factor, set in a file the insurer owns;
   a study's summary reports achieved levels against them and flags any gap.
4. **Random spot checks** (Euro NCAP). From a plan, the tool picks runs reproducibly for physical
   testing, compares the physical results with the predictions using a stated metric and tolerance,
   and records the outcome in the dossier. A failure means the vendor must revise the model. Until real
   robots are tested, the workflow will be demonstrated with **clearly labelled synthetic test
   data**.
5. **Disclosure in every result** (NASA-STD-7009; ASOP 56). Every summary states which results rely
   on vendor-supplied models and claims, the model's credibility levels and software version, and
   where values are placeholders.

**Autonomy.** Results must record the version of the robot's software, because an update can change
the risk without any physical change. The dossier ties a model to a software version.

**Open.**
- The metrics and tolerances for comparing physical tests with predictions (Euro NCAP's protocols
  define theirs; their applicability to robots is unexamined).
- Who performs independent assessment of a dossier, and how assessors' independence is shown.

**Sources.** [ASME V&V 40 overview (NIBIB)](https://www.imagwiki.nibib.nih.gov/sites/default/files/asme_vv_40_model_simulation_standard.pdf);
[NASA-STD-7009B](https://standards.nasa.gov/sites/default/files/standards/NASA/B/1/NASA-STD-7009B-Final-3-5-2024.pdf);
[Babula et al., NASA Credibility Assessment Scale](https://ntrs.nasa.gov/api/citations/20090005963/downloads/20090005963.pdf);
[Euro NCAP crash avoidance virtual testing protocol](https://euroncap.com/media/85832/euro-ncap-supporting-protocol-safe-driving-crash-avoidance-virtual-testing-v10.pdf);
[Koopman, UL 4600 safety case](https://users.ece.cmu.edu/~koopman/pubs/Koopman2023_UL4600_Safety_Case.pdf);
[ASOP No. 56](https://www.actuarialstandardsboard.org/?p=20987).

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

**Decided on 2026-11-29.** The second and third items are implemented; the first is a future
option.

- **WebAssembly stays the default; vendor-hosted execution is a future option.** For vendors who
  won't let a binary leave their premises, a controller could run on the vendor's own server, modelled
  on the Modelica Association's **DCP (Distributed Co-simulation Protocol)**, which runs a component
  on a remote machine and exchanges signals over a network. It can't run offline, and the network
  delay becomes part of the controller's timing, which is safety-relevant.
- **Controllers adopt FMI 3.0's co-simulation interface. Implemented.** The example controller
  exports FMI 3.0's co-simulation functions with FMI's signatures, its variables are addressed by
  value reference, and its manifest is `modelDescription.json`, in the structure of FMI's
  `modelDescription.xml`. The master follows FMI's calling sequence. This replaced the project's own
  interface (`reset`, `set_parameter`, `step`) without changing any result. See
  [`real-controllers.md`](real-controllers.md#fmi-30s-interface) for where it differs from a complete
  FMU.
- **Test suites are public; the sample is private. Implemented** with the spot checks of question 4:
  the protocol publishes a SHA-256 commitment to the selection seed, which is revealed only after the
  vendor's predictions are submitted. As IIHS and Euro NCAP publish their protocols,
  scenarios and their distributions are public, so vendors know what they're tested against. As Euro
  NCAP picks its verification tests at random, the seed that selects spot checks (question 4) is kept
  secret until after a vendor submits, so no one can tune a model for just the cases that get checked.
  Results from any private scenarios an insurer runs must be disclosed as such.

**Autonomy.** The robot's decision-making is likely the part vendors most want to keep private, and
it may not be expressible as Modelica equations at all (a learned neural network, for example). The
options run from simplified behavioural models in Modelica, through compiled FMI models, to running
the robot's real software in the loop.

## 6. How contributions are organized

**Today.** Contributions are Modelica packages in `src/models/`, in Modelica's standard layout (see
below). Controllers live in `src/controllers/<name>/`, each a compiled `controller.wasm` plus a
`modelDescription.json` (and, for the example, its C source); a robot names its controller in its
annotation `__RiskLab(controller = ...)`.

**Decided on 2026-11-29.** The first three are implemented; the fourth applies once there are real
contributors.

- **Directory layout: Modelica's standard package structure. Implemented.** Contributions use the standard way of
  splitting a package across files and folders (`package.mo` files and `within` clauses), as the
  Modelica Standard Library does, with a `package.order` file giving each package's order. Rumoca
  supports it: the files are registered once with `sync_workspace_sources` (`registerLibrary` in
  [`src/study.js`](../src/study.js)), after which simulation, parameter listing and stepped sessions
  can all use them, and a study needs only its own few lines. Registering once is about 2.4 times
  faster per run than passing the files with every call.
- **Versioning: Modelica's own annotations, with semantic versioning. Implemented.** Each package declares its
  version (`annotation(version = "...")`) and the interface version it was built against
  (`annotation(uses(RiskLab(version = "0.2.0")))`). A major version change means a breaking change.
  `checkVersions` refuses a library in which a package was built against an incompatible version;
  before 1.0.0, every minor version may break compatibility. Every result (a single run on the page,
  a study plan's summary, `npm run sweep`) records the version of every package it used and, for a
  robot driven by a controller, the controller's version, which stands for the robot's software
  version.
- **The catalog is discovered from the models. Implemented.** A model that extends the robot interface is a robot;
  a model with a `RobotModel` slot is a scenario; titles come from the models' description strings.
  Properties for this project are in a *vendor annotation*, the Modelica standard's place for
  tool-specific information: `annotation(__RiskLab(controller = "..."))` on a robot driven by a
  controller, and `annotation(__RiskLab(bodyRegion = "..."))` on a scenario. Discovery
  (`discoverCatalog` in [`src/study.js`](../src/study.js)) reads each class file's source: Rumoca's
  `list_classes` lists classes, but doesn't report what a class extends or its annotations.
- **Contributions live in their own repositories.** (Applies once there are real contributors; the
  example packages stay here.) Like most Modelica libraries, vendors' and
  insurers' packages live in their own repositories, versioned independently and loaded by version.
  This repository keeps the shared interface (`RiskLab`), the assessment and the examples. Changes to
  the shared interface go through this project, with version numbers, because everyone depends on it.

**Autonomy.** Each robot model's version should identify the version of the autonomy software it
represents, so results can be tied to a software release.
