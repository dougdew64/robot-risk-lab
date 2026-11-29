within ExampleRobots;
// A mobile robot that brakes at constant deceleration once an obstacle is
// within sensor range.
model SimpleAMR
  "Example: simple mobile robot"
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
