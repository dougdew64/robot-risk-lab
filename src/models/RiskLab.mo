// The shared contract between robot models and scenario models.
//
// Robot vendors write robot models that extend an interface here. Insurers
// write scenario models that hold a robot through the same interface. Neither
// side needs to know the other's internals, so any robot can be placed in any
// scenario that uses its interface. See docs/design-questions.md for the open
// questions about what belongs in an interface.
package RiskLab "Shared definitions for robot risk studies"
  package Interfaces "What robots and scenarios exchange"
    partial model MobileRobot
      "A mobile robot moving along a straight path. Version 0.2: motion along the path, configured speed, contact properties."
      // From the scenario, to the robot: what the robot can sense.
      input Real obstacleDistance(unit = "m")
        "Distance along the path to the nearest obstacle ahead";
      // Configured by the operator: the robot travels at its speed limit, and
      // every scenario starts it at that speed.
      parameter Real speedLimit(unit = "m/s", min = 0) "Speed limit, configured by the operator";
      // From the robot, to the scenario and the assessment: what harm assessment needs.
      parameter Real m(unit = "kg", min = 0) "Robot plus payload mass";
      parameter Real bumperStiffness(unit = "N/m", min = 1) "Stiffness of the robot's front contact surface";
      parameter Real contactArea(unit = "m2", min = 1e-6) "Area of the robot's front surface that would touch a person";
      Real x(unit = "m", start = 0, fixed = true) "Distance travelled along the path";
      Real v(unit = "m/s", start = speedLimit, fixed = true) "Speed along the path";
    end MobileRobot;
  end Interfaces;
  annotation(version = "0.2.0");
end RiskLab;
