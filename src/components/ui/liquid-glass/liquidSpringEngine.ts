import { stepDampedSpring } from './springPhysics';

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

export interface LiquidSpringEngine {
  step: (
    dt: number,
    targetX: number,
    isDragging: boolean,
    pressTarget: number,
    colW: number,
    dockH: number
  ) => LiquidSpringState;
  setDragPosition: (x: number, velocityX?: number, edgePushX?: number) => void;
  resetTarget: (targetX: number) => void;
}

export function createLiquidSpringEngine(): LiquidSpringEngine {
  const s = {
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
  };

  const step = (
    dt: number,
    targetX: number,
    isDragging: boolean,
    pressTarget: number,
    colW: number,
    dockH: number
  ): LiquidSpringState => {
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
          0.088,
          0.84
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
        0.46,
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

    const pressRate = pressTarget > s.pressAmount ? 30 : 22;
    s.pressAmount += (pressTarget - s.pressAmount) * Math.min(1, dt * pressRate);

    const distToTarget = isDragging
      ? Math.abs((s.dragTargetX ?? s.dropletX) - s.dropletX)
      : Math.abs(targetX - s.dropletX);
    const distEnergy = Math.min(1.0, distToTarget / Math.max(1, colW * 0.5));
    const velEnergy = Math.min(1.0, Math.abs(s.dropletVelX) / 180.0);
    const reboundEnergy = Math.min(0.6, Math.abs(s.deform) * 0.85);
    const travelEnergy = isDragging ? 1.0 : Math.max(velEnergy, distEnergy * 0.95, reboundEnergy);

    const rawTrigger = Math.min(1.0, Math.max(s.pressAmount, travelEnergy));
    const triggerResponse = rawTrigger > s.smoothTrigger ? 0.14 : 0.2;
    const [nextTrigger, nextTriggerVel] = stepDampedSpring(
      s.smoothTrigger,
      s.triggerVel,
      rawTrigger,
      dt,
      triggerResponse,
      0.92
    );
    s.smoothTrigger = Math.max(0, Math.min(1.04, nextTrigger));
    s.triggerVel = nextTriggerVel;

    if (rawTrigger < 0.001 && s.smoothTrigger < 0.002 && Math.abs(s.triggerVel) < 0.02) {
      s.smoothTrigger = 0;
      s.triggerVel = 0;
    }

    const glowTarget = Math.min(1.0, Math.max(pressTarget, s.smoothTrigger * 0.65));
    const [nextGlow, nextGlowVel] = stepDampedSpring(
      s.dockGlow,
      s.dockGlowVel,
      glowTarget,
      dt,
      glowTarget > s.dockGlow ? 0.34 : 0.22,
      0.94
    );
    s.dockGlow = Math.max(0, Math.min(1.0, nextGlow));
    s.dockGlowVel = nextGlowVel;
    if (glowTarget < 0.001 && s.dockGlow < 0.002 && Math.abs(s.dockGlowVel) < 0.02) {
      s.dockGlow = 0;
      s.dockGlowVel = 0;
    }

    const expandTarget = Math.min(1.0, Math.max(pressTarget, travelEnergy * 0.55));
    const [nextExpand, nextExpandVel] = stepDampedSpring(
      s.dockExpand,
      s.dockExpandVel,
      expandTarget,
      dt,
      0.26,
      0.64
    );
    s.dockExpand = Math.max(-0.04, Math.min(1.06, nextExpand));
    s.dockExpandVel = nextExpandVel;
    if (expandTarget < 0.001 && Math.abs(s.dockExpand) < 0.002 && Math.abs(s.dockExpandVel) < 0.02) {
      s.dockExpand = 0;
      s.dockExpandVel = 0;
    }

    const speedNorm = Math.tanh(Math.abs(s.dropletVelX) / (isDragging ? 380 : 280));
    const launchStretch = !isDragging ? Math.min(0.85, distEnergy * 0.92) : 0;
    const isBraking =
      !isDragging && Math.abs(s.dropletVelX) > 15 && accelX * Math.sign(s.dropletVelX) < -120;
    const nearArrival = 1.0 - Math.min(1.0, distToTarget / Math.max(1, colW * 0.45));
    const brakingSignal = isBraking ? Math.tanh(Math.abs(accelX) / 1300) * 0.65 * nearArrival : 0;
    const targetDeform =
      (Math.max(speedNorm, launchStretch) - brakingSignal) *
      Math.min(1.0, Math.max(s.smoothTrigger, distEnergy));
    const [nextDeform, nextDeformVel] = stepDampedSpring(
      s.deform,
      s.deformVel,
      targetDeform,
      dt,
      isDragging ? 0.21 : 0.22,
      isDragging ? 0.56 : 0.48
    );
    s.deform = Math.max(-0.50, Math.min(0.92, nextDeform));
    s.deformVel = nextDeformVel;

    if (
      Math.abs(targetDeform) < 0.001 &&
      Math.abs(s.deform) < 0.002 &&
      Math.abs(s.deformVel) < 0.02
    ) {
      s.deform = 0;
      s.deformVel = 0;
    }

    const targetSkew =
      Math.tanh(s.dropletVelX / (isDragging ? 360 : 300)) *
      Math.min(1.0, Math.max(s.smoothTrigger, velEnergy));
    const [nextSkew, nextSkewVel] = stepDampedSpring(
      s.flowSkew,
      s.flowSkewVel,
      targetSkew,
      dt,
      0.22,
      0.62
    );
    s.flowSkew = Math.max(-0.95, Math.min(0.95, nextSkew));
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
      isDragging ? 0.2 : 0.28,
      0.88
    );
    s.dockOffsetX = nextDockOff;
    s.dockOffsetVel = nextDockOffVel;
    if (!isDragging && Math.abs(s.dockOffsetX) < 0.04 && Math.abs(s.dockOffsetVel) < 0.2) {
      s.dockOffsetX = 0;
      s.dockOffsetVel = 0;
    }
    const dockScale = 1.0 + Math.min(0.008, Math.abs(s.dockOffsetX) * 0.0025);

    const baseHalfH = Math.round(dockH * 0.435 * 2) / 2;
    const baseHalfW = Math.max(36, Math.min(54, colW * 0.5 - 2));
    const baseDropR = baseHalfH;

    const clampedTrigger = Math.min(1.0, s.smoothTrigger);
    const stretchX = s.deform >= 0 ? s.deform * 14.5 : s.deform * 9.5;
    const narrowY = s.deform >= 0 ? s.deform * 7.8 : s.deform * 5.2;

    const minLiftedHalfH = 21.5;
    const dropHalfH = Math.min(
      37.5,
      Math.max(minLiftedHalfH, baseHalfH + s.smoothTrigger * 8.5 - narrowY)
    );
    const dropHalfW = Math.max(baseHalfW * 0.86, baseHalfW + s.smoothTrigger * 9.5 + stretchX);
    const dropR =
      clampedTrigger > 0.02
        ? baseDropR + (dropHalfH * 0.9 - baseDropR) * clampedTrigger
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
      s.dropletX = x;
      s.dropletVelX = 0;
      s.dragTargetX = null;
      s.edgePushTarget = 0;
      return;
    }
    s.dragTargetX = x;
    s.edgePushTarget = Math.max(-3.5, Math.min(3.5, edgePushX));
  };

  const resetTarget = (targetX: number) => {
    s.dropletX = targetX;
    s.dropletVelX = 0;
    s.prevVelX = 0;
    s.dragTargetX = null;
    s.deform = 0;
    s.deformVel = 0;
    s.flowSkew = 0;
    s.flowSkewVel = 0;
    s.dockExpand = 0;
    s.dockExpandVel = 0;
    s.edgePushTarget = 0;
    s.dockOffsetX = 0;
    s.dockOffsetVel = 0;
  };

  return {
    step,
    setDragPosition,
    resetTarget,
  };
}
