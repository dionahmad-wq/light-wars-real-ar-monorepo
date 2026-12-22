/** Weltkoordinaten: x = rechts, y = geradeaus (Blickrichtung beim Start), z = oben. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Blickrichtung des Handys als drei zueinander senkrechte Achsen. */
export interface Pose {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

export interface Projected {
  x: number;
  y: number;
  /** Pixel pro Meter in der Entfernung des Objekts; ≤ 0 heißt: hinter der Kamera. */
  scale: number;
}

const RAD = Math.PI / 180;
/** Halber Blickwinkel über die lange Bildschirmseite, typisch für die Hauptkamera im Videomodus. */
const HALF_FOV = 32 * RAD;

export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

function combine(a: Vec3, fa: number, b: Vec3, fb: number): Vec3 {
  return { x: a.x * fa + b.x * fb, y: a.y * fa + b.y * fb, z: a.z * fa + b.z * fb };
}

export function normalize(v: Vec3): Vec3 {
  const length = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

/** Richtung aus Azimut (im Uhrzeigersinn) und Höhenwinkel, beides in Radiant. */
export function direction(azimuth: number, elevation: number): Vec3 {
  const c = Math.cos(elevation);
  return { x: Math.sin(azimuth) * c, y: Math.cos(azimuth) * c, z: Math.sin(elevation) };
}

export function poseFromAngles(yaw: number, pitch: number): Pose {
  const forward = direction(yaw, pitch);
  const right = { x: Math.cos(yaw), y: -Math.sin(yaw), z: 0 };
  return { right, up: cross(right, forward), forward };
}

/** W3C-Drehreihenfolge Z-X'-Y''; screenAngle gleicht Quer- und Hochformat aus. */
export function poseFromOrientation(alpha: number, beta: number, gamma: number, screenAngle: number): Pose {
  const [cA, sA] = [Math.cos(alpha * RAD), Math.sin(alpha * RAD)];
  const [cB, sB] = [Math.cos(beta * RAD), Math.sin(beta * RAD)];
  const [cG, sG] = [Math.cos(gamma * RAD), Math.sin(gamma * RAD)];
  const deviceX = { x: cA * cG - sA * sB * sG, y: cG * sA + cA * sB * sG, z: -cB * sG };
  const deviceY = { x: -cB * sA, y: cA * cB, z: sB };
  const deviceZ = { x: cG * sA * sB + cA * sG, y: sA * sG - cA * cG * sB, z: cB * cG };
  const [cS, sS] = [Math.cos(screenAngle * RAD), Math.sin(screenAngle * RAD)];
  return {
    right: combine(deviceX, cS, deviceY, -sS),
    up: combine(deviceX, sS, deviceY, cS),
    forward: { x: -deviceZ.x, y: -deviceZ.y, z: -deviceZ.z },
  };
}

export const headingOf = (pose: Pose): number => Math.atan2(pose.forward.x, pose.forward.y);

/** Dreht die Welt so, dass `heading` zur Richtung „geradeaus“ wird. */
export function recenter(pose: Pose, heading: number): Pose {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const turn = (v: Vec3): Vec3 => ({ x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z });
  return { right: turn(pose.right), up: turn(pose.up), forward: turn(pose.forward) };
}

/** Glättet Sensorzittern und hält die Achsen senkrecht zueinander. */
export function smoothPose(from: Pose, to: Pose, amount: number): Pose {
  const forward = normalize(combine(from.forward, 1 - amount, to.forward, amount));
  const roughUp = combine(from.up, 1 - amount, to.up, amount);
  const right = normalize(cross(forward, roughUp));
  return { right, up: cross(right, forward), forward };
}

export function project(point: Vec3, pose: Pose, width: number, height: number): Projected {
  const depth = dot(point, pose.forward);
  const focal = Math.max(width, height) / 2 / Math.tan(HALF_FOV);
  const safe = Math.max(0.05, Math.abs(depth));
  return {
    x: width / 2 + (dot(point, pose.right) / safe) * focal,
    y: height / 2 - (dot(point, pose.up) / safe) * focal,
    scale: depth > 0.05 ? focal / depth : 0,
  };
}
