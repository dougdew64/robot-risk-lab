# Autonomy: a new dimension of risk

This project's focus is the risk of **autonomous** robots. Autonomy is what makes robot risk
analysis different from the risk analysis of conventional machinery, and it shapes how the project
is designed. This document explains why, which precedents the project learns from, and what the
first autonomy example in the project shows.

## What changes when a machine makes its own decisions

**1. How bad an accident is stays mostly physics. How often accidents happen becomes mostly
decisions.** A conventional machine has fixed behaviour: a press closes the same way every time,
so its hazards can be analyzed once. An autonomous robot *chooses* its actions: its speed, its path,
whether to wait, steer around or stop. How hard it hits is still mass, speed and contact physics.
But whether it gets into that situation at all depends on its decisions. A risk analysis of an
autonomous robot assesses a decision-maker, not just a mechanism.

**2. Behaviour is software, and software changes.** A robot's risk can change overnight with a
software update, with no physical change at all. An assessment of version 1.3 may not hold for
version 1.4. The software version has to be treated as part of what is being insured, much as a
car's model year is.

**3. Shared software means losses can arrive all at once.** Human errors are mostly independent:
one tired driver doesn't make another one tired. A flaw in a robot's software is present in every
robot running that version, so one flaw could cause many losses at the same time across a whole
fleet. Insurers call this accumulation risk. It's the same concern that shapes cyber insurance, and
robots without autonomy don't have it in the same way.

**4. The dangerous cases are the rare ones nobody anticipated.** Autonomy tends to fail in unusual
situations: an unexpected obstacle, a confusing reflection, a person behaving unpredictably. Testing
an autonomous robot is therefore less about sampling typical situations and more about *searching*
for the situations where it fails. Sweeps in this project should not only map typical outcomes, but
also hunt for the worst ones and estimate how rare they are.

**5. Perception is uncertain.** Autonomy acts on what the robot *believes* about the world, and
sensors can miss, misclassify or detect late. Realistic robot models need to model perception
errors, not just a sensor's range.

**6. People react to robots, and robots react to people.** A scenario involving an autonomous robot
isn't a fixed sequence of events: a person may hesitate, the robot may yield, the person may then
step forward. Scenario models will need people and other agents that respond, not just obstacles at
fixed positions.

**7. Responsibility shifts.** When the robot makes the decision, liability moves from the operator
toward the manufacturer and its software. That changes who buys insurance, and against what.

## Precedents

Automated driving has worked on these problems for about fifteen years, and mobile robotics has
its own established practice.

- **The operational design domain (ODD).** A term from automated driving (SAE J3016): the
  conditions under which an automated system is designed to work. Coverage, testing and claims can
  be judged against that declared domain. It maps directly onto insurance: a policy could cover a
  robot only within its declared domain.
- **ISO 21448, "safety of the intended functionality" (SOTIF).** Addresses hazards that come not
  from component failures but from the limits of the intended function itself, such as perception
  that works as designed yet misjudges a situation. It is organized around reducing the space of
  unknown unsafe scenarios.
- **Scenario-based testing**, including **ASAM OpenSCENARIO**, which describes test scenarios
  separately from the vehicles tested in them. This project's split between robot models and
  scenario models follows the same idea.
- **UL 4600**, the standard for evaluating autonomous products. It is built around a *safety case*:
  a structured argument, backed by evidence, that the product is acceptably safe.
- **ISO 26262** and functional-safety practice more generally, including deliberately injecting
  faults to check that a system's safety mechanisms respond correctly.
- **Insurers analyzing autonomy directly.** Swiss Re has published a study, with Waymo, comparing
  liability claims involving Waymo's driverless vehicles with those of human drivers. It is close to
  what this project wants to make possible: evidence about autonomy's effect on losses.
- **A separate safety layer.** Industrial mobile robots typically run their navigation software
  alongside a simpler, safety-rated layer, such as safety laser scanner fields that slow or stop the
  robot whatever the navigation wants. **ISO 3691-4** (driverless industrial trucks) and the
  **ANSI/A3 R15.08** series (industrial mobile robots) are written around this arrangement.

