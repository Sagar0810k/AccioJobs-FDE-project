export type NdrListItem = {
  ndr_id?: string;
  ndrId?: string;
  awb?: string;
  brand?: string;
  reason_code?: string;
  reasonCode?: string;
  attempt_no?: number;
  attemptNo?: number;
  attempted_at?: string;
  attemptedAt?: string;
  payment_mode?: string;
  paymentMode?: string;
  cod_amount?: number;
  codAmount?: number;
  customer?: { name?: string; phone?: string; preferred_language?: string | null };
  address?: { line1?: string; city?: string; pincode?: string };
};

export type NdrListResponse = {
  items?: NdrListItem[];
  data?: NdrListItem[];
  ndrs?: NdrListItem[];
  next_page?: number | null;
  nextPage?: number | null;
};

export type ShipmentUpsert = {
  tenantId: string;
  awb: string;
  ndrId: string;
  brand: string | null;
  reasonCode: string | null;
  attemptNo: number | null;
  attemptedAt: string | null;
  paymentMode: string | null;
  codAmount: number | null;
  city: string | null;
  pincode: string | null;
  customerName: string | null;
  phone: string | null;
  preferredLanguage: string | null;
  addressLine1: string | null;
};

export type SyncDeps = {
  tenantId: string;
  listNdrs: (params: { status?: "open" | "closed"; page: number; perPage: number }) => Promise<NdrListResponse>;
  upsertShipment: (row: ShipmentUpsert) => Promise<void>;
  getCursor: (tenantId: string) => Promise<number>;
  setCursor: (tenantId: string, page: number) => Promise<void>;
  perPage?: number;
  maxPages?: number;
  status?: "open" | "closed";
};

function getItems(res: NdrListResponse): NdrListItem[] {
  if (Array.isArray(res.items)) return res.items;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.ndrs)) return res.ndrs;
  return [];
}

function getNextPage(res: NdrListResponse, currentPage: number): number | null {
  const next = res.next_page ?? res.nextPage;
  if (next === null || next === undefined) return null;
  const n = Number(next);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n === currentPage) return null;
  return n;
}

function normalize(item: NdrListItem, tenantId: string): ShipmentUpsert | null {
  const awb = item.awb?.trim();
  const ndrId = (item.ndr_id ?? item.ndrId)?.trim();
  if (!awb || !ndrId) return null;
  return {
    tenantId,
    awb,
    ndrId,
    brand: item.brand ?? null,
    reasonCode: item.reason_code ?? item.reasonCode ?? null,
    attemptNo: item.attempt_no ?? item.attemptNo ?? null,
    attemptedAt: item.attempted_at ?? item.attemptedAt ?? null,
    paymentMode: item.payment_mode ?? item.paymentMode ?? null,
    codAmount: item.cod_amount ?? item.codAmount ?? null,
    city: item.address?.city ?? null,
    pincode: item.address?.pincode ?? null,
    customerName: item.customer?.name ?? null,
    phone: item.customer?.phone ?? null,
    preferredLanguage: item.customer?.preferred_language ?? null,
    addressLine1: item.address?.line1 ?? null,
  };
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export async function syncNdrs(deps: SyncDeps) {
  const perPage = clampInt(deps.perPage ?? 50, 1, 100);
  const maxPages = clampInt(deps.maxPages ?? 2, 1, 10);
  const status = deps.status ?? "open";

  let page = Math.max(1, await deps.getCursor(deps.tenantId));
  let pagesProcessed = 0;
  let upserted = 0;
  let lastNextPage: number | null = null;

  for (let i = 0; i < maxPages; i++) {
    const res = await deps.listNdrs({ status, page, perPage });
    const items = getItems(res);
    for (const item of items) {
      const row = normalize(item, deps.tenantId);
      if (!row) continue;
      await deps.upsertShipment(row);
      upserted += 1;
    }
    pagesProcessed += 1;
    const next = getNextPage(res, page);
    lastNextPage = next;
    if (next) {
      page = next;
      await deps.setCursor(deps.tenantId, page);
      // continue to next page in this tick if allowed
      continue;
    }
    // No next page: reset cursor to 1 for a safe idempotent rescan.
    page = 1;
    await deps.setCursor(deps.tenantId, 1);
    break;
  }

  return { page, pagesProcessed, upserted, nextPage: lastNextPage };
}
