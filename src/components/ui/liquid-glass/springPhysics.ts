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

export interface ViscoelasticState {
  trigger: number;
  triggerV: number;
  deform: number;
  deformV: number;
  flowSkew: number;
  flowSkewV: number;
}

export interface ViscoelasticStepParams {
  dt: number;
  rawTrigger: number;
  targetDeform: number;
  targetSkew: number;
  triggerMax: number;
  deformMin: number;
  deformResp: number;
  deformDamp: number;
  skewResp: number;
  skewDamp: number;
}

export function stepViscoelasticControl(
  s: ViscoelasticState,
  params: ViscoelasticStepParams
): void {
  const [nt, ntv] = stepDampedSpring(
    s.trigger,
    s.triggerV,
    params.rawTrigger,
    params.dt,
    params.rawTrigger > s.trigger ? 0.14 : 0.28,
    0.84
  );
  s.trigger = Math.max(0, Math.min(params.triggerMax, nt));
  s.triggerV = ntv;

  const [nd, ndv] = stepDampedSpring(
    s.deform,
    s.deformV,
    params.targetDeform,
    params.dt,
    params.deformResp,
    params.deformDamp
  );
  s.deform = Math.max(params.deformMin, Math.min(1.0, nd));
  s.deformV = ndv;

  const [nsk, nskv] = stepDampedSpring(
    s.flowSkew,
    s.flowSkewV,
    params.targetSkew,
    params.dt,
    params.skewResp,
    params.skewDamp
  );
  s.flowSkew = Math.max(-1.0, Math.min(1.0, nsk));
  s.flowSkewV = nskv;
}

export function resetViscoelasticControl(s: ViscoelasticState): void {
  s.trigger = 0;
  s.triggerV = 0;
  s.deform = 0;
  s.deformV = 0;
  s.flowSkew = 0;
  s.flowSkewV = 0;
}

export function safeSetPointerCapture(el: Element | null, pointerId: number): void {
  if (!el) return;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    void 0;
  }
}

export function safeReleasePointerCapture(el: Element | null, pointerId: number): void {
  if (!el) return;
  try {
    if (el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    void 0;
  }
}
