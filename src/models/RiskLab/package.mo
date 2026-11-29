// The shared contract between robot models and scenario models.
//
// Robot vendors write robot models that extend an interface here. Insurers
// write scenario models that hold a robot through the same interface. Neither
// side needs to know the other's internals, so any robot can be placed in any
// scenario that uses its interface. See docs/design-questions.html for the open
// questions about what belongs in an interface.
package RiskLab "Shared definitions for robot risk studies"
  annotation(version = "0.2.0");
end RiskLab;
