import { create } from 'zustand';
import { core } from '../core';
import type { StoredEntity } from '../types/adapter';

export interface AppPreferencesSetting extends StoredEntity {
  id: 'app_preferences';
  majorThresholdYuan: number;
  isReimbursementEnabled?: boolean;
  isAmortizationEnabled?: boolean;
  isBudgetEnabled?: boolean;
  monthlyBudgetCents?: number | null;
  categoryBudgetsCents?: Record<string, number>;
}

const PREFS_STORAGE_KEY = 'hamsterstash_prefs_v1';
const DEFAULT_MAJOR_THRESHOLD_YUAN = 200;

const sanitizeThreshold = (value: unknown): number => {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 1) return DEFAULT_MAJOR_THRESHOLD_YUAN;
  return Math.round(num);
};

const sanitizeOptionalCents = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num);
};

const sanitizeCategoryBudgets = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, number> = {};
  for (const [catId, raw] of Object.entries(value as Record<string, unknown>)) {
    const clean = sanitizeOptionalCents(raw);
    if (catId && clean !== null) {
      result[catId] = clean;
    }
  }
  return result;
};

interface PreferencesPayload {
  majorThresholdYuan: number;
  isReimbursementEnabled: boolean;
  isAmortizationEnabled: boolean;
  isBudgetEnabled: boolean;
  monthlyBudgetCents: number | null;
  categoryBudgetsCents: Record<string, number>;
}

const getInitialPreferences = (): PreferencesPayload => {
  let majorThresholdYuan = DEFAULT_MAJOR_THRESHOLD_YUAN;
  let isReimbursementEnabled = true;
  let isAmortizationEnabled = true;
  let isBudgetEnabled = false;
  let monthlyBudgetCents: number | null = null;
  let categoryBudgetsCents: Record<string, number> = {};
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        majorThresholdYuan?: unknown;
        isReimbursementEnabled?: unknown;
        isAmortizationEnabled?: unknown;
        isBudgetEnabled?: unknown;
        monthlyBudgetCents?: unknown;
        categoryBudgetsCents?: unknown;
      };
      if (parsed.majorThresholdYuan !== undefined) {
        majorThresholdYuan = sanitizeThreshold(parsed.majorThresholdYuan);
      }
      if (typeof parsed.isReimbursementEnabled === 'boolean') {
        isReimbursementEnabled = parsed.isReimbursementEnabled;
      }
      if (typeof parsed.isAmortizationEnabled === 'boolean') {
        isAmortizationEnabled = parsed.isAmortizationEnabled;
      }
      if (typeof parsed.isBudgetEnabled === 'boolean') {
        isBudgetEnabled = parsed.isBudgetEnabled;
      }
      if (parsed.monthlyBudgetCents !== undefined) {
        monthlyBudgetCents = sanitizeOptionalCents(parsed.monthlyBudgetCents);
      }
      if (parsed.categoryBudgetsCents !== undefined) {
        categoryBudgetsCents = sanitizeCategoryBudgets(parsed.categoryBudgetsCents);
      }
    }
  } catch {
    void 0;
  }
  return {
    majorThresholdYuan,
    isReimbursementEnabled,
    isAmortizationEnabled,
    isBudgetEnabled,
    monthlyBudgetCents,
    categoryBudgetsCents,
  };
};

const persistPreferencesToDB = async (prefs: PreferencesPayload) => {
  try {
    await core.init();
    await core.settingsService.saveSetting<AppPreferencesSetting>('app_preferences', prefs);
  } catch {
    void 0;
  }
};

const writeLocalPreferences = (prefs: PreferencesPayload) => {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    void 0;
  }
};

interface PreferenceState {
  majorThresholdYuan: number;
  isReimbursementEnabled: boolean;
  isAmortizationEnabled: boolean;
  isBudgetEnabled: boolean;
  monthlyBudgetCents: number | null;
  categoryBudgetsCents: Record<string, number>;
  setMajorThresholdYuan: (yuan: number) => void;
  setReimbursementEnabled: (enabled: boolean) => void;
  setAmortizationEnabled: (enabled: boolean) => void;
  setBudgetEnabled: (enabled: boolean) => void;
  saveBudgetConfig: (config: {
    monthlyBudgetCents: number | null;
    categoryBudgetsCents: Record<string, number>;
  }) => void;
  loadPreferencesFromDB: () => Promise<void>;
}

