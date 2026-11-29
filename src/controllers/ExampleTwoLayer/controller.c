// An example robot controller in C: the same two layers as the Modelica model
// ExampleRobots.TwoLayerAMR, but as discrete-time code of the kind a real
// robot runs, compiled to WebAssembly (see build.sh). It stands in for a robot
// vendor's real controller, which might be C generated from Simulink.
//
// The co-simulation master (src/cosim.js) calls `step` once per sample period
// with the robot's sensor readings, and applies the returned acceleration
// command to the robot's body (the Modelica model ExampleRobots.ControlledAMR)
// until the next call. controller.json describes these functions, the
// parameters and the sample period, in the way FMI's modelDescription.xml
// describes an FMU.
//
// Freestanding C: no standard library, so it compiles to a tiny WebAssembly
// module with no imports.

#define EXPORT(name) __attribute__((export_name(name)))
#define NEVER 1e9
// Sample times are sums of floating-point periods (3.57 can arrive as
// 3.5699999...), so time comparisons allow this much rounding.
#define TIME_TOLERANCE 1e-6

// Parameters, set by id through set_parameter (ids are listed in controller.json).
// Navigation layer: plans a gentle stop short of any obstacle it sees.
static double navRange = 8;     // 0: perception range (m)
static double standoff = 1;     // 1: distance at which it plans to stop short (m)
static double a_nav = 0.5;      // 2: planned deceleration (m/s2)
static double a_navMax = 1;     // 3: maximum deceleration (m/s2)
static double navFault = 0;     // 4: 1 injects a perception fault: navigation never sees the obstacle
// Safety layer: forces a stop when an obstacle enters the protective field.
static double protectiveField = 0.8;  // 5: protective field length (m)
static double t_react = 0.1;          // 6: time from field violation to full braking (s)
static double a_brake = 2;            // 7: stopping deceleration (m/s2)

// State, kept between steps.
static double t_navBrake = NEVER;    // when navigation began braking
static double t_safetyTrip = NEVER;  // when the protective field was violated

EXPORT("reset") void reset(void) {
  t_navBrake = NEVER;
  t_safetyTrip = NEVER;
}

EXPORT("set_parameter") int set_parameter(int id, double value) {
  switch (id) {
    case 0: navRange = value; return 0;
    case 1: standoff = value; return 0;
    case 2: a_nav = value; return 0;
    case 3: a_navMax = value; return 0;
    case 4: navFault = value; return 0;
    case 5: protectiveField = value; return 0;
    case 6: t_react = value; return 0;
    case 7: a_brake = value; return 0;
  }
  return -1;  // unknown parameter
}

// One controller step at time t (s), given the distance to the nearest
// obstacle ahead (m) and the robot's speed (m/s). Returns the commanded
// acceleration (m/s2): negative to brake, 0 to hold speed.
EXPORT("step") double step(double t, double distance, double speed) {
  // Safety layer: latch the moment the protective field is violated.
  if (t_safetyTrip == NEVER && distance <= protectiveField) t_safetyTrip = t;

  // Navigation layer: the deceleration needed to stop exactly at the standoff.
  double room = distance - standoff;
  if (room < 0.001) room = 0.001;
  double a_req = speed * speed / (2 * room);
  if (t_navBrake == NEVER && navFault < 0.5 && distance <= navRange && a_req >= a_nav) t_navBrake = t;

  if (speed <= 0) return 0;
  // The safety layer overrides navigation once its response time has passed.
  if (t >= t_safetyTrip + t_react - TIME_TOLERANCE) return -a_brake;
  if (t >= t_navBrake - TIME_TOLERANCE) {
    // At least a_nav, so it always finishes stopping; at most a_navMax.
    double a = a_req < a_nav ? a_nav : a_req;
    if (a > a_navMax) a = a_navMax;
    return -a;
  }
  return 0;
}

// Events the controller recorded, for reporting (NEVER = 1e9 if they didn't happen).
EXPORT("t_navBrake") double get_t_navBrake(void) { return t_navBrake; }
EXPORT("t_safetyTrip") double get_t_safetyTrip(void) { return t_safetyTrip; }
