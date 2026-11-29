// Example robot models, standing in for models a robot vendor would supply.
// A vendor's package would look like this, with its own name.
package ExampleRobots "Example robot models"
  model SimpleAMR
    "Mobile robot that brakes at constant deceleration once an obstacle is within sensor range"
    extends RiskLab.Interfaces.MobileRobot(
      speedLimit = 2.0, m = 1400, bumperStiffness = 50000, contactArea = 0.01);
    parameter Real sensorRange(unit = "m", min = 0) = 5 "Obstacle detection range";
    parameter Real t_react(unit = "s", min = 0) = 0.3 "Delay from detection to full braking";
    parameter Real a_brake(unit = "m/s2", min = 0.1) = 2.0 "Braking deceleration";
    discrete Real t_detect(unit = "s") "When the obstacle was first detected";
  initial equation
    // A `when` fires only when its condition becomes true, so an obstacle
    // already in range at the start is handled here.
    t_detect = if obstacleDistance <= sensorRange then 0 else 1e9;
  equation
    when obstacleDistance <= sensorRange then
      t_detect = time;
    end when;
    der(x) = v;
    der(v) = if time < t_detect + t_react or v <= 0 then 0 else -a_brake;
  end SimpleAMR;

  model TwoLayerAMR
    "Mobile robot with two layers: navigation that slows to stop short of obstacles, and a separate safety layer that forces a stop"
    // Autonomous mobile robots typically pair "smart" navigation software with
    // a simpler, safety-rated layer (for example, safety laser scanner fields)
    // that stops the robot whatever the navigation decides. See
    // docs/autonomy.md.
    extends RiskLab.Interfaces.MobileRobot(
      speedLimit = 1.5, m = 600, bumperStiffness = 50000, contactArea = 0.01);

    // Navigation layer: plans a comfortable stop short of any obstacle it sees.
    // Not safety-rated: its perception can fail.
    parameter Real navRange(unit = "m", min = 0) = 8 "Navigation: perception range";
    parameter Real standoff(unit = "m", min = 0) = 1.0
      "Navigation: distance at which it plans to stop short of an obstacle";
    parameter Real a_nav(unit = "m/s2", min = 0.1) = 0.5 "Navigation: planned deceleration";
    parameter Real a_navMax(unit = "m/s2", min = 0.1) = 1.0 "Navigation: maximum deceleration";
    parameter Boolean navFault = false
      "Navigation: inject a perception fault, so navigation never sees the obstacle";

    // Safety layer: any obstacle inside the protective field triggers a safety
    // stop at full braking, regardless of what navigation is doing.
    parameter Real protectiveField(unit = "m", min = 0) = 0.8 "Safety: protective field length";
    parameter Real t_react(unit = "s", min = 0) = 0.1 "Safety: time from field violation to full braking";
    parameter Real a_brake(unit = "m/s2", min = 0.1) = 2.0 "Safety: stopping deceleration";

    Real a_req(unit = "m/s2") "Deceleration needed to stop exactly at the standoff distance";
    discrete Real t_navBrake(unit = "s") "When navigation began braking (1e9 if never)";
    discrete Real t_safetyTrip(unit = "s") "When the protective field was violated (1e9 if never)";
  initial equation
    // A `when` fires only when its condition becomes true, so conditions
    // already true at the start are handled here.
    t_navBrake = if not navFault and obstacleDistance <= navRange and a_req >= a_nav then 0 else 1e9;
    t_safetyTrip = if obstacleDistance <= protectiveField then 0 else 1e9;
  equation
    a_req = v ^ 2 / (2 * max(obstacleDistance - standoff, 0.001));
    // Navigation starts braking once a comfortable stop needs a_nav.
    when not navFault and obstacleDistance <= navRange and a_req >= a_nav then
      t_navBrake = time;
    end when;
    when obstacleDistance <= protectiveField then
      t_safetyTrip = time;
    end when;
    der(x) = v;
    der(v) = if v <= 0 then 0
             // The safety layer overrides navigation once its response time has passed.
             elseif time >= t_safetyTrip + t_react then -a_brake
             // Navigation brakes at what is needed, at least a_nav and at most a_navMax.
             elseif time >= t_navBrake then -min(max(a_req, a_nav), a_navMax)
             else 0;
  end TwoLayerAMR;

  model ControlledAMR
    "The body of a mobile robot (the plant), driven by a controller outside Modelica"
    // Only the physics is here. Its acceleration comes from a controller
    // written in C and compiled to WebAssembly (src/controllers/), coupled to
    // this model by a co-simulation (src/cosim.js). See docs/real-controllers.md.
    extends RiskLab.Interfaces.MobileRobot(
      speedLimit = 1.5, m = 600, bumperStiffness = 50000, contactArea = 0.01);
    input Real a_cmd(unit = "m/s2") "Acceleration commanded by the controller";
  equation
    der(x) = v;
    // The robot can brake to a stop, but braking never drives it backwards.
    der(v) = if v <= 0 and a_cmd <= 0 then 0 else a_cmd;
  end ControlledAMR;
end ExampleRobots;
