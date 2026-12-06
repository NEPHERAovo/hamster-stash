export function stepDampedSpring(
  value: number,
  velocity: number,
  target: number,
  dt: number,
  response: number,
  dampingRatio: number
): [number, number] {
  const omega = (2 * Math.PI) / Math.max(0.04, response);
  const stiffness = omega * omega;
  const damping = 2 * dampingRatio * omega;

  const subSteps = 4;
  const h = dt / subSteps;
  let x = value;
  let v = velocity;

  for (let i = 0; i < subSteps; i++) {
    const accel = (target - x) * stiffness - v * damping;
    v += accel * h;
    x += v * h;
  }

  return [x, v];
}
