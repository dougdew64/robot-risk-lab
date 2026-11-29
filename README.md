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

## Status today

**An early scaffold.** It contains the first robot model and one page that runs it once:

- [`src/models/EmergencyStop.mo`](src/models/EmergencyStop.mo) — a mobile robot detects a person
  ahead, waits out its reaction delay, then brakes at constant deceleration.
- The page sets the robot's mass, speed, delay and braking, simulates the stop with Rumoca in a
  Web Worker, and reports the stopping distance and — if it reaches the person — the impact speed
  and kinetic energy.

**What is verified, and how.** `npm test` runs the model through the same WebAssembly package in
Node and checks the stopping distance, stopping time and impact speed against the closed-form
solution, including with a parameter override. `npm run test:browser` builds the page, serves the
production bundle, and drives it in Firefox and Chromium with Playwright: it sets the inputs, clicks
Simulate, and checks the reported stopping distance, stopping time, impact speed and energy against
the same closed form.

There are no scenario models or sweeps yet. EmergencyStop is the first worked example, and the page,
the Web Worker, Rumoca and the tests are the machinery that later models will use too.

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
npm test          # the model against its closed form, in Node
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
