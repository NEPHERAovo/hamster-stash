import { create } from 'zustand';
import { checkIsStandalone } from '../utils/browser';

const INSTALL_WAIT_TIMEOUT_MS = 12000;

async function resolveRegistration(
  current: ServiceWorkerRegistration | null
): Promise<ServiceWorkerRegistration | null> {
  if (current) return current;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ?? null;
  } catch {
    return null;
  }
}

function waitForWorkerInstalled(
  worker: ServiceWorker,
  timeoutMs: number
): Promise<'installed' | 'redundant' | 'timeout'> {
  if (worker.state === 'installed' || worker.state === 'activated') {
    return Promise.resolve('installed');
  }
  if (worker.state === 'redundant') {
    return Promise.resolve('redundant');
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (status: 'installed' | 'redundant' | 'timeout') => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.removeEventListener('statechange', onStateChange);
      resolve(status);
    };
    const onStateChange = () => {
      if (worker.state === 'installed' || worker.state === 'activated') {
        finish('installed');
      } else if (worker.state === 'redundant') {
        finish('redundant');
      }
    };
    const timer = window.setTimeout(() => finish('timeout'), timeoutMs);
    worker.addEventListener('statechange', onStateChange);
  });
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface PwaState {
  needRefresh: boolean;
  dismissed: boolean;
  isChecking: boolean;
  isUpdating: boolean;
  isInstalled: boolean;
  installPrompt: BeforeInstallPromptEvent | null;
  updateHandler: ((reloadPage?: boolean) => Promise<void>) | null;
  registration: ServiceWorkerRegistration | null;
  bindServiceWorker: (
    updateHandler: (reloadPage?: boolean) => Promise<void>,
    registration?: ServiceWorkerRegistration
  ) => void;
  setRegistration: (registration: ServiceWorkerRegistration) => void;
  markNeedRefresh: () => void;
  dismissPrompt: () => void;
  applyUpdate: () => Promise<void>;
  checkForUpdates: () => Promise<'update_available' | 'up_to_date' | 'unsupported'>;
  setInstallPrompt: (event: BeforeInstallPromptEvent | null) => void;
  markInstalled: () => void;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unsupported'>;
  checkIsInstalled: () => boolean;
}

export const usePwaStore = create<PwaState>((set, get) => ({
  needRefresh: false,
  dismissed: false,
  isChecking: false,
  isUpdating: false,
  isInstalled: checkIsStandalone(),
  installPrompt: null,
  updateHandler: null,
  registration: null,

  bindServiceWorker: (updateHandler, registration) => {
    set({
      updateHandler,
      ...(registration ? { registration } : {}),
    });
  },

  setRegistration: (registration) => {
    set({ registration });
  },

  markNeedRefresh: () => {
    set({ needRefresh: true, dismissed: false });
  },

  dismissPrompt: () => {
    set({ dismissed: true });
  },

  applyUpdate: async () => {
    const { updateHandler } = get();
    let { registration } = get();
    set({ isUpdating: true });

    if (!registration) {
      registration = await resolveRegistration(null);
      if (registration) {
        set({ registration });
      }
    }

    if (!registration?.waiting && registration?.installing) {
      const status = await waitForWorkerInstalled(registration.installing, INSTALL_WAIT_TIMEOUT_MS);
      if (status === 'installed') {
        const refreshed = await resolveRegistration(null);
        if (refreshed) {
          registration = refreshed;
          set({ registration });
        }
      }
    }

    if (registration?.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }

    if (updateHandler) {
      try {
        await updateHandler(true);
      } catch {
        void 0;
      }
    }

    window.setTimeout(() => {
      window.location.reload();
    }, 3000);
  },

  checkForUpdates: async () => {
    const { needRefresh } = get();
    if (needRefresh) {
      set({ dismissed: false });
      return 'update_available';
    }

    let registration = await resolveRegistration(get().registration);
    if (!registration) {
      return 'unsupported';
    }
    if (registration !== get().registration) {
      set({ registration });
    }

    set({ isChecking: true });
    try {
      try {
        await registration.update();
      } catch {
        const refreshed = await resolveRegistration(null);
        if (!refreshed) {
          return 'up_to_date';
        }
        registration = refreshed;
        set({ registration });
        await registration.update();
      }

      if (registration.installing) {
        const status = await waitForWorkerInstalled(registration.installing, INSTALL_WAIT_TIMEOUT_MS);
        if (status !== 'installed') {
          return 'up_to_date';
        }
      } else if (!registration.waiting) {
        await new Promise((resolve) => window.setTimeout(resolve, 500));
      }

      if (get().needRefresh || registration.waiting) {
        set({ needRefresh: true, dismissed: false });
        return 'update_available';
      }
      return 'up_to_date';
    } catch {
      return 'up_to_date';
    } finally {
      set({ isChecking: false });
    }
  },

  setInstallPrompt: (event) => {
    set({ installPrompt: event });
  },

  markInstalled: () => {
    set({ isInstalled: true, installPrompt: null });
  },

  promptInstall: async () => {
    const { installPrompt } = get();
    if (!installPrompt) return 'unsupported';
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      set({ installPrompt: null });
      if (choice.outcome === 'accepted') {
        set({ isInstalled: true });
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      set({ installPrompt: null });
      return 'unsupported';
    }
  },

  checkIsInstalled: () => {
    const installed = checkIsStandalone();
    set({ isInstalled: installed });
    return installed;
  },
}));