The last of these is especially important for risk analysis. If the safety layer is trustworthy, it
**limits how bad things can get, whatever the autonomy decides**. The autonomy then mainly affects
how often the robot gets close to trouble, and how productive it is.

## What it means for this project's design

- **A robot model has two parts: its body and its decision-making.** The body is physics (mass,
  motors, brakes), which Modelica handles well. Decision-making may be rules, a planner, or a learned
  neural network that can't be written as equations at all, and it may be the part vendors most want
  to keep private. It could be represented as a simplified behavioural model in Modelica, as a
  compiled black-box model exchanged through FMI, or by running the robot's real controller software
  in the loop. The project has chosen the last for real robots: controllers compiled to WebAssembly,
  coupled to a Modelica plant. See [`real-controllers.md`](real-controllers.md).
- **The interface between robot and scenario will grow**, with richer perception inputs and
  scenarios containing agents that respond.
- **Results must record the software version** of the autonomy they describe.
- **Sweeps will grow into a search for failures**, with estimates of how rare those failures are.

Each of these feeds into one of the open [design questions](design-questions.md).

## The first example: a robot with a separate safety layer

[`ExampleRobots.TwoLayerAMR`](../src/models/ExampleRobots/TwoLayerAMR.mo) models the two-layer
arrangement in its simplest form:

- **Navigation** (not safety-rated) sees obstacles up to 8 m ahead and plans to stop 1 m short of
  them, braking gently at 0.5 m/s². If an obstacle is too close for that, it brakes harder, up to
  1 m/s². Its perception can fail: the `navFault` parameter injects a fault, so navigation never sees
  the obstacle. This is the fault-injection practice of functional safety, applied to autonomy.
- **The safety layer** (safety-rated) has a 0.8 m protective field. Any obstacle inside it triggers
  a safety stop: after 0.1 s, the robot brakes at 2 m/s², whatever navigation is doing.

There are two scenarios. In
[`ExampleScenarios.PersonAhead`](../src/models/ExampleScenarios/PersonAhead.mo), a person stands in
the robot's path. In `ExampleScenarios.PersonStepsOut`, a person steps suddenly into the path, for
example from behind a shelf, closer than navigation can comfortably handle.

Results with the 600 kg robot. Every row is checked against a hand calculation in
[`tests/study.test.mjs`](../tests/study.test.mjs).

| Scenario | Robot speed | Navigation | What happens |
|---|---|---|---|
| Person standing 6 m ahead | 1.5 m/s | working | Navigation stops the robot 1.00 m short. The safety layer never acts. |
| Person standing 6 m ahead | 1.5 m/s | **fault** | The safety layer trips at 3.47 s and stops the robot 0.09 m short. |
| Person standing 6 m ahead | 2.0 m/s | **fault** | The safety layer trips, but the robot reaches the person at 1.26 m/s, carrying 480 J. |
| Person steps out 1.5 m ahead | 1.5 m/s | working | Navigation brakes at once but can't stop in time. The safety layer trips at 1.58 s and stops the robot 0.54 m short. |
| Person steps out 1.5 m ahead | 1.5 m/s | **fault** | Only the safety layer acts, tripping at 1.47 s. It stops the robot 0.09 m short. |

What this shows:

1. **The safety layer limits harm whatever navigation does.** With navigation failing completely,
   the robot still stops short of the person at 1.5 m/s.
2. **That guarantee holds only if the safety layer is configured for the speed.** At 2 m/s the same
   0.8 m protective field is too short, and the robot reaches the person. That's why real safety
   scanners switch between field sets as the robot's speed changes, and why operator settings such as
   speed limits belong in a risk analysis.
3. **Navigation mostly changes how often the safety layer has to act, not how bad the outcome is.**
   With navigation working, the person standing ahead never comes near the protective field. Each
   safety stop is a near miss that navigation didn't prevent. A risk analysis of autonomy is largely
   about how often those happen.

### Limitations of the example

It is deliberately simple:

- Motion is along a straight line.
- The safety layer's sensing is perfect inside its field.
- Navigation reacts instantly, and its fault is all-or-nothing.
- The person stands still once they appear.

Each of these is a direction for the models to grow in.
