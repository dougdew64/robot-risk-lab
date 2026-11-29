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
  await page.getByLabel("Person's distance at detection").fill("2");
  await page.getByRole("button", { name: "Simulate" }).click();

  await expect(page.getByText("Stops after")).toHaveText("Stops after 1.60 m in 1.30 s.");
  await expect(page.getByText("Stops before reaching the person.")).toBeVisible();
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

test("zero braking deceleration is refused with an explanation", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Braking deceleration").fill("0");
  await page.getByRole("button", { name: "Simulate" }).click();

  await expect(page.getByText("Braking deceleration must be greater than zero")).toBeVisible();
});
