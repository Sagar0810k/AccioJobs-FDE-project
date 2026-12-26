import type { Language } from "../agent/language";

export type BrandConfig = {
  /** Brand display name, shown in UI */
  name: string;
  /** Default language for customer chat */
  defaultLanguage: Language;
  /** Fallback language when customer language is unknown */
  fallbackLanguage: Language;
  /** Allowed actions for this brand (subset of all agent actions) */
  allowedActions: ("reattempt" | "address_update" | "prepaid_switch" | "rto" | "opt_out" | "handoff")[];
  /** Brand tone/voice configuration */
  tone: {
    /** Formal or informal address form */
    addressForm: "formal" | "informal";
    /** Allowed confirmations style */
    confirmationStyle: "explicit" | "implicit";
    /** Whether to use brand name in messages */
    mentionBrand: boolean;
  };
  /** Custom template overrides (key: templateKey, value: custom string) */
  templateOverrides: Record<string, string>;
  /** Restricted words/phrases that must never appear in LLM output */
  restrictedWords: string[];
  /** Cost per rescued shipment in local currency */
  costPerRescue: number;
  /** Brand-specific date formatting preferences */
  dateFormat: "en-IN" | "hi-IN" | "ta-IN" | "en-US";
  /** Brand-specific number formatting */
  numberFormat: "en-IN" | "en-US";
};

/** Default brand config (Dellivery pilot) */
export const DEFAULT_BRAND_CONFIG: BrandConfig = {
  name: "Dellivery",
  defaultLanguage: "en",
  fallbackLanguage: "en",
  allowedActions: [
    "reattempt",
    "address_update",
    "prepaid_switch",
    "rto",
    "opt_out",
    "handoff",
  ],
  tone: {
    addressForm: "informal",
    confirmationStyle: "explicit",
    mentionBrand: true,
  },
  templateOverrides: {},
  restrictedWords: [
    "refund",
    "discount",
    "free delivery",
    "exact time",
    "guarantee",
  ],
  costPerRescue: 150, // ₹150 per RTO avoided / reattempt scheduled
  dateFormat: "en-IN",
  numberFormat: "en-IN",
};

/** Load brand config by brandId from DB/env, falls back to DEFAULT_BRAND_CONFIG */
export function getBrandConfig(
  brandId?: string,
  db?: any, // Would be Pool in production
): BrandConfig {
  // In pilot, always return default config
  // In production, this would look up brandId from DB/env
  return DEFAULT_BRAND_CONFIG;
};

/** Get brand config with overrides */
export function getBrandConfigWithOverrides(
  brandId?: string,
  overrides?: Partial<BrandConfig>,
): BrandConfig {
  const base = getBrandConfig(brandId);
  return {
    ...base,
    ...overrides,
    templateOverrides: {
      ...base.templateOverrides,
      ...(overrides?.templateOverrides ?? {}),
    },
  };
}

/** Get brand config for UI configuration form */
export interface BrandConfigForm {
  name: string;
  defaultLanguage: Language;
  fallbackLanguage: Language;
  allowedActions: ("reattempt" | "address_update" | "prepaid_switch" | "rto" | "opt_out" | "handoff")[];
  tone: {
    addressForm: "formal" | "informal";
    confirmationStyle: "explicit" | "implicit";
    mentionBrand: boolean;
  };
  templateOverrides: Record<string, string>;
  restrictedWords: string[];
  costPerRescue: number;
  dateFormat: "en-IN" | "hi-IN" | "ta-IN" | "en-US";
  numberFormat: "en-IN" | "en-US";
}

/** Convert BrandConfig to BrandConfigForm for UI */
export function brandConfigToForm(cfg: BrandConfig): BrandConfigForm {
  return {
    name: cfg.name,
    defaultLanguage: cfg.defaultLanguage,
    fallbackLanguage: cfg.fallbackLanguage,
    allowedActions: cfg.allowedActions,
    tone: cfg.tone,
    templateOverrides: cfg.templateOverrides,
    restrictedWords: cfg.restrictedWords,
    costPerRescue: cfg.costPerRescue,
    dateFormat: cfg.dateFormat,
    numberFormat: cfg.numberFormat,
  };
}