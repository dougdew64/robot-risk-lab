// An example robot controller in C, with FMI 3.0's co-simulation interface,
// compiled to WebAssembly (see build.sh). It stands in for a robot vendor's
// real controller, which might be C generated from Simulink.
//
// The logic is the same two layers as the Modelica model
// ExampleRobots.TwoLayerAMR: navigation that plans a gentle stop short of
// obstacles, and a safety layer whose protective field forces a stop. It runs
// as discrete-time code, as a real robot's controller does.
//
// The functions follow FMI 3.0 (the Functional Mock-up Interface): the same
// names, arguments and calling sequence a co-simulation FMU exports, so code
// that drives FMUs can drive this, and a vendor who can export an FMU as C
// source needs little glue. Variables are addressed by value reference, as
// listed in modelDescription.json, which follows the structure of FMI's
// modelDescription.xml. The co-simulation master is src/cosim.ts.
//
// Freestanding C: no standard library, so it compiles to a tiny WebAssembly
// module with no imports. Two simplifications follow from that: there is one
// instance (static storage, no memory allocator), and logging callbacks are
// ignored. One export is not part of FMI: rrl_buffer, a scratch area where
// JavaScript writes the arrays FMI passes by pointer.

#define EXPORT(name) __attribute__((export_name(name)))
#define NEVER 1e9
// Sample times are sums of floating-point periods (3.57 can arrive as
// 3.5699999...), so time comparisons allow this much rounding.
#define TIME_TOLERANCE 1e-6

// FMI 3.0's basic types, as its headers (fmi3PlatformTypes.h) define them.
typedef void *fmi3Instance;
typedef void *fmi3InstanceEnvironment;
typedef const char *fmi3String;
typedef _Bool fmi3Boolean;
typedef double fmi3Float64;
typedef unsigned int fmi3ValueReference;
typedef unsigned long size_t;
typedef void (*fmi3LogMessageCallback)(fmi3InstanceEnvironment, int, fmi3String, fmi3String);
typedef void (*fmi3IntermediateUpdateCallback)(fmi3InstanceEnvironment, fmi3Float64, fmi3Boolean,
                                               fmi3Boolean, fmi3Boolean, fmi3Boolean, fmi3Boolean *,
                                               fmi3Float64 *);
typedef enum { fmi3OK, fmi3Warning, fmi3Discard, fmi3Error, fmi3Fatal } fmi3Status;

// Value references, as listed in modelDescription.json.
enum {
  // Parameters. Navigation layer:
  VR_NAV_RANGE = 0,   // perception range (m)
  VR_STANDOFF = 1,    // distance at which it plans to stop short (m)
  VR_A_NAV = 2,       // planned deceleration (m/s2)
  VR_A_NAV_MAX = 3,   // maximum deceleration (m/s2)
  VR_NAV_FAULT = 4,   // Boolean: inject a perception fault
  // Safety layer:
  VR_PROTECTIVE_FIELD = 5,  // protective field length (m)
  VR_T_REACT = 6,           // time from field violation to full braking (s)
  VR_A_BRAKE = 7,           // stopping deceleration (m/s2)
  // Inputs.
  VR_DISTANCE = 10,  // distance to the nearest obstacle ahead (m)
  VR_SPEED = 11,     // robot's speed (m/s)
  // Output.
  VR_A_CMD = 20,  // commanded acceleration (m/s2)
  // Local variables: events the controller recorded (NEVER if they didn't happen).
  VR_T_NAV_BRAKE = 30,
  VR_T_SAFETY_TRIP = 31,
};

static struct {
  // Parameters, with their start values.
  double navRange, standoff, a_nav, a_navMax, protectiveField, t_react, a_brake;
  fmi3Boolean navFault;
  // Inputs, output and state.
  double distance, speed, a_cmd;
  double t_navBrake, t_safetyTrip;
  double time;
  int outputCurrent;  // a_cmd has been computed for the current time and inputs
} c;

