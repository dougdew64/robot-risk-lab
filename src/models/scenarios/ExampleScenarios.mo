// Example scenario models, standing in for the test suite an insurer would
// supply. Each scenario holds the robot under test in a replaceable slot named
// RobotModel; a study plugs a specific robot into that slot.
//
// Like a crash-test protocol, a scenario measures and doesn't rate. It records
// the robot's speed when it reaches the person (impactSpeed) and the distance
// to the person over time (gap). Which body region the robot would strike is
// part of the protocol, declared with the scenario in CATALOG (src/study.js).
// The assessment (src/assessment/) turns these measurements into contact
// forces and ratings.
package ExampleScenarios "Example scenario models"
  model PersonAhead
    "A person stands still in the robot's path. Does the robot stop in time?"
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
  end PersonAhead;

  model PersonStepsOut
    "A person steps suddenly into the robot's path, from behind a shelf. Can the robot cope with the surprise?"
    // Like vehicle test protocols, the robot travels at a steady speed before
    // the event: nothing is in its path until the person steps out, so it
    // holds its speed limit until then.
    replaceable model RobotModel = RiskLab.Interfaces.MobileRobot "The robot under test";
    parameter Real stepOutTime(unit = "s", min = 0) = 1.0 "When the person steps out";
    parameter Real stepOutGap(unit = "m", min = 0) = 1.5
      "How far ahead of the robot the person steps out";
    parameter Boolean endWhenRobotStops = true
      "End the run as soon as the robot has stopped (a co-simulation turns this off and ends the run itself)";
    final parameter Real personAt(unit = "m") = robot.speedLimit * stepOutTime + stepOutGap
      "Where the person stands, along the robot's path";
    RobotModel robot;
    Real gap(unit = "m") "Distance from the robot to the person (1e6 before they step out)";
    discrete Real impactSpeed(unit = "m/s", start = 0, fixed = true)
      "Robot's speed on reaching the person (0 if it stops short)";
    discrete Real impactEnergy(unit = "J", start = 0, fixed = true)
      "Robot's kinetic energy on reaching the person (0 if it stops short)";
  equation
    gap = if time >= stepOutTime then personAt - robot.x else 1e6;
    robot.obstacleDistance = gap;
    when gap <= 0 then
      impactSpeed = robot.v;
      impactEnergy = 0.5 * robot.m * robot.v ^ 2;
    end when;
    when endWhenRobotStops and robot.v <= 0 then
      terminate("the robot has stopped");
    end when;
  end PersonStepsOut;
end ExampleScenarios;
