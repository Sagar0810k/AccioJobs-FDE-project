export type NdrStatus = "open" | "closed";

export type ReattemptSlot = "morning" | "afternoon" | "evening";

export type TmsRateLimiter = {
  take: (tenantKey: string) => Promise<number> | number; // 0 = go, ms to wait
};

export type TmsClientOptions = {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  maxRetries?: number; // total tries = 1 + maxRetries
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number; // 0..1
  limiter?: TmsRateLimiter;
  /** Explicit tenant id for rate limiting. Preferred over deriving from apiKey. */
  tenantId?: string;
  /** Alias for tenantId. If unset, a sha256 hash of apiKey is used (never the raw key). */
  tenantKey?: string;
};

export type ListNdrsParams = {
  status?: NdrStatus;
  page?: number;
  perPage?: number;
  awb?: string;
};

export type ReattemptBody = {
  awb: string;
  date: string;
  slot: ReattemptSlot;
  note?: string;
  idempotencyKey: string;
};

export type AddressBody = {
  awb: string;
  line1: string;
  landmark: string;
  city: string;
  pincode: string;
  idempotencyKey: string;
};

export type PaymentModeBody = {
  awb: string;
  mode: "prepaid";
  idempotencyKey: string;
};

export type RtoBody = {
  awb: string;
  reason: string;
  idempotencyKey: string;
};

export type OptOutBody = {
  awb: string;
  idempotencyKey: string;
};
