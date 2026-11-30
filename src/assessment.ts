// Assessing a run, in the way IIHS separates measuring from rating.
//
//   1. The scenario measures, like a crash-test dummy: the robot's speed when it
//      reached the person (impactSpeed) and the distance to the person over
//      time (gap). Which body region it would strike is part of the scenario's
//      protocol (its annotation __RiskLab(bodyRegion = ...), read by
//      discoverCatalog in src/study.ts).
//   2. This module computes criteria from those measurements: peak contact
//      force and pressure, using the body region's effective mass and stiffness
//      (src/assessment/body-regions.json), and the closest approach.
//   3. Rating guidelines (src/assessment/rating-guidelines.json), a separate,
//      versioned file, turn the criteria into ratings: Good, Acceptable,
//      Marginal or Poor, and the body region's rating is its worst measure.
//
// The contact model follows ISO/TS 15066's method for transient contact: an
// inelastic collision between the robot and the body region, with the region
// and the robot's bumper acting as springs in series. Then the peak force is
// F = v * sqrt(mu * k), where mu is the reduced mass of robot and body region
// and k the combined stiffness. (This follows from the kinetic energy of the
// reduced mass, mu v^2 / 2, becoming spring energy F^2 / 2k.)
//
// ALL BODY-REGION VALUES AND LIMITS ARE PLACEHOLDERS: this project doesn't have
// the standard's text. Applying the method to mobile robots is an
// extrapolation. Shared by the page and the Node tests.

import { finalValue, type Run } from "./simulation.ts";

export type BodyRegion = { effectiveMass: number; stiffness: number; description: string };
export type BodyRegions = { version: string; placeholder: boolean; note: string; regions: Record<string, BodyRegion> };
export type RatingGuidelines = {
  version: string;
  placeholder: boolean;
  note: string;
  ratings: string[];
  boundaries: { good: number; acceptable: number; marginal: number };
  /**
   * Each body region's limits: peak force (N) and peak pressure (N/m^2). The
   * file also has a "comment" entry, a string.
   */
  limits: Record<string, { peakForce: number; peakPressure: number } | string>;
  outcomes: { minimumSpeedReduction: number };
  nearMiss: { closestApproach: number };
};
export type Rating = "Good" | "Acceptable" | "Marginal" | "Poor";
export type RobotProperties = { m: number; bumperStiffness: number; contactArea: number; speedLimit: number };
export type Assessment = {
  outcome: "avoided" | "mitigated" | "not mitigated";
  contact: null | {
    speed: number;
    speedReduction: number;
    bodyRegion: string;
    peakForce: number;
    peakPressure: number;
    permissibleSpeed: number;
    ratings: { peakForce: Rating; peakPressure: Rating };
    regionRating: Rating;
  };
  nearMiss: { closestApproach: number; isNearMiss: boolean; safetyInterventions: number | null };
  placeholder: boolean;
  versions: { bodyRegions: string; ratingGuidelines: string };
};

/**
 * Peak force of a transient contact (ISO/TS 15066's method), in newtons.
 */
export function peakContactForce({ speed, robotMass, robotStiffness, region }: {
  speed: number;
  robotMass: number;
  robotStiffness: number;
  region: BodyRegion;
}): number {
  return speed * Math.sqrt(reducedMass(robotMass, region) * combinedStiffness(robotStiffness, region));
}

/**
 * The contact speed (m/s) at which the peak force would just reach `forceLimit`.
 */
export function permissibleSpeed({ forceLimit, robotMass, robotStiffness, region }: {
  forceLimit: number;
  robotMass: number;
  robotStiffness: number;
  region: BodyRegion;
}): number {
  return forceLimit / Math.sqrt(reducedMass(robotMass, region) * combinedStiffness(robotStiffness, region));
}

function reducedMass(robotMass: number, region: BodyRegion): number {
  return 1 / (1 / robotMass + 1 / region.effectiveMass);
}

