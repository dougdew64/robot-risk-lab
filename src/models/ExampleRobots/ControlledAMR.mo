within ExampleRobots;
// The body of a mobile robot (the plant), driven by a controller outside
// Modelica.
model ControlledAMR
  "Example: navigation plus safety layer, controller in C (WebAssembly)"
  // Only the physics is here. Its acceleration comes from a controller
  // written in C and compiled to WebAssembly (src/controllers/), coupled to
  // this model by a co-simulation (src/cosim.ts). See docs/real-controllers.html.
  extends RiskLab.Interfaces.MobileRobot(
    speedLimit = 1.5, m = 600, bumperStiffness = 50000, contactArea = 0.01);
  input Real a_cmd(unit = "m/s2") "Acceleration commanded by the controller";
equation
  der(x) = v;
  // The robot can brake to a stop, but braking never drives it backwards.
  der(v) = if v <= 0 and a_cmd <= 0 then 0 else a_cmd;
  annotation(__RiskLab(controller = "ExampleTwoLayer"));
end ControlledAMR;
