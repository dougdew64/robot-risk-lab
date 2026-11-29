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
      "A mobile robot moving along a straight path. Version 0.1: motion along the path only."
      // From the scenario, to the robot: what the robot can sense.
      input Real obstacleDistance(unit = "m")
        "Distance along the path to the nearest obstacle ahead";
      // Set by the scenario: the robot's state when the scenario starts.
      parameter Real v0(unit = "m/s", min = 0) "Speed at the start of the scenario";
      // From the robot, to the scenario: what harm assessment needs.
      parameter Real m(unit = "kg", min = 0) "Robot plus payload mass";
      Real x(unit = "m", start = 0, fixed = true) "Distance travelled along the path";
      Real v(unit = "m/s", start = v0, fixed = true) "Speed along the path";
    end MobileRobot;
  end Interfaces;
  annotation(version = "0.1.0");
end RiskLab;
