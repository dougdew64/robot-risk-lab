# Robot risk lab

**Physics-based risk analysis for robot insurance.**

- **[▶ Try the live demo](https://dougdew64.github.io/robot-risk-lab/)**: simulate a robot's
  emergency stop in your browser. Nothing to install.
- **[How it works](https://dougdew64.github.io/robot-risk-lab/docs/architecture.html)**: a guided
  tour of the project and the technologies it uses.

Insurers price a policy from two estimates: how often losses happen and how severe each one is.
For robots — warehouse mobile robots, collaborative arms, delivery robots — there is little claims
history to estimate either from. This project explores the half that physics can supply: given a
robot's specifications and operating limits, simulate what happens when something goes wrong, and
turn that into evidence an underwriter can use.

It runs [Rumoca](https://github.com/CogniPilot/rumoca), an open-source Modelica compiler and
simulator written in Rust, **in the browser** through its published WebAssembly package
[`@cognipilot/rumoca`](https://www.npmjs.com/package/@cognipilot/rumoca). Models are written in
[Modelica](https://modelica.org/), the equation-based language for physical systems.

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

- **[IIHS](https://www.iihs.org/)**, the Insurance Institute for Highway Safety, is funded by auto
  insurers. It designs crash tests and rates vehicles against them, and its ratings feed into how
  cars are insured. That is the closest precedent for insurers writing the tests that products are
  evaluated against.
- **[Euro NCAP](https://www.euroncap.com/)**, the European New Car Assessment Programme,
  publishes versioned test protocols and assessment criteria ahead of time, so manufacturers know
  what they will be tested against.
- **[FMI](https://fmi-standard.org/)**, the Functional Mock-up Interface, is the standard way to
  exchange simulation models between organizations, including as compiled models that don't reveal
  their internals.
- **[ASAM OpenSCENARIO](https://www.asam.net/standards/detail/openscenario/)** describes driving
  scenarios separately from the vehicles tested in them, for simulation-based testing of automated
  driving.
- **Robot safety standards** supply acceptance criteria: for example **ISO/TS 15066**'s force and
  pressure limits for collaborative robots, and the **ANSI/A3 R15.08** series for industrial
  mobile robots.

The open design questions, and the precedent each one draws on, are tracked in
[`docs/design-questions.md`](docs/design-questions.md).

## Status today

**An early scaffold.** The robot/scenario split exists, with one example of each:

- [`src/models/RiskLab.mo`](src/models/RiskLab.mo) — the shared interface, version 0.1: a mobile
  robot moving along a straight path.
- [`src/models/robots/ExampleRobots.mo`](src/models/robots/ExampleRobots.mo) — an example robot,
  standing in for a vendor's model: it detects an obstacle within its sensor range, waits out its
  reaction delay, then brakes at constant deceleration.
- [`src/models/scenarios/ExampleScenarios.mo`](src/models/scenarios/ExampleScenarios.mo) — an
  example scenario, standing in for an insurer's test: a person stands in the robot's path. It
  records the robot's speed and energy if it reaches the person, and ends the run once the robot
  has stopped.
- [`src/study.js`](src/study.js) composes a **study**, one robot placed into one scenario, as a
  two-line Modelica model generated on demand.
- The page lets you choose a robot and a scenario, builds its form from the parameters those models
  declare, simulates the study with Rumoca in a Web Worker, and reports the stopping distance and
  whether, and how hard, the robot reaches the person.
- [`src/models/EmergencyStop.mo`](src/models/EmergencyStop.mo) is the original single,
  self-contained model, kept as the simplest teaching example.

**What is verified, and how.** `npm test` runs EmergencyStop and the example study through the
same WebAssembly package in Node. It checks stopping distance, stopping time, detection time and
impact speed and energy against closed-form answers, with robot and scenario parameters overridden,
and runs every robot in the catalog in every scenario. `npm run test:browser` builds the page,
serves the production bundle, and drives it in Firefox and Chromium with Playwright: it chooses
inputs, clicks Simulate, and checks the reported results against the same closed forms.

There are no real vendor or insurer models yet, and no sweeps.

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
```

The Rumoca WebAssembly module is about 38 MB (12 MB compressed), so the first load takes a moment.

## Publishing

Every push to `main` runs [`.github/workflows/pages.yml`](.github/workflows/pages.yml) on GitHub:
it runs both test suites, builds the site, and publishes it to
[GitHub Pages](https://dougdew64.github.io/robot-risk-lab/). If a test fails, nothing is published
and the previous site stays up.

## License

[Apache License 2.0](LICENSE).
