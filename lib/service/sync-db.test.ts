import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn(async () => ({ rows: [] }));
vi.mock("@/lib/db", () => ({
  getPool: () => ({ query }),
}));

const hmacSha256 = vi.fn<(v: string) => string>();
const encryptJson = vi.fn<(v: unknown) => string>();
vi.mock("@/lib/security", () => ({
  hmacSha256: (v: string) => hmacSha256(v),
  encryptJson: (v: unknown) => encryptJson(v),
}));

import { ensureTenant, upsertShipment } from "./sync-db";

const baseRow = {
  tenantId: "t1",
  awb: "A1",
  ndrId: "N1",
  brand: "Plum",
  reasonCode: "CUSTOMER_NOT_REACHABLE",
  attemptNo: 1,
  attemptedAt: "2025-12-23T10:00:00Z",
  paymentMode: "COD",
  codAmount: 100,
  city: "Delhi",
  pincode: "110001",
  customerName: null,
  phone: null,
  preferredLanguage: null,
  addressLine1: null,
};

describe("upsertShipment (PII fail-closed)", () => {
  beforeEach(() => {
    query.mockClear();
    hmacSha256.mockReset();
    encryptJson.mockReset();
  });

  it("throws and does not upsert when PII is present but hashing fails", async () => {
    hmacSha256.mockImplementation(() => {
      throw new Error("ENCRYPTION_KEY is missing or invalid");
    });
    encryptJson.mockReturnValue("enc");

    await expect(
      upsertShipment({ ...baseRow, phone: "9999999999", customerName: "A" }),
    ).rejects.toThrow(/ENCRYPTION_KEY/);
    expect(query).not.toHaveBeenCalled();
  });

  it("throws and does not upsert when PII is present but encryption fails", async () => {
    hmacSha256.mockReturnValue("hash");
    encryptJson.mockImplementation(() => {
      throw new Error("ENCRYPTION_KEY is missing or invalid");
    });

    await expect(
      upsertShipment({ ...baseRow, phone: "9999999999", customerName: "A" }),
    ).rejects.toThrow(/ENCRYPTION_KEY/);
    expect(query).not.toHaveBeenCalled();
  });

  it("throws and does not upsert when encryption returns empty value defensively", async () => {
    hmacSha256.mockReturnValue("hash");
    // Simulate a bad implementation returning null-ish at runtime.
    encryptJson.mockReturnValue(null as unknown as string);

    await expect(
      upsertShipment({ ...baseRow, customerName: "A", addressLine1: "L1" }),
    ).rejects.toThrow(/PII/);
    expect(query).not.toHaveBeenCalled();
  });

  it("upserts encrypted/hash values when PII is present", async () => {
    hmacSha256.mockReturnValue("phone-hash");
    encryptJson.mockReturnValue("encrypted-blob");

    await upsertShipment({
      ...baseRow,
      phone: "9999999999",
      customerName: "A",
      addressLine1: "L1",
      preferredLanguage: "hi",
    });

    expect(hmacSha256).toHaveBeenCalledWith("9999999999");
    expect(encryptJson).toHaveBeenCalledWith({
      name: "A",
      phone: "9999999999",
      addressLine1: "L1",
      preferredLanguage: "hi",
    });
    expect(query).toHaveBeenCalledTimes(1);
    const params = (query.mock.calls[0] as unknown[])[1] as unknown[];
    // customer_encrypted is param index 10, phone_hash is 11 (0-based in values array)
    expect(params[10]).toBe("encrypted-blob");
    expect(params[11]).toBe("phone-hash");
    expect(params).not.toContain("9999999999");
    expect(params).not.toContain("A");
  });

  it("upserts null PII columns when no PII is present", async () => {
    await upsertShipment({ ...baseRow });

    expect(hmacSha256).not.toHaveBeenCalled();
    expect(encryptJson).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(1);
    const params = (query.mock.calls[0] as unknown[])[1] as unknown[];
    expect(params[10]).toBeNull();
    expect(params[11]).toBeNull();
  });
});


describe("ensureTenant (fail-closed, no raw key)", () => {
  beforeEach(() => {
    query.mockClear();
    encryptJson.mockReset();
  });

  it("throws when encryption unavailable and does not write tenant", async () => {
    encryptJson.mockImplementation(() => {
      throw new Error("ENCRYPTION_KEY is missing or invalid");
    });

    await expect(ensureTenant("tenant-hash")).rejects.toThrow(/ENCRYPTION_KEY/);
    expect(query).not.toHaveBeenCalled();
  });

  it("stores non-secret encrypted marker and never raw key", async () => {
    encryptJson.mockReturnValue("encrypted-marker");

    await ensureTenant("tenant-hash-123");

    expect(encryptJson).toHaveBeenCalledTimes(1);
    const encArg = encryptJson.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(encArg).toMatchObject({ source: "env" });
    expect(JSON.stringify(encArg)).not.toContain("raw");
    expect(query).toHaveBeenCalledTimes(1);
    const sql = String((query.mock.calls[0] as unknown[])[0]);
    const params = (query.mock.calls[0] as unknown[])[1] as unknown[];
    expect(sql.toLowerCase()).toContain("insert into tenants");
    expect(sql.toLowerCase()).toContain("on conflict");
    expect(params).toEqual(["tenant-hash-123", "encrypted-marker"]);
    expect(params).not.toContain("TMS_API_KEY");
  });
});
