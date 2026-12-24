import { createHash } from "node:crypto";
import type {
  AddressBody,
  ListNdrsParams,
  OptOutBody,
  PaymentModeBody,
  ReattemptBody,
  RtoBody,
  TmsClientOptions,
} from "./types";

type RequestOptions = {
  method: "GET" | "POST";
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  idempotencyKey?: string;
};

type TmsError = Error & { status?: number; retryable?: boolean; responseText?: string };

function sleepDefault(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function buildUrl(baseUrl: string, path: string, query?: RequestOptions["query"]) {
  const url = new URL(path, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

function parseRetryAfterMs(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const dateMs = Date.parse(value);
  if (!Number.isNaN(dateMs)) return Math.max(0, dateMs - Date.now());
  return null;
}

function backoffMs(attempt: number, random: () => number) {
  // attempt 0 -> 1000, 1 -> 2000, ...
  const base = 1000 * Math.pow(2, attempt);
  const jitter = Math.floor(random() * base * 0.2); // 0-20% deterministic when random=0
  return base + jitter;
}

async function readResponseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function tenantIdFromApiKey(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex");
}

export function createTmsClient(options: TmsClientOptions) {
  const fetchFn = options.fetch ?? fetch;
  const sleep = options.sleep ?? sleepDefault;
  const random = options.random ?? Math.random;
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRetries = options.maxRetries ?? 4; // 5 tries total
  const tenantKey =
    options.tenantId ?? options.tenantKey ?? tenantIdFromApiKey(options.apiKey);

  async function request<T>(req: RequestOptions): Promise<T> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (options.limiter) {
        // take() only records a token when it returns 0. If rate-limited, wait and retry
        // until a token is actually acquired (never send an unrecorded request).
        let acquired = false;
        for (let waitAttempt = 0; waitAttempt < 50; waitAttempt++) {
          const waitMs = await options.limiter.take(tenantKey);
          if (waitMs <= 0) {
            acquired = true;
            break;
          }
          await sleep(waitMs);
        }
        if (!acquired) {
          const err: TmsError = new Error("TMS rate limiter did not release a token");
          err.retryable = true;
          throw err;
        }
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(buildUrl(options.baseUrl, req.path, req.query), {
          method: req.method,
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            ...(req.body !== undefined ? { "Content-Type": "application/json" } : {}),
            ...(req.idempotencyKey ? { "Idempotency-Key": req.idempotencyKey } : {}),
          },
          body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
          signal: controller.signal,
        });
        clearTimeout(timeout);

        if (res.ok) {
          return (await readResponseBody(res)) as T;
        }

        const responseText = await res.text().catch(() => "");
        const err: TmsError = new Error(`TMS ${req.method} ${req.path} failed with ${res.status}`);
        err.status = res.status;
        err.responseText = responseText;

        if (res.status === 429) {
          err.retryable = true;
          if (attempt === maxRetries) throw err;
          const retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
          await sleep(retryAfterMs ?? backoffMs(attempt, random));
          continue;
        }

        if (res.status >= 500) {
          err.retryable = true;
          if (attempt === maxRetries) throw err;
          await sleep(backoffMs(attempt, random));
          continue;
        }

        // Other 4xx: do not retry.
        err.retryable = false;
        throw err;
      } catch (error) {
        clearTimeout(timeout);
        lastError = error;

        const isAbort = error instanceof Error && error.name === "AbortError";
        const isNetworkLike = error instanceof TypeError || isAbort;
        const tmsErr = error as TmsError;
        const retryable = isNetworkLike || (tmsErr?.retryable === true && (tmsErr.status === 429 || (tmsErr.status ?? 0) >= 500));

        if (!retryable || attempt === maxRetries) {
          if (isAbort) {
            const timeoutErr: TmsError = new Error(`TMS ${req.method} ${req.path} timed out after ${timeoutMs}ms`);
            timeoutErr.retryable = true;
            throw timeoutErr;
          }
          throw error;
        }
        await sleep(backoffMs(attempt, random));
      }
    }

    throw lastError instanceof Error ? lastError : new Error("TMS request failed");
  }

  return {
    listNdrs(params: ListNdrsParams = {}) {
      return request<unknown>({
        method: "GET",
        path: "/v1/ndr",
        query: {
          status: params.status,
          page: params.page,
          per_page: params.perPage,
          awb: params.awb,
        },
      });
    },

    getShipment(awb: string) {
      return request<unknown>({ method: "GET", path: `/v1/shipments/${encodeURIComponent(awb)}` });
    },

    reattempt(input: ReattemptBody) {
      const { awb, idempotencyKey, ...body } = input;
      return request<unknown>({
        method: "POST",
        path: `/v1/shipments/${encodeURIComponent(awb)}/reattempt`,
        body,
        idempotencyKey,
      });
    },

    updateAddress(input: AddressBody) {
      const { awb, idempotencyKey, ...body } = input;
      return request<unknown>({
        method: "POST",
        path: `/v1/shipments/${encodeURIComponent(awb)}/address`,
        body,
        idempotencyKey,
      });
    },

    setPaymentMode(input: PaymentModeBody) {
      const { awb, idempotencyKey, ...body } = input;
      return request<unknown>({
        method: "POST",
        path: `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`,
        body,
        idempotencyKey,
      });
    },

    markRto(input: RtoBody) {
      const { awb, idempotencyKey, ...body } = input;
      return request<unknown>({
        method: "POST",
        path: `/v1/shipments/${encodeURIComponent(awb)}/rto`,
        body,
        idempotencyKey,
      });
    },

    optOut(input: OptOutBody) {
      const { awb, idempotencyKey } = input;
      return request<unknown>({
        method: "POST",
        path: `/v1/shipments/${encodeURIComponent(awb)}/opt-out`,
        body: {},
        idempotencyKey,
      });
    },

    checkPincode(pincode: string) {
      return request<unknown>({ method: "GET", path: `/v1/pincodes/${encodeURIComponent(pincode)}` });
    },

    createWebhook(url: string) {
      return request<unknown>({ method: "POST", path: "/v1/webhooks", body: { url } });
    },

    createSandboxNdr(input: { reason_code: string; language: string; customer_name: string }) {
      return request<unknown>({ method: "POST", path: "/v1/sandbox/ndr", body: input });
    },
  };
}

export type TmsClient = ReturnType<typeof createTmsClient>;
