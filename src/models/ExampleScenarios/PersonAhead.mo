within ExampleScenarios;
// A person stands still in the robot's path. Does the robot stop in time?
partial model PersonAhead
  "Example: person standing ahead"
  replaceable model RobotModel = RiskLab.Interfaces.MobileRobot "The robot under test";
  parameter Real personDistance(unit = "m", min = 0) = 1.0
    "Distance from the robot to the person at the start";
  parameter Boolean endWhenRobotStops = true
    "End the run as soon as the robot has stopped (a co-simulation turns this off and ends the run itself)";
  RobotModel robot;
  Real gap(unit = "m") "Distance from the robot to the person";
  // The outcomes this scenario measures.
  discrete Real impactSpeed(unit = "m/s", start = 0, fixed = true)
    "Robot's speed on reaching the person (0 if it stops short)";
  discrete Real impactEnergy(unit = "J", start = 0, fixed = true)
    "Robot's kinetic energy on reaching the person (0 if it stops short)";
equation
  gap = personDistance - robot.x;
  robot.obstacleDistance = gap;
  when gap <= 0 then
    impactSpeed = robot.v;
    impactEnergy = 0.5 * robot.m * robot.v ^ 2;
  end when;
  // The test is over once the robot has stopped.
  when endWhenRobotStops and robot.v <= 0 then
    terminate("the robot has stopped");
  end when;
  annotation(__RiskLab(bodyRegion = "LowerLeg"));
end PersonAhead;
