import { create } from 'zustand';
import { core } from '../core';
import { getScopedStorageKey } from '../core/db/schema';
import type { StoredEntity } from '../types/adapter';

export interface AppPreferencesSetting extends StoredEntity {
  id: 'app_preferences';
  majorThresholdYuan: number;
  isReimbursementEnabled?: boolean;
  isAmortizationEnabled?: boolean;
  isBudgetEnabled?: boolean;
  monthlyBudgetCents?: number | null;
  monthlyBudgetOverrides?: Record<string, number>;
}

const PREFS_STORAGE_KEY = 'hamsterstash_prefs_v1';
const DEFAULT_MAJOR_THRESHOLD_YUAN = 200;
const YEAR_MONTH_RE = /^\d{4}-\d{2}$/;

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

const sanitizeMonthlyBudgetOverrides = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, number> = {};
  for (const [ym, raw] of Object.entries(value as Record<string, unknown>)) {
    const clean = sanitizeOptionalCents(raw);
    if (YEAR_MONTH_RE.test(ym) && clean !== null) {
      result[ym] = clean;
    }
  }
  return result;
};

export function resolveMonthlyBudget(
  monthlyBudgetCents: number | null,
  monthlyBudgetOverrides: Record<string, number>,
  month: string
): number | null {
  const override = monthlyBudgetOverrides[month];
  if (typeof override === 'number' && override > 0) {
    return override;
  }
  return typeof monthlyBudgetCents === 'number' && monthlyBudgetCents > 0
    ? monthlyBudgetCents
    : null;
}

interface PreferencesPayload {
  majorThresholdYuan: number;
  isReimbursementEnabled: boolean;
  isAmortizationEnabled: boolean;
  isBudgetEnabled: boolean;
  monthlyBudgetCents: number | null;
  monthlyBudgetOverrides: Record<string, number>;
}

const DEFAULT_PREFERENCES: PreferencesPayload = {
  majorThresholdYuan: DEFAULT_MAJOR_THRESHOLD_YUAN,
  isReimbursementEnabled: true,
  isAmortizationEnabled: true,
  isBudgetEnabled: false,
  monthlyBudgetCents: null,
  monthlyBudgetOverrides: {},
};

const getInitialPreferences = (): PreferencesPayload => {
  let majorThresholdYuan = DEFAULT_PREFERENCES.majorThresholdYuan;
  let isReimbursementEnabled = DEFAULT_PREFERENCES.isReimbursementEnabled;
  let isAmortizationEnabled = DEFAULT_PREFERENCES.isAmortizationEnabled;
  let isBudgetEnabled = DEFAULT_PREFERENCES.isBudgetEnabled;
  let monthlyBudgetCents: number | null = DEFAULT_PREFERENCES.monthlyBudgetCents;
  let monthlyBudgetOverrides: Record<string, number> = {};
  try {
    const raw = localStorage.getItem(getScopedStorageKey(PREFS_STORAGE_KEY));
    if (raw) {
      const parsed = JSON.parse(raw) as {
        majorThresholdYuan?: unknown;
        isReimbursementEnabled?: unknown;
        isAmortizationEnabled?: unknown;
        isBudgetEnabled?: unknown;
        monthlyBudgetCents?: unknown;
        monthlyBudgetOverrides?: unknown;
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
      if (parsed.monthlyBudgetOverrides !== undefined) {
        monthlyBudgetOverrides = sanitizeMonthlyBudgetOverrides(parsed.monthlyBudgetOverrides);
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
    monthlyBudgetOverrides,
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
    localStorage.setItem(getScopedStorageKey(PREFS_STORAGE_KEY), JSON.stringify(prefs));
  } catch {
    void 0;
  }
};

export interface SaveBudgetConfigInput {
  scope: 'default' | 'month';
  month: string;
  amountCents: number | null;
}

interface PreferenceState {
  majorThresholdYuan: number;
  isReimbursementEnabled: boolean;
  isAmortizationEnabled: boolean;
  isBudgetEnabled: boolean;
  monthlyBudgetCents: number | null;
  monthlyBudgetOverrides: Record<string, number>;
  setMajorThresholdYuan: (yuan: number) => void;
  setReimbursementEnabled: (enabled: boolean) => void;
  setAmortizationEnabled: (enabled: boolean) => void;
  setBudgetEnabled: (enabled: boolean) => void;
  saveBudgetConfig: (config: SaveBudgetConfigInput) => void;
  resetPreferences: () => void;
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
      monthlyBudgetOverrides: patch.monthlyBudgetOverrides ?? get().monthlyBudgetOverrides,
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
    monthlyBudgetOverrides: initialPrefs.monthlyBudgetOverrides,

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

    saveBudgetConfig: ({ scope, month, amountCents }) => {
      const cleanCents = sanitizeOptionalCents(amountCents);
      const nextOverrides = { ...get().monthlyBudgetOverrides };

      if (scope === 'default') {
        if (YEAR_MONTH_RE.test(month)) {
          delete nextOverrides[month];
        }
        commitPatch({
          monthlyBudgetCents: cleanCents,
          monthlyBudgetOverrides: nextOverrides,
        });
        return;
      }

      if (!YEAR_MONTH_RE.test(month)) return;

      if (cleanCents !== null) {
        nextOverrides[month] = cleanCents;
      } else {
        delete nextOverrides[month];
      }
      commitPatch({ monthlyBudgetOverrides: nextOverrides });
    },

    resetPreferences: () => {
      const defaults: PreferencesPayload = {
        ...DEFAULT_PREFERENCES,
        monthlyBudgetOverrides: {},
      };
      writeLocalPreferences(defaults);
      set(defaults);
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
            monthlyBudgetOverrides:
              record.monthlyBudgetOverrides !== undefined
                ? sanitizeMonthlyBudgetOverrides(record.monthlyBudgetOverrides)
                : get().monthlyBudgetOverrides,
          };
          const cur = get();
          const curOverrides = cur.monthlyBudgetOverrides;
          const nextOverrides = updated.monthlyBudgetOverrides;
          const curKeys = Object.keys(curOverrides);
          const nextKeys = Object.keys(nextOverrides);
          const overridesEqual =
            curKeys.length === nextKeys.length &&
            nextKeys.every((k) => curOverrides[k] === nextOverrides[k]);
          if (
            cur.majorThresholdYuan === updated.majorThresholdYuan &&
            cur.isReimbursementEnabled === updated.isReimbursementEnabled &&
            cur.isAmortizationEnabled === updated.isAmortizationEnabled &&
            cur.isBudgetEnabled === updated.isBudgetEnabled &&
            cur.monthlyBudgetCents === updated.monthlyBudgetCents &&
            overridesEqual
          ) {
            return;
          }
          writeLocalPreferences(updated);
          set(updated);
        }
      } catch {
        void 0;
      }
    },
  };
});
