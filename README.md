# Robot risk lab

**Physics-based risk analysis for robot insurance.**

Insurers price a policy from two estimates: how often losses happen and how severe each one is.
For robots — warehouse mobile robots, collaborative arms, delivery robots — there is little claims
history to estimate either from. This project explores the half that physics can supply: given a
robot's specifications and operating limits, simulate what happens when something goes wrong, and
turn that into evidence an underwriter can use.

It runs [Rumoca](https://github.com/CogniPilot/rumoca), an open-source Modelica compiler and
simulator written in Rust, **in the browser** through its published WebAssembly package
[`@cognipilot/rumoca`](https://www.npmjs.com/package/@cognipilot/rumoca). Models are written in
[Modelica](https://modelica.org/), the equation-based language for physical systems.

## Status

**An early scaffold.** It contains one model and one page:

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

One run with fixed inputs is not a risk estimate. The direction is **uncertainty quantification**:
sweep each uncertain input over its plausible range and report the distribution of outcomes, with
the model's credibility stated alongside its answers.

## Direction

- **Severity from physics**: impact speed and energy, stopping performance, force on a person,
  as functions of the parameters an operator configures (speed limits, payload, sensor delay).
- **Standards as acceptance criteria**: for example ISO/TS 15066's force and pressure limits for
  collaborative robots, and the ANSI/A3 R15.08 series for industrial mobile robots.
- **Scenario validation**: which situations were simulated, and how well they cover the robot's
  operating domain.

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

## License

[Apache License 2.0](LICENSE).
