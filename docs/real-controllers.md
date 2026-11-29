# Real robot controllers

An autonomous robot's decisions are made by its controller software, so analyzing its risk means
analyzing that software's behaviour ([`autonomy.md`](autonomy.md)). The example robots in this
project are written entirely in Modelica, including their decision-making. Real robots aren't like
that. This document describes how the project will
simulate robots running their **real controller software**, what has been decided, and what is still
to be tried.

## The architecture: software-in-the-loop

Real robot controllers are written in C or C++, often generated automatically from Simulink models.
The established way to test such a controller in simulation is **software-in-the-loop (SIL)**: a
model of the robot's physical body (the *plant*: mass, motors, brakes, sensors) is coupled to the
real controller code. At each step, the controller reads the plant's sensor signals and writes
actuator commands back. The car industry does this routinely.

In this project:

- **The plant is a Modelica model, run by Rumoca.**
- **The controller is the vendor's real C/C++, compiled to WebAssembly.**
- **JavaScript coordinates the two** (the *co-simulation master*): step the plant, read its sensor
  outputs, call the controller, apply its commands, repeat.

Running real controllers **in the browser is a goal**, so anyone can explore a robot's real
behaviour on a web page. Large safety studies, such as sweeps of thousands of runs, may run outside
the browser instead. The same WebAssembly runs there too, under Node.js. This project already works
that way: its Node tests run the very same Rumoca WebAssembly module that the browser page uses.

### Precedents

- **FMI (Functional Mock-up Interface)** is the standard for exchanging simulation components
  between tools and organizations. A component is packaged as an *FMU*. Simulink can export
  controllers as FMUs, and hand-written C/C++ can be wrapped in the FMI interface. FMI's
  *co-simulation* mode is exactly the stepping arrangement described above.
- **SSP (System Structure and Parameterization)**, a companion standard from the Modelica
  Association, describes how several FMUs are wired together and parameterized. That's close to
  what this project calls a *study*: a robot, a scenario, and how they're connected and configured.
- **ASAM OSI (Open Simulation Interface)**, from automated driving, defines the data passed between
  scenario simulators, sensor models and driving functions: "ground truth" descriptions of the world,
  and the sensor data a sensor would produce from them. Its companion convention, **OSMP**, packages
  OSI components as FMUs. It's the closest precedent for this project's world interface, described
  below.

## What Rumoca can do today

Checked against Rumoca 0.10.4, the version this project uses:

- **It can't load an FMU.** Its code-generation targets include C, Rust, CUDA, JAX and an export to
  **eFMI**, an FMI variant for embedded control code. Nothing in the package imports an FMU, so
  Rumoca can't itself be the co-simulation master.
- **It can be stepped from outside.** The package's `WasmSimulationSession` class offers
  `step(dt)`, `set_input(name, value)` and `get(name)`, which is what a JavaScript master needs to
  drive the plant. The prototype below uses it.

## The browser and FMUs

An FMU normally contains **native binaries**, such as a Linux `.so` or a Windows `.dll`. A browser
can't load native binaries. Compiling the controller to WebAssembly avoids the problem:

- Portable C, which Simulink's generated code usually is, compiles to WebAssembly with standard
  tools (for example Clang or Emscripten).
- FMI allows *source-code FMUs*, but supplying source code exposes the vendor's work. A vendor can
  instead compile to WebAssembly themselves and supply only the binary. That hides more, though not
  everything, because WebAssembly can be decompiled. See design question 5.

## Timing is part of the physics

A real controller runs in discrete steps, for example every 10 ms, and takes time to compute each
one. The plant is continuous. How the two are coupled, including the controller's sample rate, its
computation delay and when its commands take effect, directly affects the robot's reaction time,
which is safety-critical. The coupling must model that timing faithfully.

## The interface, in two levels

Today's interface hands the robot `obstacleDistance`, a *perception result* that has already been
worked out. That suits simplified behavioural models, but a real controller expects what its real
sensors would produce: laser scan ranges, wheel encoder counts, inertial measurements. So the
interface splits into two levels:

1. **Inside the robot: defined by each vendor.** The controller, the plant and the sensor models are
   wired through the robot's real input and output signals. Each vendor defines this for its own
   robot. Scenarios never see it.
2. **Between robot and world: standardized by this project.** What the scenario presents to the
   robot's sensors, and what the robot's body does in the world. To support real sensor models, this
   must be a **description of the world**: where objects and people are, their shapes, and how
   they're moving. The robot's own sensor models then work out what it would actually sense. ASAM
   OSI is the model to study.

The current `obstacleDistance` interface stays as a deliberately **low-fidelity level**, useful for
quick behavioural models and screening sweeps. The world-description level is added alongside it
for robots with real controllers.

```
            ┌────────────────────────── robot (vendor) ──────────────────────────┐
 scenario   │                                                                    │
 (insurer)  │  sensor models ──signals──▶ controller (C/C++ → WebAssembly)       │
   world ──▶│      ▲                                 │ commands                  │
description │      │                                 ▼                           │
            │      └───────────────── plant (Modelica, run by Rumoca)            │
   ◀── body │                                                                    │
     motion └────────────────────────────────────────────────────────────────────┘
```

## The prototype

The prototype runs the two-layer robot (navigation plus a safety layer, see
[`autonomy.md`](autonomy.md)) with its decision-making written in C, in the browser and in Node.