static void start_values(void) {
  c.navRange = 8; c.standoff = 1; c.a_nav = 0.5; c.a_navMax = 1; c.navFault = 0;
  c.protectiveField = 0.8; c.t_react = 0.1; c.a_brake = 2;
  c.distance = NEVER; c.speed = 0; c.a_cmd = 0;
  c.t_navBrake = NEVER; c.t_safetyTrip = NEVER;
  c.time = 0; c.outputCurrent = 0;
}

// The control law: one evaluation at the current time, from the current inputs.
static void compute(void) {
  double t = c.time;
  // Safety layer: latch the moment the protective field is violated.
  if (c.t_safetyTrip == NEVER && c.distance <= c.protectiveField) c.t_safetyTrip = t;
  // Navigation layer: the deceleration needed to stop exactly at the standoff.
  double room = c.distance - c.standoff;
  if (room < 0.001) room = 0.001;
  double a_req = c.speed * c.speed / (2 * room);
  if (c.t_navBrake == NEVER && !c.navFault && c.distance <= c.navRange && a_req >= c.a_nav) c.t_navBrake = t;

  if (c.speed <= 0) c.a_cmd = 0;
  // The safety layer overrides navigation once its response time has passed.
  else if (t >= c.t_safetyTrip + c.t_react - TIME_TOLERANCE) c.a_cmd = -c.a_brake;
  else if (t >= c.t_navBrake - TIME_TOLERANCE) {
    // At least a_nav, so it always finishes stopping; at most a_navMax.
    double a = a_req < c.a_nav ? c.a_nav : a_req;
    c.a_cmd = -(a > c.a_navMax ? c.a_navMax : a);
  } else c.a_cmd = 0;
  c.outputCurrent = 1;
}

// ---- FMI 3.0 functions ----

EXPORT("fmi3GetVersion") fmi3String fmi3GetVersion(void) { return "3.0"; }

EXPORT("fmi3InstantiateCoSimulation")
fmi3Instance fmi3InstantiateCoSimulation(fmi3String instanceName, fmi3String instantiationToken,
                                         fmi3String resourcePath, fmi3Boolean visible, fmi3Boolean loggingOn,
                                         fmi3Boolean eventModeUsed, fmi3Boolean earlyReturnAllowed,
                                         const fmi3ValueReference requiredIntermediateVariables[],
                                         size_t nRequiredIntermediateVariables,
                                         fmi3InstanceEnvironment instanceEnvironment,
                                         fmi3LogMessageCallback logMessage,
                                         fmi3IntermediateUpdateCallback intermediateUpdate) {
  start_values();
  return &c;
}

EXPORT("fmi3FreeInstance") void fmi3FreeInstance(fmi3Instance instance) {}

EXPORT("fmi3EnterInitializationMode")
fmi3Status fmi3EnterInitializationMode(fmi3Instance instance, fmi3Boolean toleranceDefined, fmi3Float64 tolerance,
                                       fmi3Float64 startTime, fmi3Boolean stopTimeDefined, fmi3Float64 stopTime) {
  c.time = startTime;
  return fmi3OK;
}

EXPORT("fmi3ExitInitializationMode") fmi3Status fmi3ExitInitializationMode(fmi3Instance instance) {
  c.outputCurrent = 0;
  return fmi3OK;
}

EXPORT("fmi3Reset") fmi3Status fmi3Reset(fmi3Instance instance) {
  start_values();
  return fmi3OK;
}

EXPORT("fmi3Terminate") fmi3Status fmi3Terminate(fmi3Instance instance) { return fmi3OK; }

static double *float64(fmi3ValueReference vr) {
  switch (vr) {
    case VR_NAV_RANGE: return &c.navRange;
    case VR_STANDOFF: return &c.standoff;
    case VR_A_NAV: return &c.a_nav;
    case VR_A_NAV_MAX: return &c.a_navMax;
    case VR_PROTECTIVE_FIELD: return &c.protectiveField;
    case VR_T_REACT: return &c.t_react;
    case VR_A_BRAKE: return &c.a_brake;
    case VR_DISTANCE: return &c.distance;
    case VR_SPEED: return &c.speed;
    case VR_A_CMD: return &c.a_cmd;
    case VR_T_NAV_BRAKE: return &c.t_navBrake;
    case VR_T_SAFETY_TRIP: return &c.t_safetyTrip;
  }
  return 0;
}

