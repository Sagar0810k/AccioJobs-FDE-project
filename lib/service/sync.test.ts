import { describe, expect, it, vi } from "vitest";
import { syncNdrs, type NdrListResponse, type ShipmentUpsert } from "./sync";

describe("syncNdrs", () => {
  it("upserts NDR shipments and is idempotent when run twice", async () => {
    const pages = new Map<number, NdrListResponse>([
      [
        1,
        {
          items: [
            {
              ndr_id: "N1",
              awb: "A1",
              brand: "Plum",
              reason_code: "CUSTOMER_NOT_REACHABLE",
              attempt_no: 1,
              attempted_at: "2025-12-23T10:00:00Z",
              payment_mode: "COD",
              cod_amount: 100,
              customer: { name: "A", phone: "9999999999", preferred_language: "hi" },
              address: { line1: "L1", city: "Delhi", pincode: "110001" },
            },
          ],
          next_page: 2,
        },
      ],
      [2, { items: [], next_page: null }],
    ]);

    const listNdrs = vi.fn(async ({ page }: { page: number }) => pages.get(page) ?? { items: [], next_page: null });
    const store = new Map<string, ShipmentUpsert>();
    const upsertShipment = vi.fn(async (row: ShipmentUpsert) => {
      store.set(`${row.tenantId}:${row.awb}`, row);
    });
    let cursor = 1;
    const getCursor = vi.fn(async (tenantId: string) => {
      void tenantId;
      return cursor;
    });
    const setCursor = vi.fn(async (tenantId: string, next: number) => {
      void tenantId;
      cursor = next;
    });

    const deps = { tenantId: "t1", listNdrs, upsertShipment, getCursor, setCursor, perPage: 50, maxPages: 5 };

    const first = await syncNdrs(deps);
    const second = await syncNdrs(deps);

    expect(first.upserted).toBe(1);
    expect(second.upserted).toBe(0); // no items on page 2
    expect(store.size).toBe(1);
    expect(store.get("t1:A1")).toMatchObject({ ndrId: "N1", awb: "A1", reasonCode: "CUSTOMER_NOT_REACHABLE" });
    // Upsert called once per item seen; second run processes empty page 2 only.
    expect(upsertShipment).toHaveBeenCalledTimes(1);
    expect(cursor).toBe(2);
  });
});
