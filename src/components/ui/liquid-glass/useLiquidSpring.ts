import { useRef } from 'react';

export interface LiquidSpringState {
  dropletX: number;
  dropletVelX: number;
  pressAmount: number;
  smoothTrigger: number;
  dockGlow: number;
  dockExpand: number;
  deform: number;
  flowSkew: number;
  dropHalfW: number;
  dropHalfH: number;
  dropR: number;
  dockOffsetX: number;
  dockScale: number;
}

function stepDampedSpring(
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

export function useLiquidSpring() {
  const stateRef = useRef({
    dropletX: null as number | null,
    dropletVelX: 0,
    prevVelX: 0,
    dragTargetX: null as number | null,
    pressAmount: 0,
    smoothTrigger: 0,
    triggerVel: 0,
    dockGlow: 0,
    dockGlowVel: 0,
    dockExpand: 0,
    dockExpandVel: 0,
    deform: 0,
    deformVel: 0,
    flowSkew: 0,
    flowSkewVel: 0,
    edgePushTarget: 0,
    dockOffsetX: 0,
    dockOffsetVel: 0,
  });

  const step = (
    dt: number,
    targetX: number,
    isDragging: boolean,
    pressTarget: number,
    colW: number,
    dockH: number
  ): LiquidSpringState => {
    const s = stateRef.current;

    if (s.dropletX === null) {
      s.dropletX = targetX;
    }

    const prevVelX = s.dropletVelX;

    if (isDragging) {
      if (s.dragTargetX !== null) {
        const [nextX, nextV] = stepDampedSpring(
          s.dropletX,
          s.dropletVelX,
          s.dragTargetX,
          dt,
          0.085,
          0.86
        );
        s.dropletX = nextX;
        s.dropletVelX = nextV;
      } else {
        s.dropletVelX *= Math.exp(-12 * dt);
        if (Math.abs(s.dropletVelX) < 1.0) {
          s.dropletVelX = 0;
        }
      }
    } else {
      s.dragTargetX = null;
      const [nextX, nextV] = stepDampedSpring(
        s.dropletX,
        s.dropletVelX,
        targetX,
        dt,
        0.56,
        0.68
      );
      s.dropletX = nextX;
      s.dropletVelX = nextV;

      if (Math.abs(targetX - s.dropletX) < 0.08 && Math.abs(s.dropletVelX) < 0.5) {
        s.dropletX = targetX;
        s.dropletVelX = 0;
      }
    }

    const accelX = (s.dropletVelX - prevVelX) / Math.max(0.001, dt);
    s.prevVelX = s.dropletVelX;

    const pressRate = pressTarget > s.pressAmount ? 30 : 18;
    s.pressAmount += (pressTarget - s.pressAmount) * Math.min(1, dt * pressRate);

    const distToTarget = isDragging
      ? Math.abs((s.dragTargetX ?? s.dropletX) - s.dropletX)
      : Math.abs(targetX - s.dropletX);
    const distEnergy = Math.min(1.0, distToTarget / Math.max(1, colW * 0.50));
    const velEnergy = Math.min(1.0, Math.abs(s.dropletVelX) / 120.0);
    const reboundEnergy = Math.min(0.85, Math.abs(s.deform) * 1.15);
    const travelEnergy = isDragging ? 1.0 : Math.max(velEnergy, distEnergy * 0.95, reboundEnergy);

    const rawTrigger = Math.min(1.0, Math.max(s.pressAmount, travelEnergy));
    const triggerResponse = rawTrigger > s.smoothTrigger ? 0.16 : 0.30;
    const [nextTrigger, nextTriggerVel] = stepDampedSpring(
      s.smoothTrigger,
      s.triggerVel,
      rawTrigger,
      dt,
      triggerResponse,
      0.86
    );
    s.smoothTrigger = Math.max(0, Math.min(1.1, nextTrigger));
    s.triggerVel = nextTriggerVel;

    if (rawTrigger < 0.001 && s.smoothTrigger < 0.002 && Math.abs(s.triggerVel) < 0.02) {
      s.smoothTrigger = 0;
      s.triggerVel = 0;
    }

    const glowTarget = Math.min(1.0, Math.max(pressTarget, s.smoothTrigger * 0.72));
    const [nextGlow, nextGlowVel] = stepDampedSpring(
      s.dockGlow,
      s.dockGlowVel,
      glowTarget,
      dt,
      glowTarget > s.dockGlow ? 0.42 : 0.36,
      0.94
    );
    s.dockGlow = Math.max(0, Math.min(1.0, nextGlow));
    s.dockGlowVel = nextGlowVel;
    if (glowTarget < 0.001 && s.dockGlow < 0.002 && Math.abs(s.dockGlowVel) < 0.02) {
      s.dockGlow = 0;
      s.dockGlowVel = 0;
    }

    // Lively underdamped whole-TabBar breathing expansion on press/drag.
    const expandTarget = Math.min(1.0, Math.max(pressTarget, travelEnergy * 0.70));
    const [nextExpand, nextExpandVel] = stepDampedSpring(
      s.dockExpand,
      s.dockExpandVel,
      expandTarget,
      dt,
      expandTarget > s.dockExpand ? 0.28 : 0.38,
      0.60
    );
    s.dockExpand = Math.max(-0.08, Math.min(1.22, nextExpand));
    s.dockExpandVel = nextExpandVel;
    if (expandTarget < 0.001 && Math.abs(s.dockExpand) < 0.002 && Math.abs(s.dockExpandVel) < 0.02) {
      s.dockExpand = 0;
      s.dockExpandVel = 0;
    }

    // Two-phase viscoelastic droplet deformation:
    // - Launch/glide stretches horizontally and visibly pinches vertically (volume-conserving).
    // - Braking deceleration injects strong negative squash impulse for visible jelly compression + rebound.
    const speedNorm = Math.tanh(Math.abs(s.dropletVelX) / 280);
    const launchStretch = !isDragging ? Math.min(0.85, distEnergy * 0.92) : 0;
    const isBraking = Math.abs(s.dropletVelX) > 15 && accelX * Math.sign(s.dropletVelX) < -150;
    const brakingSignal = isBraking ? Math.tanh(Math.abs(accelX) / 1500) * 0.78 : 0;
    const targetDeform =
      (Math.max(speedNorm, launchStretch) - brakingSignal) *
      Math.min(1.0, Math.max(s.smoothTrigger, distEnergy));
    const [nextDeform, nextDeformVel] = stepDampedSpring(
      s.deform,
      s.deformVel,
      targetDeform,
      dt,
      0.25,
      0.42
    );
    s.deform = Math.max(-0.62, Math.min(1.0, nextDeform));
    s.deformVel = nextDeformVel;

    if (
      Math.abs(targetDeform) < 0.001 &&
      Math.abs(s.deform) < 0.002 &&
      Math.abs(s.deformVel) < 0.02
    ) {
      s.deform = 0;
      s.deformVel = 0;
    }

    // Signed hydrodynamic flow skew drives asymmetric teardrop trailing taper in GLSL.
    const targetSkew = Math.tanh(s.dropletVelX / 270) * Math.min(1.0, Math.max(s.smoothTrigger, velEnergy));
    const [nextSkew, nextSkewVel] = stepDampedSpring(
      s.flowSkew,
      s.flowSkewVel,
      targetSkew,
      dt,
      0.28,
      0.60
    );
    s.flowSkew = Math.max(-1.0, Math.min(1.0, nextSkew));
    s.flowSkewVel = nextSkewVel;
    if (Math.abs(targetSkew) < 0.001 && Math.abs(s.flowSkew) < 0.002 && Math.abs(s.flowSkewVel) < 0.02) {
      s.flowSkew = 0;
      s.flowSkewVel = 0;
    }

    const pushTarget = isDragging ? s.edgePushTarget : 0;
    const [nextDockOff, nextDockOffVel] = stepDampedSpring(
      s.dockOffsetX,
      s.dockOffsetVel,
      pushTarget,
      dt,
      isDragging ? 0.14 : 0.28,
      0.76
    );
    s.dockOffsetX = nextDockOff;
    s.dockOffsetVel = nextDockOffVel;
    if (!isDragging && Math.abs(s.dockOffsetX) < 0.04 && Math.abs(s.dockOffsetVel) < 0.2) {
      s.dockOffsetX = 0;
      s.dockOffsetVel = 0;
    }
    const dockScale = 1.0 + Math.min(0.015, Math.abs(s.dockOffsetX) * 0.0038);

    const baseHalfH = Math.round(dockH * 0.435 * 2) / 2;
    const baseHalfW = Math.max(36, Math.min(54, colW * 0.5 - 2));
    const baseDropR = baseHalfH;

    const clampedTrigger = Math.min(1.0, s.smoothTrigger);
    const stretchX = s.deform >= 0 ? s.deform * 24.0 : s.deform * 15.0;
    const narrowY = s.deform >= 0 ? s.deform * 14.5 : s.deform * 9.5;

    const minLiftedHalfH = 21.0;
    const dropHalfH = Math.min(
      40.5,
      Math.max(minLiftedHalfH, baseHalfH + s.smoothTrigger * 13.0 - narrowY)
    );
    const dropHalfW = Math.max(baseHalfW * 0.78, baseHalfW + s.smoothTrigger * 14.5 + stretchX);
    const dropR =
      clampedTrigger > 0.02
        ? baseDropR + (dropHalfH * 0.88 - baseDropR) * clampedTrigger
        : baseDropR;

    return {
      dropletX: s.dropletX,
      dropletVelX: s.dropletVelX,
      pressAmount: s.pressAmount,
      smoothTrigger: clampedTrigger,
      dockGlow: s.dockGlow,
      dockExpand: s.dockExpand,
      deform: s.deform,
      flowSkew: s.flowSkew,
      dropHalfW,
      dropHalfH,
      dropR,
      dockOffsetX: s.dockOffsetX,
      dockScale,
    };
  };

  const setDragPosition = (x: number, velocityX?: number, edgePushX = 0) => {
    if (velocityX === undefined) {
      stateRef.current.dropletX = x;
      stateRef.current.dropletVelX = 0;
      stateRef.current.dragTargetX = null;
      stateRef.current.edgePushTarget = 0;
      return;
    }
    stateRef.current.dragTargetX = x;
    stateRef.current.edgePushTarget = Math.max(-4.0, Math.min(4.0, edgePushX));
    stateRef.current.dropletVelX =
      stateRef.current.dropletVelX * 0.35 +
      Math.max(-2200, Math.min(2200, velocityX)) * 0.65;
  };

  const resetTarget = (targetX: number) => {
    stateRef.current.dropletX = targetX;
    stateRef.current.dropletVelX = 0;
    stateRef.current.prevVelX = 0;
    stateRef.current.dragTargetX = null;
    stateRef.current.deform = 0;
    stateRef.current.deformVel = 0;
    stateRef.current.flowSkew = 0;
    stateRef.current.flowSkewVel = 0;
    stateRef.current.dockExpand = 0;
    stateRef.current.dockExpandVel = 0;
    stateRef.current.edgePushTarget = 0;
    stateRef.current.dockOffsetX = 0;
    stateRef.current.dockOffsetVel = 0;
  };

  return {
    step,
    setDragPosition,
    resetTarget,
  };
}
