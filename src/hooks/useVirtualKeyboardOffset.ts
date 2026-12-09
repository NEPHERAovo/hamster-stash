import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import { shouldUseIosSwitchOverlay } from '../utils/haptics';

const KEYBOARD_HEIGHT_THRESHOLD_PX = 100;
const IOS_ACCESSORY_CLEARANCE_PX = 80;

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
}

export interface VirtualKeyboardLayout {
  isKeyboardOpen: boolean;
  upperBottomPadding: number;
  collapseKeypad: boolean;
}

const RESTING_LAYOUT: VirtualKeyboardLayout = {
  isKeyboardOpen: false,
  upperBottomPadding: 0,
  collapseKeypad: false,
};

export function useVirtualKeyboardOffset({
  enabled,
  overlayRef,
  sheetRef,
}: UseVirtualKeyboardOffsetOptions): VirtualKeyboardLayout {
  const [layout, setLayout] = useState<VirtualKeyboardLayout>(RESTING_LAYOUT);
  const isTextFocusedRef = useRef(false);
  const sawKeyboardShrinkRef = useRef(false);
  const isComposingRef = useRef(false);
  const baselineOverlayHeightRef = useRef(0);
  const baselineViewportHeightRef = useRef(0);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      isTextFocusedRef.current = false;
      sawKeyboardShrinkRef.current = false;
      isComposingRef.current = false;
      setLayout(RESTING_LAYOUT);
      return;
    }

    const sheetEl = sheetRef.current;
    if (!sheetEl) return;
    const isIos = shouldUseIosSwitchOverlay();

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

    const commitLayout = (next: VirtualKeyboardLayout) => {
      setLayout((prev) => {
        if (
          prev.isKeyboardOpen === next.isKeyboardOpen &&
          prev.upperBottomPadding === next.upperBottomPadding &&
          prev.collapseKeypad === next.collapseKeypad
        ) {
          return prev;
        }
        return next;
      });
    };

    const resyncIosCaret = () => {
      if (!isIos || !isTextFocusedRef.current || isComposingRef.current) return;
      const scrollingEl = document.scrollingElement;
      if (scrollingEl && scrollingEl.scrollTop !== 0) {
        scrollingEl.scrollTop = 0;
      }
      const active = document.activeElement;
      if (
        !active ||
        !sheetEl.contains(active) ||
        !(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)
      ) {
        return;
      }
      const prevScrollLeft = active.scrollLeft;
      active.scrollLeft = prevScrollLeft;
      const end = active.selectionEnd;
      if (end !== null && active.selectionStart === end && typeof active.setSelectionRange === 'function') {
        try {
          active.setSelectionRange(end, end);
        } catch {
          void 0;
        }
      }
    };

    const syncLayout = () => {
      const overlayH = readOverlayHeight();
      const innerH = window.innerHeight;
      const vv = window.visualViewport;
      const vvHeight = vv ? vv.height : innerH;

      if (!isTextFocusedRef.current) {
        sawKeyboardShrinkRef.current = false;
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
      const totalKeyboardHeight = Math.max(0, baselineViewportHeightRef.current - vvHeight);
      const isKeyboardPhysicallyOpen =
        overlayShrink > KEYBOARD_HEIGHT_THRESHOLD_PX ||
        totalKeyboardHeight > KEYBOARD_HEIGHT_THRESHOLD_PX;

      if (isKeyboardPhysicallyOpen) {
        sawKeyboardShrinkRef.current = true;
        // Collapsing the keypad lets both iOS and Android anchor the upper sheet flush above the OS keyboard;
        // only iOS needs fixed clearance for its floating form accessory capsule.
        commitLayout({
          isKeyboardOpen: true,
          upperBottomPadding: isIos ? IOS_ACCESSORY_CLEARANCE_PX : 0,
          collapseKeypad: true,
        });
        if (isIos) {
          requestAnimationFrame(resyncIosCaret);
        }
        return;
      }

      if (isIos && !sawKeyboardShrinkRef.current) {
        // Pre-collapse the keypad synchronously on iOS focusin before the keyboard slides up
        // so the input does not shift underneath WebKit's already-painted native caret.
        commitLayout({
          isKeyboardOpen: true,
          upperBottomPadding: IOS_ACCESSORY_CLEARANCE_PX,
          collapseKeypad: true,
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

    const handleCompositionStart = () => {
      isComposingRef.current = true;
    };

    const handleCompositionEnd = () => {
      isComposingRef.current = false;
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isTextEditableElement(e.target)) return;
      if (blurFrameId !== null) {
        cancelAnimationFrame(blurFrameId);
        blurFrameId = null;
      }
      if (!isTextFocusedRef.current) {
        sawKeyboardShrinkRef.current = false;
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
          sawKeyboardShrinkRef.current = false;
          isComposingRef.current = false;
          syncLayout();
        }
      });
    };

    const handleViewportScroll = () => {
      if (isIos && isTextFocusedRef.current) {
        requestAnimationFrame(resyncIosCaret);
      }
    };

    sheetEl.addEventListener('focusin', handleFocusIn);
    sheetEl.addEventListener('focusout', handleFocusOut);
    sheetEl.addEventListener('compositionstart', handleCompositionStart);
    sheetEl.addEventListener('compositionend', handleCompositionEnd);
    window.addEventListener('resize', syncLayout);
    window.visualViewport?.addEventListener('resize', syncLayout);
    window.visualViewport?.addEventListener('scroll', handleViewportScroll);

    return () => {
      clearFocusSyncTimers();
      if (blurFrameId !== null) {
        cancelAnimationFrame(blurFrameId);
      }
      sheetEl.removeEventListener('focusin', handleFocusIn);
      sheetEl.removeEventListener('focusout', handleFocusOut);
      sheetEl.removeEventListener('compositionstart', handleCompositionStart);
      sheetEl.removeEventListener('compositionend', handleCompositionEnd);
      window.removeEventListener('resize', syncLayout);
      window.visualViewport?.removeEventListener('resize', syncLayout);
      window.visualViewport?.removeEventListener('scroll', handleViewportScroll);
    };
  }, [enabled, overlayRef, sheetRef]);

  return layout;
}
