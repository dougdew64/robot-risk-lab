// Drives the page the way a person does: set the inputs, click Simulate, read
// the answer. The expected numbers are the closed form in EmergencyStop.mo, the
// same oracle tests/smoke.test.mjs uses in Node, so this checks that the worker,
// the WebAssembly load and the page's reading of the result all hold up in a
// real browser.

import { expect, test } from "@playwright/test";

test("with the defaults, the robot reaches the person and the page reports the closed form", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Simulate" }).click();

  // Stopping distance v0*t_react + v0^2/(2*a_brake) = 1.6 m, time t_react + v0/a_brake = 1.3 s.
  await expect(page.getByText("Stops after")).toHaveText("Stops after 1.60 m in 1.30 s.");
  // A person 1.0 m ahead: v = sqrt(2.4) = 1.549 m/s, E = 0.5 * 1400 * 2.4 = 1680 J.
  await expect(page.getByText("Reaches the person")).toHaveText(
    "Reaches the person at 1.55 m/s, carrying 1680 J of kinetic energy.",
  );
});

test("a person beyond the stopping distance is never reached", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Distance from the robot to the person at the start").fill("2");
  await page.getByRole("button", { name: "Simulate" }).click();

  await expect(page.getByText("Stops after")).toHaveText("Stops after 1.60 m in 1.30 s.");
  await expect(page.getByText("Stops before reaching the person")).toHaveText(
    "Stops before reaching the person, 0.40 m short.",
  );
});

test("a changed input reaches the simulation", async ({ page }) => {
  await page.goto("/");
  // Halving the deceleration: 0.6 m during the delay plus 2^2/(2*1) = 2.0 m braking.
  await page.getByLabel("Braking deceleration").fill("1");
  await page.getByRole("button", { name: "Simulate" }).click();

  await expect(page.getByText("Stops after")).toHaveText("Stops after 2.60 m in 2.30 s.");
});

test("the page reports when the simulator has loaded, and links to the guide", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Simulator loaded.");

  await page.getByRole("link", { name: "How it works: a guided tour" }).click();
  await expect(page).toHaveTitle("Robot risk lab: how it works");
});

test("a value below a parameter's declared minimum is refused with an explanation", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Braking deceleration").fill("0");
  await page.getByRole("button", { name: "Simulate" }).click();

  // The robot model declares a_brake(min = 0.1); the page enforces it.
  await expect(page.getByText("Braking deceleration must be at least 0.1 m/s².")).toBeVisible();
});

test("the form is built from the chosen robot's and scenario's parameters", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("combobox", { name: "Scenario" })).toHaveValue("ExampleScenarios.PersonAhead");
  await expect(page.getByRole("combobox", { name: "Robot" })).toHaveValue("ExampleRobots.SimpleAMR");
  // From the scenario model.
  await expect(page.getByLabel("Distance from the robot to the person at the start (m)")).toHaveValue("1");
  // From the robot model, with units from its Modelica declarations. The speed
  // is the operator's configuration, so it belongs to the robot.
  await expect(page.getByLabel("Speed limit, configured by the operator (m/s)")).toHaveValue("2");
  await expect(page.getByLabel("Obstacle detection range (m)")).toHaveValue("5");
  await expect(page.getByLabel("Robot plus payload mass (kg)")).toHaveValue("1400");
});

test("a person beyond sensor range is detected only once in range", async ({ page }) => {
  await page.goto("/");
  // Range 1.5 m, person 3 m ahead: detected after 1.5 m, stops at 3.1 m, at t = 2.05 s.
  await page.getByLabel("Distance from the robot to the person at the start").fill("3");
  await page.getByLabel("Obstacle detection range").fill("1.5");
  await page.getByRole("button", { name: "Simulate" }).click();

  await expect(page.getByText("Stops after")).toHaveText("Stops after 3.10 m in 2.05 s.");
  // v = sqrt(0.4) = 0.632 m/s, E = 0.5 * 1400 * 0.4 = 280 J.
  await expect(page.getByText("Reaches the person")).toHaveText(
    "Reaches the person at 0.63 m/s, carrying 280 J of kinetic energy.",
  );
});

