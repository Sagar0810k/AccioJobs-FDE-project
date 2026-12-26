import { afterEach, describe, expect, it, vi } from "vitest";
import { startCall } from "./index";

describe("twilio voice", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("mocks without credentials and makes no request", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "");
    const fetchFn = vi.fn();
    expect(await startCall("+919999999999", "hi", fetchFn)).toMatchObject({ ok: true, mock: true });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("calls the REST API once all values are set", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "t");
    vi.stubEnv("TWILIO_FROM_NUMBER", "+10000000000");
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ sid: "CA1", status: "queued" })));
    expect(await startCall("+919999999999", "a<b", fetchFn)).toMatchObject({ mock: false, callSid: "CA1" });
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(init.body)).toContain("a%26lt%3Bb");
  });
});
