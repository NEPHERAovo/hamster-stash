import { createContext, useContext } from 'react';

export interface SubPageContextValue {
  requestClose: () => void;
  scrollToTop?: () => void;
}

export const SubPageContext = createContext<SubPageContextValue | null>(null);

export const AppShellPortalContext = createContext<HTMLElement | null>(null);

export function useSubPage() {
  return useContext(SubPageContext);
}

export function useAppShellPortal() {
  return useContext(AppShellPortalContext);
}