test("the two-layer robot: navigation brakes, then the safety layer takes over when a person steps out", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Scenario" }).selectOption("ExampleScenarios.PersonStepsOut");
  await page.getByRole("combobox", { name: "Robot" }).selectOption("ExampleRobots.TwoLayerAMR");
  // The form now shows the step-out scenario's and the two-layer robot's parameters.
  await expect(page.getByLabel("How far ahead of the robot the person steps out (m)")).toHaveValue("1.5");
  await expect(page.getByLabel("Safety: protective field length (m)")).toHaveValue("0.8");
  await page.getByRole("button", { name: "Simulate" }).click();

  // Closed form in tests/study.test.mjs: safety trip at 1 + 1.5 - sqrt(0.85) = 1.58 s.
  await expect(page.getByText("Navigation began braking")).toHaveText("Navigation began braking at 1.00 s.");
  await expect(page.getByText("protective field was violated")).toContainText("at 1.58 s");
  await expect(page.getByText("Stops before reaching the person")).toHaveText(
    "Stops before reaching the person, 0.54 m short.",
  );
});

test("a navigation fault, injected with a checkbox: only the safety layer acts", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Scenario" }).selectOption("ExampleScenarios.PersonStepsOut");
  await page.getByRole("combobox", { name: "Robot" }).selectOption("ExampleRobots.TwoLayerAMR");
  const fault = page.getByLabel("Navigation: inject a perception fault");
  await expect(fault).not.toBeChecked();
  await fault.check();
  await page.getByRole("button", { name: "Simulate" }).click();

  // Safety trip at 1 + 0.7 / 1.5 = 1.47 s; stops 0.0875 m short.
  await expect(page.getByText("protective field was violated")).toContainText("at 1.47 s");
  await expect(page.getByText("Stops before reaching the person")).toHaveText(
    "Stops before reaching the person, 0.09 m short.",
  );
  await expect(page.getByText("Navigation began braking")).toHaveCount(0);
});

test("a robot whose controller is C compiled to WebAssembly runs in the browser", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Scenario" }).selectOption("ExampleScenarios.PersonStepsOut");
  await page.getByRole("combobox", { name: "Robot" }).selectOption("ExampleRobots.ControlledAMR");
  await expect(page.getByText("controller written in C and compiled to WebAssembly")).toBeVisible();
  // The controller's parameters come from its manifest, alongside the plant's from Rumoca.
  await expect(page.getByLabel("Robot plus payload mass (kg)")).toHaveValue("600");
  await expect(page.getByLabel("Safety: protective field length (m)")).toHaveValue("0.8");
  // Run-control parameters aren't offered.
  await expect(page.getByText("End the run as soon as the robot has stopped")).toHaveCount(0);

  await page.getByLabel("Navigation: inject a perception fault").check();
  await page.getByRole("button", { name: "Simulate" }).click();

  // Sampled every 10 ms (tests/cosim.test.mjs): the person steps out 1.5 m
  // ahead at t = 1 s; the first sample with the gap within 0.8 m is 1.47 s;
  // braking from 1.57 s, 0.855 m after the step-out, then 0.5625 m more:
  // 1.5 - 1.4175 = 0.0825 m short.
  await expect(page.getByText("protective field was violated")).toContainText("at 1.47 s");
  await expect(page.getByText("Stops before reaching the person")).toHaveText(
    "Stops before reaching the person, 0.08 m short.",
  );
});

