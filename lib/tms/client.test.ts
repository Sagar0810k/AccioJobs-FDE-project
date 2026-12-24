import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createTmsClient } from "./client";

type Req = {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
};

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function startFakeTms(
  handler: (req: Req, res: ServerResponse<IncomingMessage>) => Promise<void> | void,
) {
  const requests: Req[] = [];
  const server = createServer(async (req, res) => {
    const body = await readBody(req);
    const record: Req = {
      method: req.method ?? "GET",
      url: req.url ?? "/",
      headers: req.headers,
      body,
    };
    requests.push(record);
    try {
      await handler(record, res);
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : "boom" }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createTmsClient", () => {
  it("retries on 500 and succeeds with same idempotency key", async () => {
    let attempts = 0;
    const fake = await startFakeTms((req, res) => {
      attempts += 1;
      if (req.url === "/v1/shipments/AWB1/reattempt") {
        if (attempts === 1) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: "temporary" }));
          return;
        }
        res.statusCode = 200;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: true, attempts_seen: attempts }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    const sleep = vi.fn(async () => {});
    const client = createTmsClient({
      baseUrl: fake.url,
      apiKey: "test-key",
      sleep,
      random: () => 0, // deterministic jitter
    });

    try {
      const result = await client.reattempt({
        awb: "AWB1",
        date: "2025-12-24",
        slot: "evening",
        note: "customer confirmed",
        idempotencyKey: "idem-1",
      });

      expect(result).toMatchObject({ ok: true });
      expect(fake.requests).toHaveLength(2);
      expect(fake.requests[0]?.headers["idempotency-key"]).toBe("idem-1");
      expect(fake.requests[1]?.headers["idempotency-key"]).toBe("idem-1");
      expect(sleep).toHaveBeenCalledTimes(1);
      expect(sleep).toHaveBeenCalledWith(1000); // 1s * 2^0, jitter 0
    } finally {
      await fake.close();
    }
  });

  it("respects Retry-After on 429", async () => {
    let attempts = 0;
    const fake = await startFakeTms((req, res) => {
      if (req.url === "/v1/ndr?status=open&page=1&per_page=50") {
        attempts += 1;
        if (attempts === 1) {
          res.statusCode = 429;
          res.setHeader("Retry-After", "2");
          res.end(JSON.stringify({ error: "rate limited" }));
          return;
        }
        res.statusCode = 200;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ items: [], next_page: null }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    const sleep = vi.fn(async () => {});
    const client = createTmsClient({
      baseUrl: fake.url,
      apiKey: "test-key",
      sleep,
      random: () => 0,
    });

    try {
      const result = await client.listNdrs({ status: "open", page: 1, perPage: 50 });
      expect(result).toEqual({ items: [], next_page: null });
      expect(attempts).toBe(2);
      expect(sleep).toHaveBeenCalledWith(2000);
    } finally {
      await fake.close();
    }
  });

  it("retries on timeout/network error and eventually succeeds", async () => {
    let attempts = 0;
    const fake = await startFakeTms((req, res) => {
      if (req.url === "/v1/shipments/AWB2") {
        attempts += 1;
        // First attempt hangs past client timeout; second responds promptly.
        if (attempts === 1) {
          setTimeout(() => {
            if (!res.writableEnded) {
              res.statusCode = 200;
              res.setHeader("content-type", "application/json");
              res.end(JSON.stringify({ awb: "AWB2", status: "in_transit_late" }));
            }
          }, 100);
          return;
        }
        res.statusCode = 200;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ awb: "AWB2", status: "in_transit" }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    const sleep = vi.fn(async () => {});
    const client = createTmsClient({
      baseUrl: fake.url,
      apiKey: "test-key",
      timeoutMs: 20,
      sleep,
      random: () => 0,
    });

    try {
      const result = await client.getShipment("AWB2");
      expect(result).toMatchObject({ awb: "AWB2", status: "in_transit" });
      expect(fake.requests.length).toBeGreaterThanOrEqual(2);
      expect(sleep).toHaveBeenCalled();
    } finally {
      await fake.close();
    }
  });

  it("retries on 429 without Retry-After using backoff and does not retry 4xx", async () => {
    let attempts = 0;
    const fake = await startFakeTms((req, res) => {
      attempts += 1;
      if (req.url === "/v1/pincodes/110001") {
        if (attempts === 1) {
          res.statusCode = 429;
          res.end("slow down");
          return;
        }
        res.statusCode = 200;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ pincode: "110001", serviceable: true }));
        return;
      }
      if (req.url === "/v1/shipments/BAD/address") {
        res.statusCode = 400;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ error: "bad address" }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    const sleep = vi.fn(async () => {});
    const client = createTmsClient({ baseUrl: fake.url, apiKey: "k", sleep, random: () => 0 });

    try {
      const ok = await client.checkPincode("110001");
      expect(ok).toMatchObject({ serviceable: true });
      expect(sleep).toHaveBeenCalledWith(1000);

      await expect(
        client.updateAddress({
          awb: "BAD",
          line1: "x",
          landmark: "y",
          city: "Delhi",
          pincode: "110001",
          idempotencyKey: "idem-bad",
        }),
      ).rejects.toMatchObject({ status: 400 });
      // 2 requests for pincode (429 + success) + 1 for bad address = 3
      expect(fake.requests).toHaveLength(3);
    } finally {
      await fake.close();
    }
  });

  it("retries after lost response but keeps same idempotency key (no double booking)", async () => {
    const seenKeys = new Map<string, number>();
    let attempts = 0;
    const fake = await startFakeTms((req, res) => {
      if (req.url !== "/v1/shipments/AWB3/reattempt") {
        res.statusCode = 404;
        res.end();
        return;
      }
      attempts += 1;
      const key = String(req.headers["idempotency-key"] ?? "");
      seenKeys.set(key, (seenKeys.get(key) ?? 0) + 1);

      // First attempt: server processes write, then response is "lost" (connection closes before response).
      if (attempts === 1) {
        res.socket?.destroy();
        return;
      }

      // Second attempt: same key should be treated as deduped by TMS.
      res.statusCode = 200;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true, deduped: true, bookings: 1 }));
    });

    const sleep = vi.fn(async () => {});
    const client = createTmsClient({
      baseUrl: fake.url,
      apiKey: "test-key",
      sleep,
      random: () => 0,
    });

    try {
      const result = await client.reattempt({
        awb: "AWB3",
        date: "2025-12-24",
        slot: "morning",
        note: "retry same key",
        idempotencyKey: "idem-lost-response",
      });

      expect(result).toMatchObject({ ok: true, deduped: true, bookings: 1 });
      expect(seenKeys.get("idem-lost-response")).toBe(2);
      expect(fake.requests.every((r) => r.headers["idempotency-key"] === "idem-lost-response")).toBe(true);
      expect(sleep).toHaveBeenCalledTimes(1);
    } finally {
      await fake.close();
    }
  });

  it("uses a hashed tenant id for rate limiting by default (never raw API key)", async () => {
    const fake = await startFakeTms((req, res) => {
      if (req.url === "/v1/pincodes/560001") {
        res.statusCode = 200;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ pincode: "560001", serviceable: true }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    const take = vi.fn(async (tenantId: string) => {
      void tenantId;
      return 0;
    });
    const client = createTmsClient({
      baseUrl: fake.url,
      apiKey: "super-secret-api-key",
      limiter: { take },
      sleep: async () => {},
      random: () => 0,
    });

    try {
      await client.checkPincode("560001");
      expect(take).toHaveBeenCalledTimes(1);
      const usedKey = String(take.mock.calls[0]?.[0] ?? "");
      expect(usedKey).toBeTruthy();
      expect(usedKey).not.toBe("super-secret-api-key");
      expect(usedKey).toMatch(/^[a-f0-9]{64}$/);
      // Deterministic sha256 of the api key.
      const { createHash } = await import("node:crypto");
      expect(usedKey).toBe(createHash("sha256").update("super-secret-api-key").digest("hex"));
    } finally {
      await fake.close();
    }
  });

  it("prefers explicit tenantId/tenantKey over derived hash", async () => {
    const fake = await startFakeTms((req, res) => {
      if (req.url === "/v1/pincodes/560002") {
        res.statusCode = 200;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ pincode: "560002", serviceable: true }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    const take = vi.fn(async (tenantId: string) => {
      void tenantId;
      return 0;
    });
    const client = createTmsClient({
      baseUrl: fake.url,
      apiKey: "super-secret-api-key",
      tenantId: "tenant-123",
      limiter: { take },
      sleep: async () => {},
      random: () => 0,
    });

    try {
      await client.checkPincode("560002");
      expect(take).toHaveBeenCalledWith("tenant-123");
    } finally {
      await fake.close();
    }
  });

  it("re-acquires a rate-limit token after waiting instead of sending unrecorded", async () => {
    const fake = await startFakeTms((req, res) => {
      if (req.url === "/v1/pincodes/560003") {
        res.statusCode = 200;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ serviceable: true }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    const take = vi
      .fn()
      .mockResolvedValueOnce(5000)
      .mockResolvedValueOnce(0);
    const sleep = vi.fn(async () => {});
    const client = createTmsClient({
      baseUrl: fake.url,
      apiKey: "secret",
      limiter: { take },
      sleep,
    });
    try {
      await client.checkPincode("560003");
      expect(take).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledWith(5000);
      expect(fake.requests).toHaveLength(1);
    } finally {
      await fake.close();
    }
  });
});


