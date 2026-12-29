import React, { useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { CaretLeftIcon as ChevronLeft } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';
import { SubPageContext, useAppShellPortal, useSubPage } from './SubPageContext';
import { PaperButton } from '../ui/PaperButton';
import { useEdgeSwipeGesture } from '../../hooks/useEdgeSwipeGesture';
import { useOverlayStore } from '../../stores/useOverlayStore';

export const SubPageBackButton: React.FC<{ label?: string }> = ({ label = '返回' }) => {
  const subPage = useSubPage();
  return (
    <PaperButton
      variant="nav"
      size="flush"
      leftIcon={<ChevronLeft className="-ml-1 size-4.5 stroke-2" />}
      onClick={() => subPage?.requestClose()}
    >
      {label}
    </PaperButton>
  );
};

export interface SubPageShellProps {
  isOpen: boolean;
  onClose: () => void;
  header: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  edgeThreshold?: number;
  dismissThreshold?: number;
}

export const SubPageShell: React.FC<SubPageShellProps> = ({
  isOpen,
  onClose,
  header,
  children,
  className,
  edgeThreshold = 36,
  dismissThreshold = 80,
}) => {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const lastHeaderTapRef = useRef(0);
  const portalContainer = useAppShellPortal();
  const { containerRef, shadowRef, shouldRender, requestClose } = useEdgeSwipeGesture({
    isOpen,
    onClose,
    edgeThreshold,
    dismissThreshold,
  });

  useEffect(() => {
    if (!isOpen) return;
    useOverlayStore.getState().incrementSubPage();
    return () => {
      useOverlayStore.getState().decrementSubPage();
    };
  }, [isOpen]);

  const scrollToTop = useCallback(() => {
    contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const contextValue = useMemo(
    () => ({ requestClose, scrollToTop }),
    [requestClose, scrollToTop]
  );

  if (!shouldRender) return null;

  const handleHeaderDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select')) return;
    scrollToTop();
  };

  const handleHeaderTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select')) return;
    const now = performance.now();
    if (now - lastHeaderTapRef.current < 300) {
      scrollToTop();
      lastHeaderTapRef.current = 0;
    } else {
      lastHeaderTapRef.current = now;
    }
  };

  const content = (
    <SubPageContext.Provider value={contextValue}>
      <div
        ref={containerRef}
        data-subpage="true"
        onAnimationEnd={(e) => {
          if (e.animationName === 'subpageSlideIn' && containerRef.current) {
            containerRef.current.classList.remove('subpage-slide-in');
            containerRef.current.style.transform = 'none';
            containerRef.current.style.willChange = '';
          }
        }}
        className={cn(
          'subpage-slide-in absolute inset-0 z-40 flex touch-pan-y flex-col overflow-visible',
          className
        )}
      >
        <div
          ref={shadowRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -left-7 z-0 w-7 bg-gradient-to-l from-black/14 to-transparent opacity-100 will-change-[opacity]"
        />
        <div className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-(--paper-base) [contain:layout_paint]">
          <div className="grid-layer grid-layer-contained inset-0 z-0" aria-hidden="true" />
          {header && (
            <div
              className="relative z-1 shrink-0 select-none"
              onDoubleClick={handleHeaderDoubleClick}
              onTouchEnd={handleHeaderTouchEnd}
            >
              {header}
            </div>
          )}
          <div
            ref={contentRef}
            className="relative z-1 min-h-0 w-full flex-1 overflow-y-auto overscroll-contain"
          >
            {children}
          </div>
        </div>
      </div>
    </SubPageContext.Provider>
  );

  return portalContainer ? createPortal(content, portalContainer) : content;
};

export default SubPageShell;
