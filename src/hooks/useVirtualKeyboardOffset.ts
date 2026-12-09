import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import { isIosWebKit } from '../utils/haptics';

const KEYBOARD_HEIGHT_THRESHOLD_PX = 100;
const IOS_ACCESSORY_CLEARANCE_PX = 64;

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
  overlayRef: React.RefObject<HTMLElement | null>;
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
  overlayRef,
  sheetRef,
  keypadRef,
}: UseVirtualKeyboardOffsetOptions): VirtualKeyboardLayout {
  const [layout, setLayout] = useState<VirtualKeyboardLayout>(RESTING_LAYOUT);
  const isTextFocusedRef = useRef(false);
  const baselineOverlayHeightRef = useRef(0);
  const baselineViewportHeightRef = useRef(0);
  const keypadHeightRef = useRef(0);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      isTextFocusedRef.current = false;
      setLayout(RESTING_LAYOUT);
      return;
    }

    const sheetEl = sheetRef.current;
    if (!sheetEl) return;

    const readOverlayHeight = () => {
      const h = overlayRef.current?.clientHeight ?? 0;
      return h > 0 ? h : window.innerHeight;
    };

    const readViewportHeight = () =>
      Math.max(window.innerHeight, window.visualViewport?.height ?? 0);

    baselineOverlayHeightRef.current = readOverlayHeight();
    baselineViewportHeightRef.current = Math.max(
      baselineOverlayHeightRef.current,
      readViewportHeight()
    );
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

      const overlayH = readOverlayHeight();
      const innerH = window.innerHeight;
      const vv = window.visualViewport;
      const vvHeight = vv ? vv.height : innerH;
      const vvOffsetTop = vv ? vv.offsetTop : 0;

      if (!isTextFocusedRef.current) {
        baselineOverlayHeightRef.current = overlayH;
        baselineViewportHeightRef.current = Math.max(overlayH, innerH, vvHeight);
        commitLayout(RESTING_LAYOUT);
        return;
      }

      if (overlayH > baselineOverlayHeightRef.current) {
        baselineOverlayHeightRef.current = overlayH;
      }
      const maxCurrentHeight = Math.max(overlayH, innerH, vvHeight);
      if (maxCurrentHeight > baselineViewportHeightRef.current) {
        baselineViewportHeightRef.current = maxCurrentHeight;
      }

      const overlayShrink = Math.max(0, baselineOverlayHeightRef.current - overlayH);
      const visualShrinkFromOverlay = Math.max(0, overlayH - vvHeight);
      const totalKeyboardHeight = Math.max(0, baselineViewportHeightRef.current - vvHeight);
      const iosClearance = isIosWebKit() ? IOS_ACCESSORY_CLEARANCE_PX : 0;

      if (
        overlayShrink > KEYBOARD_HEIGHT_THRESHOLD_PX &&
        visualShrinkFromOverlay <= KEYBOARD_HEIGHT_THRESHOLD_PX
      ) {
        commitLayout({
          isKeyboardOpen: true,
          upperTranslateY: 0,
          keypadTranslateY: 0,
          upperBottomClearance: iosClearance,
          collapseKeypad: true,
        });
        return;
      }

      if (totalKeyboardHeight > KEYBOARD_HEIGHT_THRESHOLD_PX) {
        // Compute lift against the actual fixed overlay height (not window.innerHeight) so browser
        // chrome height differences never under-lift on iOS Safari or leave empty gaps on Android.
        const upperRestingBottom = Math.max(0, overlayH - keypadHeightRef.current);
        const liftPx = Math.max(0, upperRestingBottom - vvHeight);
        commitLayout({
          isKeyboardOpen: true,
          upperTranslateY: Math.round(vvOffsetTop - liftPx),
          keypadTranslateY: Math.round(vvOffsetTop),
          upperBottomClearance: iosClearance,
          collapseKeypad: false,
        });
        return;
      }

      commitLayout(RESTING_LAYOUT);
    };

    let blurFrameId: number | null = null;
    const focusSyncTimers: number[] = [];

    const clearFocusSyncTimers = () => {
      while (focusSyncTimers.length > 0) {
        const id = focusSyncTimers.pop();
        if (id !== undefined) {
          window.clearTimeout(id);
        }
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isTextEditableElement(e.target)) return;
      if (blurFrameId !== null) {
        cancelAnimationFrame(blurFrameId);
        blurFrameId = null;
      }
      if (!isTextFocusedRef.current) {
        const overlayH = readOverlayHeight();
        baselineOverlayHeightRef.current = Math.max(baselineOverlayHeightRef.current, overlayH);
        baselineViewportHeightRef.current = Math.max(
          baselineViewportHeightRef.current,
          overlayH,
          readViewportHeight()
        );
      }
      isTextFocusedRef.current = true;
      syncLayout();
      clearFocusSyncTimers();
      focusSyncTimers.push(window.setTimeout(syncLayout, 150));
      focusSyncTimers.push(window.setTimeout(syncLayout, 350));
    };

    const handleFocusOut = () => {
      clearFocusSyncTimers();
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
      clearFocusSyncTimers();
      if (blurFrameId !== null) {
        cancelAnimationFrame(blurFrameId);
      }
      sheetEl.removeEventListener('focusin', handleFocusIn);
      sheetEl.removeEventListener('focusout', handleFocusOut);
      window.removeEventListener('resize', syncLayout);
      window.visualViewport?.removeEventListener('resize', syncLayout);
      window.visualViewport?.removeEventListener('scroll', syncLayout);
    };
  }, [enabled, overlayRef, sheetRef, keypadRef]);

  return layout;
}
