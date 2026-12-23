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
    // No next page resets cursor to 1, so second run rescans from page 1 (idempotent upserts).
    expect(second.upserted).toBe(1);
    expect(store.size).toBe(1);
    expect(store.get("t1:A1")).toMatchObject({ ndrId: "N1", awb: "A1", reasonCode: "CUSTOMER_NOT_REACHABLE" });
    // Both runs rescan page 1 because cursor resets to 1 after no next page.
    expect(upsertShipment).toHaveBeenCalledTimes(2);
    expect(cursor).toBe(1);
  });

  it("resets cursor to 1 when there is no next page (single-page rescan safe)", async () => {
    const listNdrs = vi.fn(async () => ({ items: [{ awb: "A2", ndr_id: "N2" }], next_page: null }));
    const upsertShipment = vi.fn(async () => {});
    let cursor = 7;
    const getCursor = vi.fn(async () => cursor);
    const setCursor = vi.fn(async (_tenant: string, next: number) => {
      cursor = next;
    });

    const result = await syncNdrs({
      tenantId: "t1",
      listNdrs,
      upsertShipment,
      getCursor,
      setCursor,
      perPage: 50,
      maxPages: 2,
    });

    expect(result.upserted).toBe(1);
    expect(result.nextPage).toBeNull();
    expect(cursor).toBe(1);
  });

  it("keeps advancing cursor when next page exists and caps perPage/maxPages defensively", async () => {
    const listNdrs = vi.fn(async ({ page, perPage }: { page: number; perPage: number }) => {
      return { items: [{ awb: `A${page}`, ndr_id: `N${page}` }], next_page: page + 1, seenPerPage: perPage };
    });
    const upsertShipment = vi.fn(async () => {});
    let cursor = 1;
    const getCursor = vi.fn(async () => cursor);
    const setCursor = vi.fn(async (_tenant: string, next: number) => {
      cursor = next;
    });

    const result = await syncNdrs({
      tenantId: "t1",
      listNdrs: listNdrs as unknown as (p: { status?: "open" | "closed"; page: number; perPage: number }) => Promise<NdrListResponse>,
      upsertShipment,
      getCursor,
      setCursor,
      perPage: 999,
      maxPages: 99,
    });

    // defensive caps: perPage <= 100, maxPages <= 10
    expect(listNdrs.mock.calls[0]?.[0].perPage).toBe(100);
    expect(result.pagesProcessed).toBe(10);
    expect(listNdrs).toHaveBeenCalledTimes(10);
    expect(cursor).toBe(11);
  });
});