const initialPrefs = getInitialPreferences();

export const usePreferenceStore = create<PreferenceState>((set, get) => {
  const commitPatch = (patch: Partial<PreferencesPayload>) => {
    const updated: PreferencesPayload = {
      majorThresholdYuan: patch.majorThresholdYuan ?? get().majorThresholdYuan,
      isReimbursementEnabled: patch.isReimbursementEnabled ?? get().isReimbursementEnabled,
      isAmortizationEnabled: patch.isAmortizationEnabled ?? get().isAmortizationEnabled,
      isBudgetEnabled: patch.isBudgetEnabled ?? get().isBudgetEnabled,
      monthlyBudgetCents:
        'monthlyBudgetCents' in patch ? (patch.monthlyBudgetCents ?? null) : get().monthlyBudgetCents,
      categoryBudgetsCents: patch.categoryBudgetsCents ?? get().categoryBudgetsCents,
    };
    writeLocalPreferences(updated);
    set(updated);
    void persistPreferencesToDB(updated);
  };

  return {
    majorThresholdYuan: initialPrefs.majorThresholdYuan,
    isReimbursementEnabled: initialPrefs.isReimbursementEnabled,
    isAmortizationEnabled: initialPrefs.isAmortizationEnabled,
    isBudgetEnabled: initialPrefs.isBudgetEnabled,
    monthlyBudgetCents: initialPrefs.monthlyBudgetCents,
    categoryBudgetsCents: initialPrefs.categoryBudgetsCents,

    setMajorThresholdYuan: (yuan: number) => {
      commitPatch({ majorThresholdYuan: sanitizeThreshold(yuan) });
    },

    setReimbursementEnabled: (enabled: boolean) => {
      commitPatch({ isReimbursementEnabled: enabled });
    },

    setAmortizationEnabled: (enabled: boolean) => {
      commitPatch({ isAmortizationEnabled: enabled });
    },

    setBudgetEnabled: (enabled: boolean) => {
      commitPatch({ isBudgetEnabled: enabled });
    },

    saveBudgetConfig: ({ monthlyBudgetCents, categoryBudgetsCents }) => {
      commitPatch({
        monthlyBudgetCents: sanitizeOptionalCents(monthlyBudgetCents),
        categoryBudgetsCents: sanitizeCategoryBudgets(categoryBudgetsCents),
      });
    },

    loadPreferencesFromDB: async () => {
      try {
        await core.init();
        const record = await core.settingsService.getSetting<AppPreferencesSetting>('app_preferences');
        if (record) {
          const updated: PreferencesPayload = {
            majorThresholdYuan:
              record.majorThresholdYuan !== undefined
                ? sanitizeThreshold(record.majorThresholdYuan)
                : get().majorThresholdYuan,
            isReimbursementEnabled:
              typeof record.isReimbursementEnabled === 'boolean'
                ? record.isReimbursementEnabled
                : get().isReimbursementEnabled,
            isAmortizationEnabled:
              typeof record.isAmortizationEnabled === 'boolean'
                ? record.isAmortizationEnabled
                : get().isAmortizationEnabled,
            isBudgetEnabled:
              typeof record.isBudgetEnabled === 'boolean'
                ? record.isBudgetEnabled
                : get().isBudgetEnabled,
            monthlyBudgetCents:
              record.monthlyBudgetCents !== undefined
                ? sanitizeOptionalCents(record.monthlyBudgetCents)
                : get().monthlyBudgetCents,
            categoryBudgetsCents:
              record.categoryBudgetsCents !== undefined
                ? sanitizeCategoryBudgets(record.categoryBudgetsCents)
                : get().categoryBudgetsCents,
          };
          writeLocalPreferences(updated);
          set(updated);
        }
      } catch {
        void 0;
      }
    },
  };
});
