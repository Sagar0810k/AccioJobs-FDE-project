import type { TmsClient } from "@/lib/tms/client";
import { isAddressComplete } from "@/lib/agent/address";
import { decodeOutboxPayload, OUTBOX_PAYLOAD_DECRYPT_FAILED, type OutboxRow } from "./outbox";

export type TmsExecDisposition = "retryable_unknown" | "retryable_error" | "terminal_error";

export type TmsExecResult =
  | { ok: true }
  | { ok: false; disposition: TmsExecDisposition; reason: string };

function getStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const s = (err as { status?: unknown }).status;
  return typeof s === "number" ? s : undefined;
}

function isTimeout(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  const msg = (err as { message?: unknown }).message;
  if (name === "AbortError") return true;
  if (typeof msg === "string" && msg.toLowerCase().includes("timed out")) return true;
  return false;
}

function isNetwork(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (!err || typeof err !== "object") return false;
  return (err as { name?: unknown }).name === "AbortError";
}

export function classifyTmsError(err: unknown): { disposition: TmsExecDisposition; reason: string } {
  // IMPORTANT: timeout/abort/network => unknown (not failed). Retries must reuse same idempotency key.
  if (isTimeout(err)) return { disposition: "retryable_unknown", reason: "timeout" };
  if (isNetwork(err)) return { disposition: "retryable_unknown", reason: "network" };

  const status = getStatus(err);
  if (status === 429) return { disposition: "retryable_error", reason: "http_429" };
  if (typeof status === "number" && status >= 500) return { disposition: "retryable_error", reason: "http_5xx" };
  if (typeof status === "number" && status >= 400) return { disposition: "terminal_error", reason: "http_4xx" };

  // Unknown errors: fail safe as retryable_unknown to avoid false terminal failure on idempotent writes.
  return { disposition: "retryable_unknown", reason: "unknown" };
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export async function executeOutboxRow(client: TmsClient, row: OutboxRow): Promise<TmsExecResult> {
  const awb = row.awb;
  if (!awb) {
    return { ok: false, disposition: "terminal_error", reason: "missing_awb" };
  }

  const payload = decodeOutboxPayload(row.payload);
  if (payload[OUTBOX_PAYLOAD_DECRYPT_FAILED] === true) {
    return { ok: false, disposition: "terminal_error", reason: "decrypt_failed" };
  }
  const idempotencyKey = row.idempotency_key;

  try {
    switch (row.action) {
      case "reattempt": {
        const date = asString(payload.date);
        const slot = asString(payload.slot);
        if (date !== null && (slot === "morning" || slot === "afternoon" || slot === "evening")) {
          await client.reattempt({ awb, date, slot, idempotencyKey });
          return { ok: true };
        }
        return { ok: false, disposition: "terminal_error", reason: "invalid_payload" };
      }
      case "address": {
        const line1 = asString(payload.line1);
        const landmark = asString(payload.landmark);
        const city = asString(payload.city);
        const pincode = asString(payload.pincode);
        // Only send address update if all fields are present and the address is complete.
        if (isAddressComplete({ line1: line1 || null, landmark: landmark || null, pincode: pincode || null })) {
          await client.updateAddress({ awb, line1, landmark, city, pincode, idempotencyKey });
          return { ok: true };
        }
        return { ok: false, disposition: "terminal_error", reason: "invalid_payload" };
      }
      case "prepaid": {
        const mode = asString(payload.mode);
        if (mode === "prepaid") {
          await client.setPaymentMode({ awb, mode: "prepaid", idempotencyKey });
          return { ok: true };
        }
        return { ok: false, disposition: "terminal_error", reason: "invalid_payload" };
      }
      case "rto": {
        const reason = asString(payload.reason) ?? "customer_refused";
        await client.markRto({ awb, reason, idempotencyKey });
        return { ok: true };
      }
      case "opt_out": {
        await client.optOut({ awb, idempotencyKey });
        return { ok: true };
      }
      default:
        return { ok: false, disposition: "terminal_error", reason: "unsupported_action" };
    }
  } catch (err) {
    // Never log err object (may contain response/body). Return classification only.
    return { ok: false, ...classifyTmsError(err) };
  }
}