| Piece | File |
|---|---|
| The robot's body, the plant, in Modelica. Its acceleration is an `input`. | `ExampleRobots.ControlledAMR` in [`src/models/ExampleRobots/ControlledAMR.mo`](../src/models/ExampleRobots/ControlledAMR.mo) |
| The controller in C: the same two layers as `ExampleRobots.TwoLayerAMR`, as discrete-time code, exporting FMI 3.0's co-simulation functions | [`src/controllers/ExampleTwoLayer/controller.c`](../src/controllers/ExampleTwoLayer/controller.c) |
| The compiled controller, about 3 KB of WebAssembly, committed as a vendor would deliver it | `src/controllers/ExampleTwoLayer/controller.wasm` (rebuild with `npm run build:controllers`) |
| The controller's model description: its variables (parameters, inputs, output, recorded events) by value reference, and its sample period, in the structure of FMI 3.0's `modelDescription.xml`, plus how it connects to a robot body | [`src/controllers/ExampleTwoLayer/modelDescription.json`](../src/controllers/ExampleTwoLayer/modelDescription.json) |
| The co-simulation master, shared by the browser worker and Node | [`src/cosim.js`](../src/cosim.js) |
| Tests | [`tests/cosim.test.mjs`](../tests/cosim.test.mjs), and the browser tests |

The master follows FMI 3.0's calling sequence for a co-simulation FMU. It instantiates the
controller and sets its parameters during initialization. Then, every 10 ms, it reads the distance to
the obstacle and the robot's speed from the plant, sets them as the controller's inputs
(`fmi3SetFloat64`), reads the commanded acceleration (`fmi3GetFloat64`), applies it to the plant as an
input, advances the plant 10 ms, and advances the controller (`fmi3DoStep`). On the demo page, choose the robot "navigation plus safety layer,
controller in C (WebAssembly)".

### Results

The C controller is compared with the same logic written in Modelica, which has closed-form
answers:

| Case | All-Modelica (continuous) | C controller, every 10 ms |
|---|---|---|
| Person standing 6 m ahead, navigation working | stops 1.000 m short | stops 1.000 m short |
| … with a navigation fault | 0.088 m short | 0.083 m short |
| Person steps out 1.5 m ahead | 0.544 m short | 0.532 m short |
| … with a navigation fault | 0.088 m short | 0.083 m short |
| Person standing 6.005 m ahead, 2 m/s, navigation fault | reaches the person at 1.265 m/s | reaches the person at **1.288 m/s** |

The tests check that the two agree to within what 10 ms sampling explains, and check sampled
results exactly against hand calculations. Each co-simulated run takes about 30–90 ms in Node.

**Timing is part of the physics.** A controller that acts every 10 ms notices a field violation up
to one period late, and starts braking up to one period late. In the last row that adds about 2% to
the impact speed. A real robot's controller period and computation delay belong in its model.

### FMI 3.0's interface

The controller exports FMI 3.0's co-simulation functions (`fmi3InstantiateCoSimulation`,
`fmi3EnterInitializationMode`, `fmi3SetFloat64`, `fmi3GetFloat64`, `fmi3DoStep`, `fmi3Terminate` and
the rest), with FMI's signatures, and addresses its variables by *value reference*, as listed in its
model description. A vendor who can export an FMU as C source should need little glue to deliver the
same thing. The first version of the prototype used a small interface of the project's own; moving to
FMI's changed none of the results.

The controller's output depends directly on its inputs at the same instant, as a sampled controller's
command does. So the master sets the inputs and then reads the output at the same communication
point, before stepping. Commands still take effect with no computation delay, exactly as before.

### What the prototype taught us

- **Rumoca's session follows FMI's rules.** Once a model calls `terminate()`, the session moves to
  FMI's "Terminated" state and refuses every further read, so the final state can't be read. The
  scenarios therefore have a parameter, `endWhenRobotStops`, that the master turns off; the master
  ends the run itself after reading the final state. FMI itself appears to allow reading values
  after termination, so Rumoca may be stricter than the standard here. That is worth confirming
  and raising with Rumoca's developers.
- **Only top-level inputs can be supplied from outside.** In Modelica, an `input` inside a component
  (such as the robot's `a_cmd`) is just an unconnected variable. The generated study therefore
  declares a top-level input for each controller command and connects it to the robot
  (`composeStudy`'s `inputs` option).
- **Rumoca won't list a model's parameters while an input has no value.** For listing, the study
  ties the command to zero instead (`holdInputsAtZero`). The list doesn't depend on it.
- **Floating-point time needs care.** Sample times are sums of 0.01, so 3.57 can arrive as
  3.5699999…, delaying an action by a whole period. The controller compares times with a small
  tolerance. Real controllers often count ticks instead.
- **Tiny controllers are inlined.** Vite embeds a WebAssembly file under 4 KB in the JavaScript as
  a data URL; a real controller would be served as its own file. The code is the same either way.

### Limitations, and next steps

- The controller has one output, and the master supports only that. Real controllers have many.
- Commands take effect at the instant they're computed. Computation delay isn't modelled yet.
- The controller is still fed `obstacleDistance`, the low-fidelity perception result. Real
  controllers need simulated sensor data, which depends on the world-description interface.
- The controller follows FMI 3.0's function names, signatures and calling sequence, but it is not a
  complete FMU: it is a bare WebAssembly module rather than a zipped FMU archive, its model
  description is JSON rather than XML, it allows only one instance, it ignores logging callbacks, and
  it exports one function FMI doesn't define (`rrl_buffer`, a scratch area for the arrays FMI passes
  by pointer, because a freestanding C module has no memory allocator).