test("each run is assessed: outcome, harm ratings and near-miss measures, marked as placeholders", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Simulate" }).click();

  // SimpleAMR reaches the person 1 m ahead at 1.55 m/s (tests/assessment.test.mjs):
  // peak force 2089 N against a 400 N placeholder limit: Poor; pressure Good.
  await expect(page.getByText("Outcome:")).toHaveText("Outcome: Mitigated: contact, after slowing down.");
  await expect(page.getByText("Contact with the lower leg")).toContainText("peak force 2089 N (Poor)");
  await expect(page.getByText("Contact with the lower leg")).toContainText("peak pressure 209 kPa (Good)");
  await expect(page.getByText("Contact with the lower leg")).toContainText("its worst measure: Poor");
  await expect(page.getByText("Placeholder values")).toBeVisible();
  // Every result says which model versions it used.
  await expect(page.getByText("Models: ")).toHaveText("Models: ExampleRobots 0.1.0, ExampleScenarios 0.1.0, RiskLab 0.2.0.");
});

test("a near miss is reported as a surrogate measure", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Robot" }).selectOption("ExampleRobots.TwoLayerAMR");
  await page.getByLabel("Distance from the robot to the person at the start").fill("6");
  await page.getByLabel("Navigation: inject a perception fault").check();
  await page.getByRole("button", { name: "Simulate" }).click();

  // The safety layer alone stops the robot 0.0875 m short (tests/study.test.mjs).
  await expect(page.getByText("Outcome:")).toHaveText("Outcome: Avoided: no contact.");
  await expect(page.getByText("Near-miss measures")).toHaveText(
    "Near-miss measures (a surrogate, kept apart from harm): closest approach 0.09 m, a near miss; safety-layer interventions: 1.",
  );
});

test("a study plan runs in the browser and gives the same summary as in Node", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Simulator loaded.");
  await page.getByRole("combobox", { name: "Study plan" }).selectOption("ExampleStudy.grid");
  await page.getByRole("button", { name: "Run study plan" }).click();

  // The same plan run by `npm run sweep` (and tests/sweep.test.mjs).
  await expect(page.locator("p", { hasText: "66 runs." })).toContainText(
    "Avoided: 60 (91%). Mitigated: 6 (9%). Not mitigated: 0 (0%).",
  );
  await expect(page.getByText("Body-region ratings of the contacts")).toHaveText(
    "Body-region ratings of the contacts: Poor 6.",
  );
  await expect(page.getByText("Worst contact")).toHaveText("Worst contact: 1091 N at 0.83 m/s (Poor).");
  await expect(page.locator("p", { hasText: "near misses; safety-layer" })).toContainText(
    "18 near misses; safety-layer interventions: 36.",
  );
});

test("a study plan's results come with a credibility report", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Simulator loaded.");
  await page.getByRole("combobox", { name: "Study plan" }).selectOption("ExampleStudy.grid");
  await page.getByRole("button", { name: "Run study plan" }).click();

  // The same report as tests/credibility.test.mjs.
  await expect(page.locator("p", { hasText: "Context of use:" })).toContainText("criticality yellow");
  await expect(page.getByText("factors fall short of their thresholds")).toHaveText(
    "3 of 11 factors fall short of their thresholds.",
  );
  const capability = page.getByRole("table", { name: "Model capability (from the vendor's dossier)" });
  await expect(capability.getByRole("row", { name: /Data Pedigree/ })).toContainText("01gap");
  await expect(page.getByText("Placard:")).toBeVisible();
  await expect(page.getByText("rely on a model supplied by its vendor")).toBeVisible();
});

test("a single run says how far the robot model is credible, or that it has no dossier", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Simulate" }).click();
  await expect(page.getByText("Credibility:")).toContainText("this robot model has no dossier");

  await page.getByRole("combobox", { name: "Robot" }).selectOption("ExampleRobots.TwoLayerAMR");
  await page.getByRole("button", { name: "Simulate" }).click();
  await expect(page.getByText("Credibility:")).toContainText(
    "Data Pedigree 0, Verification 2, Validation 1, Development Technical Review 0, Development Process/Product Management 1",
  );
});
