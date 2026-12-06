import { useRef } from 'react';
import {
  createLiquidSpringEngine,
  type LiquidSpringEngine,
  type LiquidSpringState,
} from './liquidSpringEngine';

export type { LiquidSpringState };

export function useLiquidSpring(): LiquidSpringEngine {
  const engineRef = useRef<LiquidSpringEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = createLiquidSpringEngine();
  }
  return engineRef.current;
}
