import { useEffect, useRef, useState } from 'react';
import type React from 'react';

const KEYBOARD_HEIGHT_THRESHOLD_PX = 100;
const IOS_ACCESSORY_CLEARANCE_PX = 64;

function isIosWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

function isTextEditableElement(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false;
  if (node instanceof HTMLTextAreaElement) return true;
  if (node instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(node.type.toLowerCase());
  }
  return node.isContentEditable;
}

export interface UseVirtualKeyboardOffsetOptions {
  enabled: boolean;
  sheetRef: React.RefObject<HTMLElement | null>;
  keypadRef: React.RefObject<HTMLElement | null>;
}

export interface VirtualKeyboardLayout {
  isKeyboardOpen: boolean;
  upperTranslateY: number;
  keypadTranslateY: number;
  upperBottomClearance: number;
  collapseKeypad: boolean;
}

const RESTING_LAYOUT: VirtualKeyboardLayout = {
  isKeyboardOpen: false,
  upperTranslateY: 0,
  keypadTranslateY: 0,
  upperBottomClearance: 0,
  collapseKeypad: false,
};

export function useVirtualKeyboardOffset({
  enabled,
  sheetRef,
  keypadRef,
}: UseVirtualKeyboardOffsetOptions): VirtualKeyboardLayout {
  const [layout, setLayout] = useState<VirtualKeyboardLayout>(RESTING_LAYOUT);
  const isTextFocusedRef = useRef(false);
  const baselineHeightRef = useRef(0);
  const keypadHeightRef = useRef(0);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      isTextFocusedRef.current = false;
      setLayout(RESTING_LAYOUT);
      return;
    }

    const sheetEl = sheetRef.current;
    if (!sheetEl) return;

    const readViewportHeight = () =>
      Math.max(window.innerHeight, window.visualViewport?.height ?? 0);

    baselineHeightRef.current = readViewportHeight();
    if (keypadRef.current && keypadRef.current.offsetHeight > 0) {
      keypadHeightRef.current = keypadRef.current.offsetHeight;
    }

    const commitLayout = (next: VirtualKeyboardLayout) => {
      setLayout((prev) => {
        if (
          prev.isKeyboardOpen === next.isKeyboardOpen &&
          prev.upperTranslateY === next.upperTranslateY &&
          prev.keypadTranslateY === next.keypadTranslateY &&
          prev.upperBottomClearance === next.upperBottomClearance &&
          prev.collapseKeypad === next.collapseKeypad
        ) {
          return prev;
        }
        return next;
      });
    };

    const syncLayout = () => {
      const kp = keypadRef.current;
      if (kp && kp.offsetHeight > 0) {
        keypadHeightRef.current = kp.offsetHeight;
      }

      const innerH = window.innerHeight;
      if (!isTextFocusedRef.current || innerH > baselineHeightRef.current) {
        baselineHeightRef.current = Math.max(innerH, window.visualViewport?.height ?? 0);
      }

      if (!isTextFocusedRef.current) {
        commitLayout(RESTING_LAYOUT);
        return;
      }

      const vv = window.visualViewport;
      const vvHeight = vv ? vv.height : innerH;
      const vvOffsetTop = vv ? vv.offsetTop : 0;

      const layoutShrink = Math.max(0, baselineHeightRef.current - innerH);
      const visualShrink = Math.max(0, innerH - vvHeight);

      if (
        layoutShrink > KEYBOARD_HEIGHT_THRESHOLD_PX &&
        visualShrink <= KEYBOARD_HEIGHT_THRESHOLD_PX
      ) {
        commitLayout({
          isKeyboardOpen: true,
          upperTranslateY: 0,
          keypadTranslateY: 0,
          upperBottomClearance: 0,
          collapseKeypad: true,
        });
        return;
      }

      if (visualShrink > KEYBOARD_HEIGHT_THRESHOLD_PX) {
        // Compensate visualViewport pan so the keypad stays stationary behind the OS keyboard,
        // while lifting only the upper panel by the excess keyboard height above the keypad.
        // On iOS 26+, the floating Liquid Glass form accessory capsule overlays the bottom of
        // visualViewport without reducing its height, so reserve bottom clearance inside the upper panel.
        const liftPx = Math.max(0, visualShrink - keypadHeightRef.current);
        commitLayout({
          isKeyboardOpen: true,
          upperTranslateY: Math.round(vvOffsetTop - liftPx),
          keypadTranslateY: Math.round(vvOffsetTop),
          upperBottomClearance: isIosWebKit() ? IOS_ACCESSORY_CLEARANCE_PX : 0,
          collapseKeypad: false,
        });
        return;
      }

      commitLayout(RESTING_LAYOUT);
    };

    let blurFrameId: number | null = null;

    const handleFocusIn = (e: FocusEvent) => {
      if (!isTextEditableElement(e.target)) return;
      if (blurFrameId !== null) {
        cancelAnimationFrame(blurFrameId);
        blurFrameId = null;
      }
      if (!isTextFocusedRef.current) {
        baselineHeightRef.current = Math.max(baselineHeightRef.current, readViewportHeight());
      }
      isTextFocusedRef.current = true;
      syncLayout();
    };

    const handleFocusOut = () => {
      if (blurFrameId !== null) {
        cancelAnimationFrame(blurFrameId);
      }
      blurFrameId = requestAnimationFrame(() => {
        blurFrameId = null;
        const active = document.activeElement;
        const stillInside = Boolean(
          sheetEl.contains(active) && isTextEditableElement(active)
        );
        if (!stillInside) {
          isTextFocusedRef.current = false;
          syncLayout();
        }
      });
    };

    sheetEl.addEventListener('focusin', handleFocusIn);
    sheetEl.addEventListener('focusout', handleFocusOut);
    window.addEventListener('resize', syncLayout);
    window.visualViewport?.addEventListener('resize', syncLayout);
    window.visualViewport?.addEventListener('scroll', syncLayout);

    return () => {
      if (blurFrameId !== null) {
        cancelAnimationFrame(blurFrameId);
      }
      sheetEl.removeEventListener('focusin', handleFocusIn);
      sheetEl.removeEventListener('focusout', handleFocusOut);
      window.removeEventListener('resize', syncLayout);
      window.visualViewport?.removeEventListener('resize', syncLayout);
      window.visualViewport?.removeEventListener('scroll', syncLayout);
    };
  }, [enabled, sheetRef, keypadRef]);

  return layout;
}
