// A mobile robot detects a person ahead and brakes to a stop.
//
// Phase 1 (0 <= time < t_react): the robot has not yet reacted and keeps its speed.
// Phase 2: it brakes at constant deceleration a_brake until it stops.
//
// Closed form, used by tests/smoke.test.mjs as an independent check:
//   stopping distance = v0*t_react + v0^2/(2*a_brake)
//   stopping time     = t_react + v0/a_brake
model EmergencyStop "Mobile robot braking to a stop after a detection delay"
  parameter Real m = 1400 "Robot plus payload mass (kg)";
  parameter Real v0 = 2.0 "Speed when the person is detected (m/s)";
  parameter Real t_react = 0.3 "Delay from detection to full braking (s)";
  parameter Real a_brake = 2.0 "Braking deceleration (m/s2)";
  Real x(start = 0, fixed = true) "Distance travelled since detection (m)";
  Real v(start = v0, fixed = true) "Speed (m/s)";
  Real E "Kinetic energy (J)";
equation
  der(x) = v;
  der(v) = if time < t_react or v <= 0 then 0 else -a_brake;
  E = 0.5 * m * v ^ 2;
  annotation(experiment(StopTime = 3));
end EmergencyStop;
