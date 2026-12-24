type TMSResponse<T> = {
  ok: boolean;
  data: T | null;
  error: string | null;
  status: number;
};

export type TMSClientConfig = {
  baseUrl: string;
  apiKey: string;
  /** Retry backoff in ms; default exponential jitter */
  retryBackoff?: (attempt: number) => number;
  /** Max retries; default 3 */
  maxRetries?: number;
  /** Rate limit window in ms; default 60s */
  rateLimitWindow?: number;
  /** Max requests per window; default 30 */
  maxRequestsPerWindow?: number;
};

export class TMSClient {
  private baseUrl: string;
  private apiKey: string;
  private retryBackoff: (attempt: number) => number;
  private maxRetries: number;
  private rateLimitWindow: number;
  private maxRequestsPerWindow: number;
  private requestCount: number;
  private windowStart: number;

  constructor(config: TMSClientConfig) {
    this.baseUrl = config.baseUrl;
    this.apiKey = config.apiKey;
    this.retryBackoff = config.retryBackoff || ((attempt) => 1000 * 2 ** attempt);
    this.maxRetries = config.maxRetries ?? 3;
    this.rateLimitWindow = config.rateLimitWindow ?? 60_000;
    this.maxRequestsPerWindow = config.maxRequestsPerWindow ?? 30;
    this.requestCount = 0;
    this.windowStart = Date.now();
  }

  private async ensureRateLimit(): Promise<void> {
    const now = Date.now();
    if (now - this.windowStart > this.rateLimitWindow) {
      this.requestCount = 0;
      this.windowStart = now;
    }
    if (this.requestCount >= this.maxRequestsPerWindow) {
      const wait = this.windowStart + this.rateLimitWindow - now;
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.requestCount = 0;
      this.windowStart = Date.now();
    }
    this.requestCount++;
  }

  private async request<T>(endpoint: string, init: RequestInit = {}): Promise<TMSResponse<T>> {
    await this.ensureRateLimit();
    const url = new URL(endpoint, this.baseUrl).toString();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-api-key": this.apiKey,
      ...(init.headers ? ({ ...init.headers } as Record<string, string>) : {} as Record<string, string>),
    };

    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await fetch(url, {
          ...init,
          headers,
        });
        const json = (await res.json()) as TMSResponse<T>;
        if (res.ok) return json;
        // Transient errors: retry
        if (res.status >= 500 || res.status === 429) {
          lastError = new Error(`TMS ${res.status}: ${json.error || res.statusText}`);
          await this.sleep(this.retryBackoff(attempt));
          continue;
        }
        // Non-transient; return immediately
        return json;
      } catch (err) {
        lastError = err as Error;
        if (attempt < this.maxRetries) {
          await this.sleep(this.retryBackoff(attempt));
        } else {
          return { ok: false, data: null, error: lastError.message, status: 0 };
        }
      }
    }
    return { ok: false, data: null, error: lastError ? lastError.message : "Max retries exceeded", status: 0 };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ---- Public API ----

  async getNDRByAwb(awb: string): Promise<TMSResponse<{ awb: string; status: string; reason_code?: string; customer_language?: string }>> {
    return this.request(`/sandbox/ndr/${awb}`);
  }

  async listNDRs(params: { cursor?: string; limit?: number } = {}): Promise<TMSResponse<{ ndrs: Array<{ awb: string; status: string; reason_code?: string; customer_language?: string }>; next_cursor?: string }>> {
    const url = new URL("/sandbox/ndrs", this.baseUrl).toString();
    const search = new URLSearchParams({
      cursor: params.cursor || "",
      limit: String(params.limit ?? 50),
    }).toString();
    return this.request<{ ndrs: Array<{ awb: string; status: string; reason_code?: string; customer_language?: string }>; next_cursor?: string }>(`${url}?${search}`);
  }

  async writeOutcome(awb: string, outcome: { type: string; details: Record<string, unknown>; idempotencyKey: string }): Promise<TMSResponse<{ success: boolean; updatedAt: string }>> {
    return this.request("/sandbox/outcomes", {
      method: "POST",
      body: JSON.stringify({
        awb,
        outcome,
        idempotencyKey: outcome.idempotencyKey,
      }),
    });
  }
}