// Example scenario models, standing in for the test suite an insurer would
// supply. Each scenario holds the robot under test in a replaceable slot named
// RobotModel; a study plugs a specific robot into that slot. Each scenario is
// partial: with the slot empty, it can't run on its own.
//
// Like a crash-test protocol, a scenario measures and doesn't rate. It records
// the robot's speed when it reaches the person (impactSpeed) and the distance
// to the person over time (gap). Which body region the robot would strike is
// part of the protocol, declared in each scenario's annotation
// __RiskLab(bodyRegion = ...). The assessment (src/assessment/) turns these
// measurements into contact forces and ratings.
package ExampleScenarios "Example scenario models"
  annotation(version = "0.1.0", uses(RiskLab(version = "0.2.0")));
end ExampleScenarios;
