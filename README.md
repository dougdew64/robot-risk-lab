# Robot risk lab

**Physics-based risk analysis for autonomous robots, for insurance.**

- **[▶ Try the live demo](https://dougdew64.github.io/robot-risk-lab/)**: put a robot into a
  scenario and simulate it in your browser. Nothing to install.
- **[How it works](https://dougdew64.github.io/robot-risk-lab/docs/architecture.html)**: a guided
  tour of the project and the technologies it uses.

Robots are gaining autonomy: warehouse robots, delivery robots and mobile manipulators
increasingly decide for themselves how to move, when to slow down and when to stop. This project is
motivated by the new challenges that autonomy brings to analyzing a robot's risks.

Insurers price a policy from two estimates: how often losses happen and how severe each one is.
Autonomous robots are new enough that there is little claims history to estimate either from. And
autonomy changes the risk itself: how often accidents happen comes to depend on the robot's own
decisions, made by software. This project simulates autonomous robots in situations where something
goes wrong, given their specifications and operating limits, and turns the results into evidence an
underwriter can use.

## Envisioning an IIRS

When a new technology has brought risks insurers couldn't price, insurers have founded independent
institutions to test it. Fire insurers backed Underwriters Laboratories (UL) in 1894, when
electricity was the new risk. Auto insurers founded the
[Insurance Institute for Highway Safety (IIHS)](https://www.iihs.org/), which crash-tests and rates
cars, and whose sister organization, the Highway Loss Data Institute, analyzes claims by vehicle
model.

Autonomous robots look like the next such technology. This project tries to understand what the
toolkit of an envisioned **IIRS, an Insurance Institute for Robot Safety**, would be: how it would
write its tests, rate robots, check manufacturers' claims, and analyze losses. IIRS is a concept
used to frame the project, not an existing organization. **IIHS is the primary precedent** the
project learns from.

| What an IIRS would do | Where this project is |
|---|---|
| Publish test protocols | Scenario models and their distributions, as an insurer's test suite |
| Publish rating guidelines | The harm assessment and its versioned rating guidelines (placeholder values) |
| Verify manufacturers' claims | Model dossiers, credibility reports and spot checks |
| Test robots physically | Spot checks' physical tests (synthetic, for now) |
| Analyze real losses, as the Highway Loss Data Institute does | Not yet |
| Publish ratings for each robot model | Not yet |

It runs [Rumoca](https://github.com/CogniPilot/rumoca), an open-source Modelica compiler and
simulator written in Rust, **in the browser** through its published WebAssembly package
[`@cognipilot/rumoca`](https://www.npmjs.com/package/@cognipilot/rumoca). Models are written in
[Modelica](https://modelica.org/), the equation-based language for physical systems.

## Focus: autonomy

This project focuses on **autonomous** robots, because autonomy adds an entirely new dimension to
risk analysis. How bad an accident is remains mostly physics, but how often accidents happen comes
to depend on the robot's own decisions. And those decisions are software, which:

- changes with every update, so an assessment of one version may not hold for the next;
- is shared by every robot running it, so one flaw can cause many losses at once across a fleet;
- tends to fail in rare situations nobody anticipated, so testing means searching for failures, not
  just sampling typical cases;
- acts on uncertain perception, and interacts with people who react to it in turn.

Mobile robots typically pair "smart" navigation with a separate, safety-rated layer that stops the
robot whatever the navigation decides. A trustworthy safety layer limits how bad things can get,
which makes that arrangement central to the risk analysis of autonomy.

[`docs/autonomy.html`](https://dougdew64.github.io/robot-risk-lab/docs/autonomy.html) discusses all of this in full, with the precedents from
automated driving and mobile robotics that the project learns from, and what the project's first
autonomy example shows.

Real robots run real controller software, in C or C++, often generated from Simulink. The project
will simulate those controllers **compiled to WebAssembly**, coupled to a Modelica model of the
robot's body, so a robot's real behaviour can be explored in the browser and studied at scale in
Node.js. [`docs/real-controllers.html`](https://dougdew64.github.io/robot-risk-lab/docs/real-controllers.html) describes that architecture, and a
working prototype: a controller written in C runs in the demo page every 10 ms, alongside Rumoca
simulating the robot's body.

## What it is being built to do

One simulation with fixed inputs is not a risk estimate. The project is being built around three
kinds of pieces that together make a **safety study**:

- **Robot models** — a library of many robots (mobile robots, collaborative arms, delivery robots
  and more), each a Modelica model of the robot's dynamics, sensing delays, braking and control,
  parameterized by the specifications and limits an operator configures.
- **Environment and scenario models** — a library of many situations the robots operate in: aisles,
  shared workcells, crossings, people and obstacles appearing at different places and times. A
  robot model is placed into a scenario model to form one study, so each robot can be studied
  across many scenarios and each scenario reused across many robots.
- **Parameter and initial-condition sweeps** — logic that runs a study many times, automatically
  varying the robot's parameters (speed limit, payload, sensor delay, braking) and the starting
  conditions (where the person is, how fast the robot is moving, when the hazard appears) across
  their plausible ranges. The result is a distribution of outcomes rather than a single number,
  reported with the model's credibility alongside it.

## Scenarios as an insurer's test suite

Robot models and scenario models are **separate, but combined for simulation**. They meet only
through a shared interface: what the scenario lets the robot sense, and what the robot reports back
(where it is, how fast it is moving, the physical properties that harm assessment needs). That
separation lets two groups contribute independently:

- **Robot vendors** contribute robot models of their products.
- **Insurers** contribute scenario models: in effect, a **risk-analysis test suite** that an insurer
  can run against any robot when evaluating it for an insurance product.

Any robot can then be studied in any scenario that uses its interface, and an insurer's test suite
can be run unchanged against every robot that is submitted to it.

## Learning from precedents

Others have solved closely related problems, and this project aims to learn from their experience,
practices and standards as much as possible, rather than invent its own. In particular:

- **[IIHS](https://www.iihs.org/)**, the Insurance Institute for Highway Safety, is **the primary
  precedent**. It is funded by auto insurers, designs crash tests and rates vehicles against them,
  and its ratings feed into how cars are insured: insurers writing the tests that products are
  evaluated against, which is what an IIRS would do for robots.
- **[Euro NCAP](https://www.euroncap.com/)**, the European New Car Assessment Programme,
  publishes versioned test protocols and assessment criteria ahead of time, so manufacturers know
  what they will be tested against.
- **[FMI](https://fmi-standard.org/)**, the Functional Mock-up Interface, is the standard way to
  exchange simulation models between organizations, including as compiled models that don't reveal
  their internals.
- **[ASAM OpenSCENARIO](https://www.asam.net/standards/detail/openscenario/)** describes driving
  scenarios separately from the vehicles tested in them, for simulation-based testing of automated
  driving.
- **[SSP](https://ssp-standard.org/)**, a companion standard to FMI, describes how simulation
  components are wired together and configured, much like this project's studies.
- **[ASAM OSI](https://www.asam.net/standards/detail/osi/)**, the Open Simulation Interface,
  defines the world descriptions and sensor data passed between scenario simulators, sensor models
  and automated-driving functions. It is the model for this project's interface between robots and
  the world.
- **Robot safety standards** supply acceptance criteria: for example **ISO/TS 15066**'s force and
  pressure limits for collaborative robots, and the **ANSI/A3 R15.08** series and **ISO 3691-4**
  for industrial mobile robots and driverless trucks.
- **Safety of autonomous systems**, from automated driving: the operational design domain (ODD),
  **ISO 21448** (safety of the intended functionality), and **UL 4600** (safety cases for
  autonomous products). Insurers have also begun analyzing autonomy directly, as in Swiss Re's
  study, with Waymo, of claims involving driverless vehicles. See
  [`docs/autonomy.html`](https://dougdew64.github.io/robot-risk-lab/docs/autonomy.html).

The open design questions, and the precedent each one draws on, are tracked in
[`docs/design-questions.html`](https://dougdew64.github.io/robot-risk-lab/docs/design-questions.html).

## Status today

**An early scaffold.** The robot/scenario split exists, with two examples of each:

- The models are Modelica packages in [`src/models/`](src/models/), in Modelica's standard layout:
  one folder per package, one file per class. Each package declares its version, and the interface
  version it was built against; the robots and scenarios on offer are discovered from the models.
- [`src/models/RiskLab/`](src/models/RiskLab/) — the shared interface, version 0.2: a mobile
  robot moving along a straight path.
- [`src/models/ExampleRobots/`](src/models/ExampleRobots/) — example robots,
  standing in for vendors' models:
  - `SimpleAMR` detects an obstacle within its sensor range, waits out its reaction delay, then
    brakes at constant deceleration.
  - `TwoLayerAMR` has **navigation** that plans a gentle stop short of obstacles, and a separate
    **safety layer** whose protective field forces a stop. A navigation perception fault can be
    injected, to see what the safety layer does on its own.
  - `ControlledAMR` is only the robot's body. Its decisions come from the same two layers written
    in C, compiled to WebAssembly
    ([`src/controllers/ExampleTwoLayer/`](src/controllers/ExampleTwoLayer/)), and run as a
    co-simulation by [`src/cosim.js`](src/cosim.js).
- [`src/models/ExampleScenarios/`](src/models/ExampleScenarios/) — example
  scenarios, standing in for an insurer's tests:
  - `PersonAhead`: a person stands in the robot's path.
  - `PersonStepsOut`: a person steps suddenly into the path, closer than navigation can comfortably
    handle.

  Each records the robot's speed and energy if it reaches the person, and ends the run once the
  robot has stopped.
- [`src/study.js`](src/study.js) composes a **study**, one robot placed into one scenario, as a
  two-line Modelica model generated on demand.
- The page lets you choose a robot and a scenario, builds its form from the parameters those models
  declare, simulates the study with Rumoca in a Web Worker, and reports the stopping distance and
  whether, and how hard, the robot reaches the person.
- **Assessment, following IIHS:** scenarios measure, and [`src/assessment.js`](src/assessment.js)
  rates. Each run is classified as avoided, mitigated or not mitigated. A contact's peak force and
  pressure are computed with ISO/TS 15066's body-region method and rated Good, Acceptable, Marginal
  or Poor against versioned rating guidelines. Near misses are recorded separately, as a surrogate.
  **The body-region values and limits are placeholders:** the project doesn't have the standard's
  text, and applying its method to mobile robots is an extrapolation.
- **Study plans:** [`src/sweep.js`](src/sweep.js) runs a study many times. The insurer's, vendor's
  and operator's files ([`src/plans/`](src/plans/)) each state their own uncertainties, in
  OpenSCENARIO's distribution vocabulary, and each owner may set only its own parameters. Plans run
  as a grid or as seeded random samples, in the demo page or with `npm run sweep`, and every run is
  assessed.
- **Credibility, following NASA-STD-7009B:** a robot model's dossier carries its capability
  assessment, a study plan carries a results assessment for an insurer's context of use (such as
  screening or pricing), and every study plan's results come with a credibility report: each
  factor's level against its threshold, gaps, placards and disclosure of what the results rely on.
  Spot checks, after Euro NCAP, compare a vendor's predictions with physical tests of runs chosen at
  random from a committed seed (demonstrated with synthetic test data). See
  [`docs/credibility.html`](https://dougdew64.github.io/robot-risk-lab/docs/credibility.html).
- [`src/models/EmergencyStop.mo`](src/models/EmergencyStop.mo) is the original single,
  self-contained model, kept as the simplest teaching example.

**What is verified, and how.** `npm test` runs EmergencyStop and the example studies through the
same WebAssembly package in Node. It checks stopping distance, stopping time, detection time, when
each layer acted, and impact speed and energy against closed-form answers, with robot and scenario
parameters overridden and faults injected, and runs every robot in the catalog in every scenario.
It also co-simulates the C controller, and checks it agrees with the all-Modelica version to within
what its 10 ms sampling explains, and exactly with hand calculations for the sampled system. It
checks the assessment's forces and ratings against hand calculations, and a study plan's expansion,
ownership rules and spot runs. `npm run test:browser` builds the page, serves the production
bundle, and drives it in Firefox and Chromium with Playwright: it chooses inputs, clicks Simulate,
checks the reported results and assessment against the same closed forms, and runs a study plan,
checking its summary matches the one from Node.

There are no real vendor or insurer models yet, and no search for failures.

## Direction

Beyond the robot models, scenario models and sweeps described above:

- **Severity from physics**: impact speed and energy, stopping performance, force on a person,
  as functions of the parameters an operator configures (speed limits, payload, sensor delay).
- **Standards as acceptance criteria**: for example ISO/TS 15066's force and pressure limits for
  collaborative robots, and the ANSI/A3 R15.08 series for industrial mobile robots.
- **Scenario coverage**: which situations were simulated, and how well they cover the robot's
  operating domain.

## Learning the codebase

[How it works](https://dougdew64.github.io/robot-risk-lab/docs/architecture.html) is a
beginner-friendly tour of the project. It explains HTML, modern JavaScript, TypeScript, React, Web
Workers, WebAssembly, Modelica, Node.js, Vite and the tests, using this project's own code as the
examples. Its source is [`docs/architecture.html`](docs/architecture.html).

## Running it

Requires Node 22 or later.

```sh
npm install
npm test          # the models and studies against closed forms, in Node
npx playwright install firefox chromium   # once, before the first browser test
npm run test:browser                      # the page in Firefox and Chromium
npm run dev       # the page, at the URL Vite prints
npm run build     # type-check and production build into dist/
npm run build:controllers   # recompile C controllers to WebAssembly (needs Clang with wasm32 support)
npm run sweep -- src/plans/ExampleStudy.grid.json   # run a study plan in Node and print a summary
npm run spotcheck -- predict | select | synthesize | compare   # spot checks (see docs/credibility.html)
```

The Rumoca WebAssembly module is about 38 MB (12 MB compressed), so the first load takes a moment.

## Publishing

Every push to `main` runs [`.github/workflows/pages.yml`](.github/workflows/pages.yml) on GitHub:
it runs both test suites, builds the site, and publishes it to
[GitHub Pages](https://dougdew64.github.io/robot-risk-lab/). If a test fails, nothing is published
and the previous site stays up.

## License

[Apache License 2.0](LICENSE).