function combinedStiffness(robotStiffness: number, region: BodyRegion): number {
  return 1 / (1 / robotStiffness + 1 / region.stiffness);
}

/**
 * Rates a value against a limit using the guidelines' boundaries. A value on a
 * boundary gets the better rating, as in IIHS guidelines.
 */
export function rate(value: number, limit: number, guidelines: RatingGuidelines): Rating {
  const { good, acceptable, marginal } = guidelines.boundaries;
  const fraction = value / limit;
  if (fraction <= good) return "Good";
  if (fraction <= acceptable) return "Acceptable";
  if (fraction <= marginal) return "Marginal";
  return "Poor";
}

/**
 * The worst of several ratings: a body region's rating is its worst measure.
 */
export function worst(ratings: Rating[], guidelines: RatingGuidelines): Rating {
  return ratings.reduce((a, b) => (guidelines.ratings.indexOf(a) >= guidelines.ratings.indexOf(b) ? a : b));
}

/**
 * The robot properties the assessment needs, from a study's parameter values
 * (names as in the form and overrides: "robot.m", ...).
 */
export function robotProperties(values: Record<string, number>): RobotProperties {
  const get = (name: string) => {
    const value = values[`robot.${name}`];
    if (!Number.isFinite(value)) throw new Error(`the assessment needs robot.${name}`);
    return value;
  };
  return { m: get("m"), bumperStiffness: get("bumperStiffness"), contactArea: get("contactArea"), speedLimit: get("speedLimit") };
}

/**
 * Assesses one run of a study.
 */
export function assess(
  run: Run,
  { bodyRegion, robot }: { bodyRegion: string; robot: RobotProperties },
  bodyRegions: BodyRegions,
  guidelines: RatingGuidelines,
): Assessment {
  const region = bodyRegions.regions[bodyRegion];
  const limits = guidelines.limits[bodyRegion];
  if (!region || typeof limits !== "object") throw new Error(`no body region data or limits for ${bodyRegion}`);

  const contactSpeed = finalValue(run, "impactSpeed");
  const gap = run.series.gap;
  const closestApproach = contactSpeed > 0 ? 0 : Math.max(0, Math.min(...gap));
  const trip = "robot.t_safetyTrip" in run.series ? finalValue(run, "robot.t_safetyTrip") : null;
  const safetyInterventions = trip == null ? null : trip < 1e8 ? 1 : 0;
  const nearMiss = {
    closestApproach,
    isNearMiss: contactSpeed <= 0 && closestApproach <= guidelines.nearMiss.closestApproach,
    safetyInterventions,
  };
  const common = {
    nearMiss,
    placeholder: bodyRegions.placeholder || guidelines.placeholder,
    versions: { bodyRegions: bodyRegions.version, ratingGuidelines: guidelines.version },
  };

  if (!(contactSpeed > 0)) return { outcome: "avoided", contact: null, ...common };

  const peakForce = peakContactForce({
    speed: contactSpeed,
    robotMass: robot.m,
    robotStiffness: robot.bumperStiffness,
    region,
  });
  const peakPressure = peakForce / robot.contactArea;
  const ratings = {
    peakForce: rate(peakForce, limits.peakForce, guidelines),
    peakPressure: rate(peakPressure, limits.peakPressure, guidelines),
  };
  const speedReduction = robot.speedLimit - contactSpeed;
  return {
    outcome: speedReduction >= guidelines.outcomes.minimumSpeedReduction ? "mitigated" : "not mitigated",
    contact: {
      speed: contactSpeed,
      speedReduction,
      bodyRegion,
      peakForce,
      peakPressure,
      permissibleSpeed: permissibleSpeed({
        forceLimit: limits.peakForce,
        robotMass: robot.m,
        robotStiffness: robot.bumperStiffness,
        region,
      }),
      ratings,
      regionRating: worst([ratings.peakForce, ratings.peakPressure], guidelines),
    },
    ...common,
  };
}
