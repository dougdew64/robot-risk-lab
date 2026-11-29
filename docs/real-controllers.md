# Real robot controllers

The example robots in this project are written entirely in Modelica, including their
decision-making. Real robots aren't like that. This document describes how the project will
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
  drive the plant. **This hasn't been tried yet.** It is the first thing to prototype.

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

## Next step

A small prototype would answer the main technical question. Rewrite the two-layer robot's
navigation logic in C, compile it to WebAssembly, and drive it against a stepped Rumoca plant from
JavaScript, in the browser and in Node. Then compare the results with today's all-Modelica version,
which has closed-form answers to check against.