EXPORT("fmi3SetFloat64")
fmi3Status fmi3SetFloat64(fmi3Instance instance, const fmi3ValueReference vr[], size_t nvr,
                          const fmi3Float64 values[], size_t nValues) {
  if (nvr != nValues) return fmi3Error;
  for (size_t i = 0; i < nvr; i++) {
    // Only parameters and inputs can be set.
    if (vr[i] == VR_A_CMD || vr[i] == VR_T_NAV_BRAKE || vr[i] == VR_T_SAFETY_TRIP) return fmi3Error;
    double *p = float64(vr[i]);
    if (!p) return fmi3Error;
    *p = values[i];
  }
  c.outputCurrent = 0;
  return fmi3OK;
}

EXPORT("fmi3GetFloat64")
fmi3Status fmi3GetFloat64(fmi3Instance instance, const fmi3ValueReference vr[], size_t nvr,
                          fmi3Float64 values[], size_t nValues) {
  if (nvr != nValues) return fmi3Error;
  for (size_t i = 0; i < nvr; i++) {
    // The output depends directly on the inputs at the current time, so it
    // is computed when asked for after they change.
    if (vr[i] == VR_A_CMD && !c.outputCurrent) compute();
    double *p = float64(vr[i]);
    if (!p) return fmi3Error;
    values[i] = *p;
  }
  return fmi3OK;
}

EXPORT("fmi3SetBoolean")
fmi3Status fmi3SetBoolean(fmi3Instance instance, const fmi3ValueReference vr[], size_t nvr,
                          const fmi3Boolean values[], size_t nValues) {
  if (nvr != nValues) return fmi3Error;
  for (size_t i = 0; i < nvr; i++) {
    if (vr[i] != VR_NAV_FAULT) return fmi3Error;
    c.navFault = values[i];
  }
  c.outputCurrent = 0;
  return fmi3OK;
}

EXPORT("fmi3GetBoolean")
fmi3Status fmi3GetBoolean(fmi3Instance instance, const fmi3ValueReference vr[], size_t nvr,
                          fmi3Boolean values[], size_t nValues) {
  if (nvr != nValues) return fmi3Error;
  for (size_t i = 0; i < nvr; i++) {
    if (vr[i] != VR_NAV_FAULT) return fmi3Error;
    values[i] = c.navFault;
  }
  return fmi3OK;
}

EXPORT("fmi3DoStep")
fmi3Status fmi3DoStep(fmi3Instance instance, fmi3Float64 currentCommunicationPoint,
                      fmi3Float64 communicationStepSize, fmi3Boolean noSetFMUStatePriorToCurrentPoint,
                      fmi3Boolean *eventHandlingNeeded, fmi3Boolean *terminateSimulation,
                      fmi3Boolean *earlyReturn, fmi3Float64 *lastSuccessfulTime) {
  // Make sure this sample's command (and its events) was computed, then
  // advance to the next sample.
  if (!c.outputCurrent) compute();
  c.time = currentCommunicationPoint + communicationStepSize;
  c.outputCurrent = 0;
  *eventHandlingNeeded = 0;
  *terminateSimulation = 0;
  *earlyReturn = 0;
  *lastSuccessfulTime = c.time;
  return fmi3OK;
}

// ---- Not part of FMI: memory for JavaScript ----

// FMI passes arrays by pointer. With no memory allocator, JavaScript writes
// them into this scratch area. 8-byte aligned, for Float64 values.
static double buffer[256];
EXPORT("rrl_buffer") void *rrl_buffer(void) { return buffer; }
EXPORT("rrl_buffer_size") int rrl_buffer_size(void) { return sizeof buffer; }
