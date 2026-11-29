// Reading the result of Rumoca's `simulate_model`, shared by the browser app
// and the Node tests so both read the run the same way.
//
// `simulate_model` returns JSON shaped like
//   { payload: { names: ["x", "v", "E"], allData: [time[], x[], v[], E[]], ... } }
// where allData[0] is time and allData[i + 1] is the series for names[i].
// Plain JavaScript (checked by TypeScript through JSDoc) so Node runs it as is.

/**
 * @typedef {{ time: number[], series: Record<string, number[]> }} Run
 */

/**
 * @param {string} raw the JSON string `simulate_model` returned
 * @returns {Run}
 */
export function parseSimulation(raw) {
  const payload = JSON.parse(raw).payload;
  if (!payload || !Array.isArray(payload.names) || !Array.isArray(payload.allData)) {
    throw new Error("simulate_model returned no payload.names / payload.allData");
  }
  const [time, ...columns] = payload.allData;
  /** @type {Record<string, number[]>} */
  const series = {};
  payload.names.forEach((/** @type {string} */ name, /** @type {number} */ i) => {
    series[name] = columns[i];
  });
  return { time, series };
}

/**
 * The reverse of parseSimulation: a run as the JSON string `simulate_model`
 * would have returned. Lets a co-simulated run travel the same path as a
 * Rumoca run.
 *
 * @param {Run} run
 * @returns {string}
 */
export function runToJson(run) {
  return JSON.stringify({ payload: { names: Object.keys(run.series), allData: [run.time, ...Object.values(run.series)] } });
}

/**
 * Where and when the robot stopped: the first sample at which its speed has
 * fallen to (effectively) zero.
 *
 * Works for EmergencyStop (variables `x` and `v`) and for any study whose
 * robot follows the RiskLab.Interfaces.MobileRobot interface (pass the prefix
 * "robot." to read `robot.x` and `robot.v`).
 *
 * @param {Run} run
 * @param {string} [prefix] prepended to the variable names `x` and `v`
 * @returns {{ stoppingDistance: number, stoppingTime: number }}
 */
export function stoppingFacts(run, prefix = "") {
  const x = series(run, `${prefix}x`);
  const v = series(run, `${prefix}v`);
  const threshold = 1e-6 * Math.max(Math.abs(v[0]), 1);
  const i = v.findIndex((speed) => speed <= threshold);
  if (i < 0) {
    throw new Error("the robot had not stopped by the end of the run");
  }
  return { stoppingDistance: x[i], stoppingTime: run.time[i] };
}

/**
 * The value of a variable at the end of the run: how a scenario's outcomes,
 * such as an impact speed recorded when the robot reached a person, are read.
 *
 * @param {Run} run
 * @param {string} name
 * @returns {number}
 */
export function finalValue(run, name) {
  const values = series(run, name);
  return values[values.length - 1];
}

/**
 * @param {Run} run
 * @param {string} name
 * @returns {number[]}
 */
function series(run, name) {
  const values = run.series[name];
  if (!values) throw new Error(`the run has no variable named ${name}`);
  return values;
}

/**
 * The robot's speed and kinetic energy on reaching a person `distance` metres
 * ahead, or `null` if it stops short. Linear interpolation between samples.
 *
 * @param {Run} run a run of the EmergencyStop model
 * @param {number} distance metres from the robot to the person at detection
 * @param {number} mass robot plus payload, kg
 * @returns {{ speed: number, energy: number } | null}
 */
export function impactAt(run, distance, mass) {
  const { x, v } = run.series;
  for (let i = 1; i < x.length; i++) {
    if (x[i] >= distance) {
      const span = x[i] - x[i - 1];
      const f = span > 0 ? (distance - x[i - 1]) / span : 1;
      const speed = v[i - 1] + f * (v[i] - v[i - 1]);
      if (speed <= 0) return null;
      return { speed, energy: 0.5 * mass * speed * speed };
    }
  }
  return null;
}
