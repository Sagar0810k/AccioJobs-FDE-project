import { getPool } from "@/lib/db";
import { decryptJson, encryptJson, hmacSha256 } from "@/lib/security";
import type { ShipmentUpsert } from "./sync";

export async function ensureTenant(tenantId: string): Promise<void> {
  const pool = getPool();
  // Fail-closed: encryption must be available. Store a non-secret marker, never raw key.
  const keyEncrypted = encryptJson({ source: "env", kind: "tms_api_key_hash_ref" });
  await pool.query(
    `insert into tenants (id, key_encrypted)
     values ($1, $2)
     on conflict (id) do nothing`,
    [tenantId, keyEncrypted],
  );
}

export async function upsertTenantApiKey(tenantId: string, apiKey: string): Promise<void> {
  const pool = getPool();
  // Store encrypted (never raw). Enables eval hooks to execute TMS writes for the tenant.
  const keyEncrypted = encryptJson({ apiKey });
  await pool.query(
    `insert into tenants (id, key_encrypted)
     values ($1, $2)
     on conflict (id) do update set key_encrypted = excluded.key_encrypted`,
    [tenantId, keyEncrypted],
  );
}

export async function getTenantApiKey(tenantId: string): Promise<string | null> {
  const pool = getPool();
  const res = await pool.query<{ key_encrypted: string }>(
    `select key_encrypted from tenants where id = $1 limit 1`,
    [tenantId],
  );
  const row = res.rows[0];
  if (!row?.key_encrypted) return null;
  try {
    const decoded = decryptJson<{ apiKey?: unknown }>(row.key_encrypted);
    return typeof decoded.apiKey === "string" && decoded.apiKey.trim() ? decoded.apiKey : null;
  } catch {
    return null;
  }
}

export async function getSyncCursor(tenantId: string): Promise<number> {
  const pool = getPool();
  const res = await pool.query<{ ndr_page: number }>(
    `insert into sync_state (tenant_id, ndr_page)
     values ($1, 1)
     on conflict (tenant_id) do update set tenant_id = excluded.tenant_id
     returning ndr_page`,
    [tenantId],
  );
  return res.rows[0]?.ndr_page ?? 1;
}

export async function setSyncCursor(tenantId: string, page: number): Promise<void> {
  const pool = getPool();
  await pool.query(
    `insert into sync_state (tenant_id, ndr_page, updated_at)
     values ($1, $2, now())
     on conflict (tenant_id) do update set ndr_page = excluded.ndr_page, updated_at = now()`,
    [tenantId, page],
  );
}

export async function upsertShipment(row: ShipmentUpsert): Promise<void> {
  const pool = getPool();
  const hasPii = Boolean(row.phone || row.customerName || row.addressLine1);
  const phoneHash = row.phone ? hmacSha256(row.phone) : null;
  const customerEncrypted = hasPii
    ? encryptJson({
        name: row.customerName,
        phone: row.phone,
        addressLine1: row.addressLine1,
        preferredLanguage: row.preferredLanguage,
      })
    : null;

  // Fail closed: never persist PII fields as null when PII was provided.
  if (row.phone && !phoneHash) {
    throw new Error("Cannot upsert shipment: PII hash unavailable");
  }
  if (hasPii && !customerEncrypted) {
    throw new Error("Cannot upsert shipment: PII encryption unavailable");
  }

  await pool.query(
    `insert into shipments (
      tenant_id, awb, ndr_id, brand, reason_code, attempt_no, payment_mode, cod_amount,
      city, pincode, customer_encrypted, phone_hash, attempted_at
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    on conflict (tenant_id, awb) do update set
      ndr_id = excluded.ndr_id,
      brand = excluded.brand,
      reason_code = excluded.reason_code,
      attempt_no = excluded.attempt_no,
      payment_mode = excluded.payment_mode,
      cod_amount = excluded.cod_amount,
      city = excluded.city,
      pincode = excluded.pincode,
      customer_encrypted = coalesce(excluded.customer_encrypted, shipments.customer_encrypted),
      phone_hash = coalesce(excluded.phone_hash, shipments.phone_hash),
      attempted_at = excluded.attempted_at`,
    [
      row.tenantId,
      row.awb,
      row.ndrId,
      row.brand,
      row.reasonCode,
      row.attemptNo,
      row.paymentMode,
      row.codAmount,
      row.city,
      row.pincode,
      customerEncrypted,
      phoneHash,
      row.attemptedAt,
    ],
  );
}
