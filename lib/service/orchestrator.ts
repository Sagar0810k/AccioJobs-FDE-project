import type { Pool, PoolClient } from "pg";
import { getPool } from "@/lib/db";
import {
  handleMessage,
  type AgentAction,
  type AgentState,
  type ConversationStateName,
  type PincodeCheck,
} from "@/lib/agent/engine";
import type { Language } from "@/lib/agent/language";
import { t } from "@/lib/agent/templates";
import { detectOptOut } from "@/lib/agent/parse";
import { looksLikeAddressText } from "@/lib/agent/address";
import {
  acquireConversationLease,
  appendEvent,
  getBotRepliesForClientId,
  getConversationById,
  getConversationByPublicToken,
  getConversationByTenantNdr,
  insertMessage,
  isOptedOut,
  releaseConversationLease,
  updateConversationState,
  upsertOptOut,
  type ConversationRow,
} from "./conversation-repo";
import {
  agentActionToTmsIntent,
  buildOutboxIdempotencyKey,
  claimOutboxBatch,
  claimOutboxRowById,
  getOutboxRowById,
  insertOutboxIntent,
  markOutboxDone,
  markOutboxFailedTerminal,
  markOutboxRetry,
  nextOutboxRetryAt,
  type OutboxRow,
} from "./outbox";
import { executeOutboxRow } from "./tms-executor";
import type { TmsClient } from "@/lib/tms/client";
import { createTmsClient } from "@/lib/tms/client";
import { createDbRateLimiter } from "@/lib/tms/rate-limit";
import { getTenantApiKey } from "./sync-db";
import { getEnv } from "@/lib/env";
import { tenantIdFromApiKey } from "./tms-runtime";
import { classifyIntentWithLlm, loadLlmConfigFromEnv, type LlmConfig } from "@/lib/llm/client";
import { logLlmUsage } from "@/lib/llm/usage";

type Db = Pool;

/** A customer is waiting: fail fast and let the outbox retry. */
const CHAT_TMS_LIMITS = { timeoutMs: 4000, maxRetries: 1 };
type DbQueryer = Pick<Pool, "query"> | Pick<PoolClient, "query">;

async function withTx<T>(db: Db, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // ignore rollback error; original error is more useful
    }
    throw err;
  } finally {
    client.release();
  }
}

export type HandleInboundInput = {
  conversationId?: string;
  publicToken?: string;
  tenantId?: string;
  ndrId?: string;
  clientId?: string | null;
  message: string;
  now: Date;
  db?: Db;
  tmsClient?: TmsClient | null;
  /** Optional precomputed pincode serviceability check (bound to a pincode). */
  pincodeCheck?: PincodeCheck;
  leaseMs?: number;
  /** Optional LLM config override. Null disables LLM; undefined loads from env. */
  llmConfig?: LlmConfig | null;
};

export type HandleInboundResult = {
  ok: boolean;
  conversationId?: string;
  state?: string;
  replies: string[];
  deduped?: boolean;
  busy?: boolean;
  handoffReason?: string;
  error?: string;
  /** True when engine needs a pincode serviceability check and none was resolved. No TMS write performed. */
  pincodeCheckRequired?: boolean;
  /** Last 3 digits of pincode needing serviceability check (when pincodeCheckRequired is true). */
  pincodeLast3?: string;
};

type ShipmentContext = {
  city: string | null;
  payment_mode: string | null;
  cod_amount: number | null;
  reason_code: string | null;
  phone_hash: string | null;
};


function asLanguage(value: unknown): Language {
  return value === "hi" || value === "ta" || value === "hinglish" || value === "en" ? value : "en";
}

function asState(value: unknown): ConversationStateName {
  const s = typeof value === "string" ? value : "AWAIT_INTENT";
  if (s === "AWAIT_INTENT" || s === "AWAIT_DETAILS" || s === "AWAIT_CONFIRM" || s === "DONE" || s === "HANDOFF" || s === "CLOSED" || s === "OPTED_OUT") return s;
  return "AWAIT_INTENT";
}

function toAgentState(conv: ConversationRow): AgentState {
  const ctx = (conv.context && typeof conv.context === "object" ? conv.context : {}) as AgentState["context"];
  return {
    state: asState(conv.state),
    language: asLanguage(conv.language),
    attempts: typeof conv.attempts === "number" ? conv.attempts : 0,
    context: ctx ?? {},
    handoffReason: conv.handoff_reason ?? undefined,
  };
}

async function loadShipmentContext(db: Pick<Pool, "query">, conv: ConversationRow): Promise<ShipmentContext | null> {
  if (!conv.tenant_id || !conv.awb) return null;
  const res = await db.query<ShipmentContext>(
    `select city, payment_mode, cod_amount, reason_code, phone_hash from shipments where tenant_id = $1 and awb = $2 limit 1`,
    [conv.tenant_id, conv.awb],
  );
  return res.rows[0] ?? null;
}

function safeTeamConfirmReply(language: Language): string {
  // No promise of outcome/time. Neutral and safe.
  switch (language) {
    case "hi":
      return "Thanks. Aapka request note kar liya hai. Hamari team confirm karegi.";
    case "ta":
      return "Nandri. Ungal request-ai note pannittom. Engal team confirm pannuvaanga.";
    case "hinglish":
      return "Thanks. Aapka request note kar liya hai. Hamari team confirm karegi.";
    default:
      return "Thanks. Your request is noted. Our team will confirm.";
  }
}

function safeConfirmedReply(language: Language): string {
  // Generic confirmed reply for async reconciled TMS success (no action-specific details available).
  switch (language) {
    case "hi":
      return "Aapka update confirm ho gaya hai.";
    case "ta":
      return "Ungal update confirm aagiyadhu.";
    case "hinglish":
      return "Aapka update confirm ho gaya hai.";
    default:
      return "Your update has been confirmed.";
  }
}

function safeTerminalErrorReply(language: Language): string {
  switch (language) {
    case "hi":
      return "Abhi request process nahi ho paaya. Ek agent aapse help karega.";
    case "ta":
      return "Ippo request process panna mudiyala. Oru agent ungalukku help pannuvaanga.";
    case "hinglish":
      return "Abhi request process nahi ho paaya. Ek agent aapse help karega.";
    default:
      return "We could not process this request now. An agent will assist you.";
  }
}

function safeOptOutReply(language: Language): string {
  return t(language, "opted_out");
}

function isPgUniqueViolation(err: unknown): boolean {
  return !!err && typeof err === "object" && (err as { code?: unknown }).code === "23505";
}

async function insertOutboundMessages(
  db: Pick<Pool, "query">,
  input: { conversationId: string; replies: string[]; meta?: Record<string, unknown> },
): Promise<void> {
  for (const body of input.replies) {
    await db.query(
      `insert into messages (conversation_id, sender, body, meta) values ($1,'bot',$2,$3::jsonb)`,
      [input.conversationId, body, JSON.stringify(input.meta ?? {})],
    );
  }
}

function normalizePincodeCheckResult(pincode: string, value: unknown): PincodeCheck | null {
  if (!value || typeof value !== "object") return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.serviceable === "boolean") return { serviceable: rec.serviceable, pincode };
  const data = rec.data;
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (typeof d.serviceable === "boolean") return { serviceable: d.serviceable, pincode };
  }
  return null;
}

async function resolveConversation(db: Pick<Pool, "query">, input: HandleInboundInput): Promise<ConversationRow | null> {
  if (input.conversationId) return await getConversationById(db, input.conversationId);
  if (input.publicToken) return await getConversationByPublicToken(db, input.publicToken);
  if (input.tenantId && input.ndrId) return await getConversationByTenantNdr(db, { tenantId: input.tenantId, ndrId: input.ndrId });
  return null;
}

type ActionInsertResult =
  | { kind: "none" }
  | { kind: "inserted"; outbox: OutboxRow; action: AgentAction }
  | { kind: "duplicate"; outbox: OutboxRow; action: AgentAction }
  | { kind: "conflicting_outcome"; action: AgentAction };

async function planAndInsertAction(
  tx: PoolClient,
  conv: ConversationRow,
  action: AgentAction,
  opts?: { postDoneReschedule?: boolean },
): Promise<ActionInsertResult> {
  if (!conv.tenant_id || !conv.ndr_id || !conv.awb) {
    // Cannot safely write to TMS without ids.
    return { kind: "conflicting_outcome", action };
  }

  // Minimal city context for address updates (no PII). Empty string is not acceptable.
  const shipment = await loadShipmentContext(tx, conv);
  const city = shipment?.city ?? null;
  const intent = agentActionToTmsIntent(action, { awb: conv.awb, city }, opts);
  if (!intent) return { kind: "none" };

  // Block address write when required city is missing (fail closed, no bad TMS write).
  if (intent.action === "address" && !asString((intent.payload as Record<string, unknown>).city)) {
    return { kind: "conflicting_outcome", action };
  }

  const idempotencyKey = buildOutboxIdempotencyKey({
    tenantId: conv.tenant_id,
    ndrId: conv.ndr_id,
    action: intent.action,
    payload: intent.payload,
  });

  // Savepoint so a unique-constraint conflict does not abort the outer transaction.
  await tx.query("savepoint outbox_intent");
  try {
    const inserted = await insertOutboxIntent(tx, {
      tenantId: conv.tenant_id,
      ndrId: conv.ndr_id,
      awb: conv.awb,
      conversationId: conv.id,
      intent,
      idempotencyKey,
    });
    await tx.query("release savepoint outbox_intent");
    return inserted.inserted
      ? { kind: "inserted", outbox: inserted.row, action }
      : { kind: "duplicate", outbox: inserted.row, action };
  } catch (err) {
    await tx.query("rollback to savepoint outbox_intent");
    await tx.query("release savepoint outbox_intent");
    // Same NDR+kind but different outcome payload/action => unique (tenant_id, ndr_id, kind) conflict.
    if (isPgUniqueViolation(err)) {
      return { kind: "conflicting_outcome", action };
    }
    throw err;
  }
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export async function handleInboundMessage(input: HandleInboundInput): Promise<HandleInboundResult> {
  const db = input.db ?? getPool();
  const conv = await resolveConversation(db, input);
  if (!conv) return { ok: false, replies: [], error: "conversation_not_found" };

  if (input.tmsClient === undefined && conv.tenant_id) {
    const key = await getTenantApiKey(conv.tenant_id).catch(() => null);
    if (key) {
      input = { ...input, tmsClient: createTmsClient({ baseUrl: getEnv().TMS_BASE_URL, apiKey: key, tenantId: conv.tenant_id, limiter: createDbRateLimiter(), ...CHAT_TMS_LIMITS }) };
    }
  }

  // Lease before any write. If another request is mid-turn, wait briefly for it.
  let leased = await acquireConversationLease(db, { conversationId: conv.id, now: input.now, leaseMs: input.leaseMs });
  const optOut = detectOptOut(input.message);
  for (let i = 1; !leased && !optOut && conv.mode !== "human" && i <= 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    leased = await acquireConversationLease(db, {
      conversationId: conv.id,
      now: new Date(input.now.getTime() + i * 500),
      leaseMs: input.leaseMs,
    });
  }
  if (!leased) {
    const current = (await getConversationById(db, conv.id)) ?? conv;
    // Still locked by the bot: save nothing, so the sender's retry is processed normally.
    if (!optOut && current.mode !== "human") {
      return { ok: false, busy: true, conversationId: conv.id, state: current.state, replies: [] };
    }
    const inbound = await insertMessage(db, {
      conversationId: conv.id,
      sender: "customer",
      body: input.message,
      clientId: input.clientId ?? null,
      meta: input.clientId ? { client_id: input.clientId } : null,
    });
    // An agent has the chat: the message is delivered to them. STOP still takes effect now.
    if (!optOut || !inbound.inserted) {
      return { ok: true, conversationId: conv.id, state: current.state, replies: [] };
    }
    const shipment = await loadShipmentContext(db, current);
    const replies = [safeOptOutReply(asLanguage(current.language))];
    await withTx(db, async (tx) => {
      if (current.tenant_id && shipment?.phone_hash) {
        await upsertOptOut(tx, { tenantId: current.tenant_id, phoneHash: shipment.phone_hash });
      }
      await planAndInsertAction(tx, current, { kind: "opt_out" }); // the tick sends it to the TMS
      await updateConversationState(tx, { conversationId: conv.id, state: "OPTED_OUT", lastInboundAt: input.now });
      await insertOutboundMessages(tx, { conversationId: conv.id, replies, meta: { kind: "opt_out" } });
    });
    return { ok: true, conversationId: conv.id, state: "OPTED_OUT", replies };
  }

  try {
    // No further bot sends when opted out (local state or local opt_out record).
    if (leased.state === "OPTED_OUT") {
      return { ok: true, conversationId: conv.id, state: leased.state, replies: [] };
    }

    // Load minimal shipment context for engine (no PII). Also used for opt-out checks.
    const shipment = await loadShipmentContext(db, leased);
    if (leased.tenant_id && shipment?.phone_hash) {
      const opted = await isOptedOut(db, { tenantId: leased.tenant_id, phoneHash: shipment.phone_hash });
      if (opted) {
        await updateConversationState(db, { conversationId: leased.id, state: "OPTED_OUT", mode: "bot", handoffReason: null, lastInboundAt: input.now });
        return { ok: true, conversationId: conv.id, state: "OPTED_OUT", replies: [] };
      }
    }

    // Dedupe inbound by (conversation_id, client_id).
    const inbound = await insertMessage(db, {
      conversationId: conv.id,
      sender: "customer",
      body: input.message,
      clientId: input.clientId ?? null,
      meta: input.clientId ? { client_id: input.clientId } : null,
    });
    if (!inbound.inserted && input.clientId) {
      const replies = await getBotRepliesForClientId(db, { conversationId: conv.id, clientId: input.clientId });
      if (replies.length > 0) {
        return { ok: true, conversationId: conv.id, state: leased.state, replies, deduped: true };
      }
      // Crash window: inbound was saved but bot replies were not. Return a safe fallback (never empty).
      const lang = asLanguage(leased.language);
      const fallback =
        leased.state === "OPTED_OUT" ? [safeOptOutReply(lang)] : [safeTeamConfirmReply(lang)];
      return { ok: true, conversationId: conv.id, state: leased.state, replies: fallback, deduped: true };
    }

    const reasonCode = shipment?.reason_code ?? undefined;

    // Run pure engine.
    const engineInputState = toAgentState(leased);
    let engineOut = handleMessage({
      state: engineInputState,
      message: input.message,
      now: input.now,
      reasonCode,
      mode: leased.mode === "human" ? "human" : "bot",
      pincodeCheck: input.pincodeCheck ?? null,
      paymentMode: shipment?.payment_mode ?? null,
      codAmount: shipment?.cod_amount ?? null,
    });

    // Pincode check control: resolve server-side when possible, else return structured "required".
    if (engineOut.control?.type === "check_pincode") {
      const pincode = typeof engineOut.state.context.pincode === "string" ? engineOut.state.context.pincode : null;
      if (pincode) {
        let resolved: PincodeCheck | null = null;
        // If caller already supplied a matching check, use it.
        if (input.pincodeCheck && typeof input.pincodeCheck.serviceable === "boolean") {
          const bound = input.pincodeCheck.pincode;
          if (!bound || bound === pincode) {
            resolved = { serviceable: input.pincodeCheck.serviceable, pincode };
          }
        }
        if (!resolved && input.tmsClient) {
          try {
            const raw = await input.tmsClient.checkPincode(pincode);
            resolved = normalizePincodeCheckResult(pincode, raw);
          } catch {
            // Fail closed: no address write without a known serviceability result.
            resolved = null;
          }
        }
        if (resolved) {
          engineOut = handleMessage({
            state: engineInputState,
            message: input.message,
            now: input.now,
            reasonCode,
            mode: leased.mode === "human" ? "human" : "bot",
            pincodeCheck: resolved,
            paymentMode: shipment?.payment_mode ?? null,
            codAmount: shipment?.cod_amount ?? null,
          });
          // Defensive: never loop; if still unresolved, fall through to "required" handling below.
          if (engineOut.control?.type === "check_pincode") {
            resolved = null;
          }
        }
        if (!resolved) {
          // Cannot resolve now. Persist captured address context/state, no TMS write.
          const safeReplies = engineOut.replies.length > 0 ? engineOut.replies : [t(engineOut.state.language, "handoff")];
          await withTx(db, async (tx) => {
            await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "inbound", detail: { message_id: inbound.row.id } });
            await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "pincode_check_required", detail: { pincode_last3: pincode.slice(-3) } });
            await updateConversationState(tx, {
              conversationId: leased.id,
              state: "AWAIT_DETAILS",
              mode: "bot",
              language: engineOut.state.language,
              context: engineOut.state.context as unknown as Record<string, unknown>,
              attempts: engineOut.state.attempts,
              handoffReason: null,
              lastInboundAt: input.now,
            });
          });
          await insertOutboundMessages(db, { conversationId: leased.id, replies: safeReplies, meta: { kind: "pincode_check_required", pincode_last3: pincode.slice(-3) } });
          return { ok: true, conversationId: leased.id, state: "AWAIT_DETAILS", replies: safeReplies, pincodeCheckRequired: true, pincodeLast3: pincode.slice(-3) };
        }
      } else {
        // Engine asked for pincode check but no pincode in context - fail closed.
        await withTx(db, async (tx) => {
          await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "inbound", detail: { message_id: inbound.row.id } });
          await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "decision", detail: { reason: "pincode_check_missing_pincode" } });
          await updateConversationState(tx, { conversationId: leased.id, state: "HANDOFF", mode: "bot", handoffReason: "pincode_check_missing_pincode", context: engineOut.state.context as unknown as Record<string, unknown>, attempts: engineOut.state.attempts, lastInboundAt: input.now });
        });
        const replies = [safeTerminalErrorReply(engineOut.state.language)];
        await insertOutboundMessages(db, { conversationId: leased.id, replies, meta: { kind: "handoff" } });
        return { ok: true, conversationId: leased.id, state: "HANDOFF", replies, handoffReason: "pincode_check_missing_pincode" };
      }
    }

    // LLM fallback: rules first. Only when rules couldn't decide and no address is expected.
    const addressExpected =
      engineInputState.context.actionType === "address_update" || reasonCode === "ADDRESS_ISSUE";
    const shouldTryLlm =
      engineOut.debug?.reason === "not_understood" &&
      engineOut.actions.length === 0 &&
      !addressExpected &&
      // Names and landmarks can't be masked reliably, so address-like text never leaves the server.
      !looksLikeAddressText(input.message);

    if (shouldTryLlm) {
      const llmConfig = input.llmConfig === undefined ? loadLlmConfigFromEnv() : input.llmConfig;
      if (llmConfig) {
        const llmRes = await classifyIntentWithLlm({
          message: input.message,
          reasonCode: reasonCode ?? null,
          config: llmConfig,
        });
        await logLlmUsage(db, {
          conversationId: leased.id,
          usage: llmRes.usage,
          model: llmRes.model ?? llmConfig.model,
          ok: llmRes.ok,
          error: llmRes.ok ? null : llmRes.error,
        });
        await appendEvent(db, {
          tenantId: leased.tenant_id,
          awb: leased.awb,
          conversationId: leased.id,
          type: "llm_classify",
          detail: {
            ok: llmRes.ok,
            intent: llmRes.ok ? llmRes.value.intent : null,
            error: llmRes.ok ? null : llmRes.error,
            model: llmRes.model ?? llmConfig.model,
          },
        }).catch(() => { /* non-fatal */ });
        if (llmRes.ok) {
          const llmEngineOut = handleMessage({
            state: engineInputState,
            message: input.message,
            now: input.now,
            reasonCode,
            mode: leased.mode === "human" ? "human" : "bot",
            pincodeCheck: input.pincodeCheck ?? null,
            paymentMode: shipment?.payment_mode ?? null,
            codAmount: shipment?.cod_amount ?? null,
            llm: {
              intent: llmRes.value.intent,
              confidence: llmRes.value.confidence,
              dayOffset: llmRes.value.day_offset ?? null,
              slot: llmRes.value.slot ?? null,
            },
          });
          // Use LLM result only if it resolved the ambiguity; otherwise keep rules-only result.
          if (llmEngineOut.debug?.reason !== "not_understood") {
            engineOut = llmEngineOut;
          }
        }
        // LLM down/invalid => rules-only result remains (ask again / handoff by rules).
      }
    }

    // If terminal or human-mode no-op, just persist inbound event and keep state.
    if (engineOut.replies.length === 0 && engineOut.actions.length === 0) {
      await appendEvent(db, {
        tenantId: leased.tenant_id,
        awb: leased.awb,
        conversationId: leased.id,
        type: "inbound_noop",
        detail: { message_id: inbound.row.id, state: engineOut.state.state },
      });
      return { ok: true, conversationId: conv.id, state: engineOut.state.state, replies: [] };
    }

    // Only support at most one TMS action in this minimal turn.
    const tmsActions = engineOut.actions.filter((a) => a.kind !== "handoff");
    const action = tmsActions[0] ?? null;
    if (tmsActions.length > 1) {
      // Unsafe ambiguity; fail closed.
      await withTx(db,async (tx) => {
        await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "inbound", detail: { message_id: inbound.row.id } });
        await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "decision", detail: { reason: "multiple_actions" } });
        await updateConversationState(tx, { conversationId: leased.id, state: "HANDOFF", mode: "bot", handoffReason: "ambiguous_actions", context: engineOut.state.context, attempts: engineOut.state.attempts, lastInboundAt: input.now });
      });
      const replies = [safeTerminalErrorReply(engineOut.state.language)];
      await insertOutboundMessages(db, { conversationId: leased.id, replies, meta: { kind: "handoff" } });
      return { ok: true, conversationId: leased.id, state: "HANDOFF", replies, handoffReason: "ambiguous_actions" };
    }

    // Persist inbound+decision+state (+ outbox intent if any) atomically.
    const planned = await withTx(db,async (tx) => {
      await appendEvent(tx, {
        tenantId: leased.tenant_id,
        awb: leased.awb,
        conversationId: leased.id,
        type: "inbound",
        detail: { message_id: inbound.row.id },
      });

      await appendEvent(tx, {
        tenantId: leased.tenant_id,
        awb: leased.awb,
        conversationId: leased.id,
        type: "decision",
        detail: {
          state: engineOut.state.state,
          action: action?.kind ?? null,
          handoff_reason: engineOut.state.handoffReason ?? null,
        },
      });

      let outboxPlan: ActionInsertResult = { kind: "none" };
      if (action) {
        const postDoneReschedule = engineOut.state.context.rescheduleOfDone === true;
        outboxPlan = await planAndInsertAction(tx, leased, action, { postDoneReschedule });
        if (outboxPlan.kind === "conflicting_outcome") {
          await appendEvent(tx, {
            tenantId: leased.tenant_id,
            awb: leased.awb,
            conversationId: leased.id,
            type: "outbox_conflict",
            detail: { kind: postDoneReschedule ? "reattempt_change" : "outcome" },
          });
        } else if (outboxPlan.kind === "inserted" || outboxPlan.kind === "duplicate") {
          await appendEvent(tx, {
            tenantId: leased.tenant_id,
            awb: leased.awb,
            conversationId: leased.id,
            type: "outbox_intent",
            detail: {
              outbox_id: outboxPlan.outbox.id,
              action: outboxPlan.outbox.action,
              inserted: outboxPlan.kind === "inserted",
            },
          });
        }
      }

      // State persistence: do NOT mark DONE before TMS success when an action exists.
      let persistedState: ConversationStateName = engineOut.state.state;
      let handoffReason: string | null = engineOut.state.handoffReason ?? null;
      if (action) {
        if (action.kind === "opt_out") {
          // STOP is locally effective immediately. TMS opt-out is best-effort via outbox.
          if (leased.tenant_id && shipment?.phone_hash) {
            await upsertOptOut(tx, { tenantId: leased.tenant_id, phoneHash: shipment.phone_hash });
          }
          persistedState = "OPTED_OUT";
          handoffReason = null;
        } else if (outboxPlan.kind === "conflicting_outcome") {
          persistedState = "HANDOFF";
          handoffReason = "conflicting_outcome";
        } else {
          // Keep non-DONE until TMS outcome is known. Preserve context for audit.
          persistedState = "AWAIT_CONFIRM";
          handoffReason = null;
        }
      }

      await updateConversationState(tx, {
        conversationId: leased.id,
        state: persistedState,
        mode: "bot",
        language: engineOut.state.language,
        context: engineOut.state.context as unknown as Record<string, unknown>,
        attempts: engineOut.state.attempts,
        handoffReason,
        lastInboundAt: input.now,
        resolvedAt: persistedState === "DONE" ? input.now : null,
      });

      return { outboxPlan, persistedState, handoffReason };
    });

    // No action: save engine replies and return.
    if (!action) {
      await insertOutboundMessages(db, { conversationId: leased.id, replies: engineOut.replies, meta: { kind: "engine" } });
      return {
        ok: true,
        conversationId: leased.id,
        state: planned.persistedState,
        replies: engineOut.replies,
        handoffReason: planned.handoffReason ?? undefined,
      };
    }

    // Opt-out: locally effective already (opt_outs upserted + conversation OPTED_OUT in tx).
    // Still enqueue/attempt TMS opt_out outbox for retry, but NEVER handoff/pending the conversation.
    if (action.kind === "opt_out") {
      const replies = engineOut.replies.length > 0 ? engineOut.replies : [safeOptOutReply(engineOut.state.language)];
      if (planned.outboxPlan.kind === "inserted" || planned.outboxPlan.kind === "duplicate") {
        const outboxRow = planned.outboxPlan.outbox;
        const alreadyTerminal = planned.outboxPlan.kind === "duplicate" && (outboxRow.status === "done" || outboxRow.status === "failed");
        if (!alreadyTerminal) {
          // Claim atomically so tick cannot execute the same opt-out row concurrently.
          const claimed = await claimOutboxRowById(db, { id: outboxRow.id, now: input.now });
          if (claimed) {
            const exec = input.tmsClient
              ? await executeOutboxRow(input.tmsClient, claimed)
              : ({ ok: false, disposition: "retryable_unknown", reason: "tms_client_unavailable" } as const);
            if (exec.ok) {
              const won = await markOutboxDone(db, { id: claimed.id, claimToken: claimed.claim_token });
              if (won) {
                await appendEvent(db, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "tms_write_ok", detail: { outbox_id: claimed.id, action: claimed.action } });
              }
            } else if (exec.disposition === "terminal_error") {
              const won = await markOutboxFailedTerminal(db, { id: claimed.id, claimToken: claimed.claim_token, error: exec.reason });
              if (won) {
                await appendEvent(db, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "tms_write_terminal_error", detail: { outbox_id: claimed.id, reason: exec.reason } });
              }
            } else {
              const nextRetryAt = nextOutboxRetryAt(Math.max(1, claimed.tries), input.now);
              const won = await markOutboxRetry(db, { id: claimed.id, claimToken: claimed.claim_token, error: exec.reason, nextRetryAt });
              if (won) {
                await appendEvent(db, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "tms_write_pending", detail: { outbox_id: claimed.id, reason: exec.reason, disposition: exec.disposition } });
              }
            }
          }
        }
      } else {
        // No outbox row to retry (unexpected). Local opt-out still stands.
        await appendEvent(db, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "opt_out_local_only", detail: { reason: planned.outboxPlan.kind } });
      }
      await insertOutboundMessages(db, { conversationId: leased.id, replies, meta: { kind: "opt_out" } });
      return { ok: true, conversationId: leased.id, state: "OPTED_OUT", replies };
    }

    // Conflicting outcome: no TMS call.
    if (planned.outboxPlan.kind === "conflicting_outcome") {
      const replies = [safeTerminalErrorReply(engineOut.state.language)];
      await withTx(db,async (tx) => {
        await insertOutboundMessages(tx, { conversationId: leased.id, replies, meta: { kind: "conflicting_outcome" } });
        await updateConversationState(tx, { conversationId: leased.id, state: "HANDOFF", handoffReason: "conflicting_outcome", lastInboundAt: input.now });
      });
      return { ok: true, conversationId: leased.id, state: "HANDOFF", replies, handoffReason: "conflicting_outcome" };
    }

    // Execute TMS after tx commit. Only execute when we actually inserted the intent row (or it already exists).
    if (planned.outboxPlan.kind !== "inserted" && planned.outboxPlan.kind !== "duplicate") {
      const replies = [safeTerminalErrorReply(engineOut.state.language)];
      await insertOutboundMessages(db, { conversationId: leased.id, replies, meta: { kind: "handoff" } });
      await updateConversationState(db, { conversationId: leased.id, state: "HANDOFF", handoffReason: "outbox_missing" });
      return { ok: true, conversationId: leased.id, state: "HANDOFF", replies, handoffReason: "outbox_missing" };
    }

    const outboxRow = planned.outboxPlan.outbox;
    const language = engineOut.state.language;
    // If duplicate intent already completed, don't re-call TMS; return safe success.
    if (planned.outboxPlan.kind === "duplicate" && outboxRow.status === "done") {
      const replies = engineOut.replies.length > 0 ? engineOut.replies : [t(engineOut.state.language, "handoff")];
      const successState: ConversationStateName = engineOut.state.state === "OPTED_OUT" ? "OPTED_OUT" : "DONE";
      await updateConversationState(db, { conversationId: leased.id, state: successState, mode: "bot", handoffReason: null, resolvedAt: input.now, lastInboundAt: input.now });
      await insertOutboundMessages(db, { conversationId: leased.id, replies, meta: { kind: "tms_already_done", outbox_id: outboxRow.id } });
      return { ok: true, conversationId: leased.id, state: successState, replies };
    }
    if (planned.outboxPlan.kind === "duplicate" && outboxRow.status === "failed") {
      const replies = [safeTerminalErrorReply(engineOut.state.language)];
      await updateConversationState(db, { conversationId: leased.id, state: "HANDOFF", mode: "bot", handoffReason: "tms_terminal_error", lastInboundAt: input.now });
      await insertOutboundMessages(db, { conversationId: leased.id, replies, meta: { kind: "tms_already_failed", outbox_id: outboxRow.id } });
      return { ok: true, conversationId: leased.id, state: "HANDOFF", replies, handoffReason: "tms_terminal_error" };
    }

    // Claim the row atomically before calling TMS so tick cannot execute the same intent concurrently.
    // All subsequent status writes are fenced by this claim token.
    const claimed = await claimOutboxRowById(db, { id: outboxRow.id, now: input.now });
    if (!claimed) {
      return outboxOwnedElsewhereResult(db, {
        conversationId: leased.id,
        outboxId: outboxRow.id,
        language,
        preferredReplies: engineOut.replies,
      });
    }

    const exec = input.tmsClient
      ? await executeOutboxRow(input.tmsClient, claimed)
      : ({ ok: false, disposition: "retryable_unknown", reason: "tms_client_unavailable" } as const);

    if (exec.ok) {
      const replies = engineOut.replies.length > 0 ? engineOut.replies : [t(language, "handoff")];
      const successState: ConversationStateName = engineOut.state.state === "OPTED_OUT" ? "OPTED_OUT" : "DONE";
      const committed = await withTx(db, async (tx) => {
        const won = await markOutboxDone(tx, { id: claimed.id, claimToken: claimed.claim_token });
        if (!won) return false;
        await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "tms_write_ok", detail: { outbox_id: claimed.id, action: claimed.action } });
        await updateConversationState(tx, { conversationId: leased.id, state: successState, mode: "bot", context: engineOut.state.context as unknown as Record<string, unknown>, attempts: engineOut.state.attempts, handoffReason: null, resolvedAt: input.now, lastInboundAt: input.now });
        await insertOutboundMessages(tx, { conversationId: leased.id, replies, meta: { kind: "tms_success", outbox_id: claimed.id } });
        return true;
      });
      if (!committed) {
        return outboxOwnedElsewhereResult(db, { conversationId: leased.id, outboxId: claimed.id, language, preferredReplies: engineOut.replies });
      }
      return { ok: true, conversationId: leased.id, state: successState, replies };
    }

    // Failure handling.
    if (exec.disposition === "terminal_error") {
      const replies = [safeTerminalErrorReply(language)];
      const committed = await withTx(db, async (tx) => {
        const won = await markOutboxFailedTerminal(tx, { id: claimed.id, claimToken: claimed.claim_token, error: exec.reason });
        if (!won) return false;
        await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "tms_write_terminal_error", detail: { outbox_id: claimed.id, reason: exec.reason } });
        await updateConversationState(tx, { conversationId: leased.id, state: "HANDOFF", mode: "bot", handoffReason: "tms_terminal_error", lastInboundAt: input.now });
        await insertOutboundMessages(tx, { conversationId: leased.id, replies, meta: { kind: "tms_terminal_error", outbox_id: claimed.id } });
        return true;
      });
      if (!committed) {
        return outboxOwnedElsewhereResult(db, { conversationId: leased.id, outboxId: claimed.id, language, preferredReplies: engineOut.replies });
      }
      return { ok: true, conversationId: leased.id, state: "HANDOFF", replies, handoffReason: "tms_terminal_error" };
    }

    // retryable_unknown / retryable_error: keep outbox pending for retry, but do NOT claim success.
    const nextRetryAt = nextOutboxRetryAt(Math.max(1, claimed.tries), input.now);
    const replies = [safeTeamConfirmReply(language)];
    const committed = await withTx(db, async (tx) => {
      const won = await markOutboxRetry(tx, { id: claimed.id, claimToken: claimed.claim_token, error: exec.reason, nextRetryAt });
      if (!won) return false;
      await appendEvent(tx, { tenantId: leased.tenant_id, awb: leased.awb, conversationId: leased.id, type: "tms_write_pending", detail: { outbox_id: claimed.id, reason: exec.reason, disposition: exec.disposition } });
      await updateConversationState(tx, { conversationId: leased.id, state: "HANDOFF", mode: "bot", handoffReason: "tms_pending", lastInboundAt: input.now });
      await insertOutboundMessages(tx, { conversationId: leased.id, replies, meta: { kind: "tms_pending", outbox_id: claimed.id } });
      return true;
    });
    if (!committed) {
      return outboxOwnedElsewhereResult(db, { conversationId: leased.id, outboxId: claimed.id, language, preferredReplies: engineOut.replies });
    }
    return { ok: true, conversationId: leased.id, state: "HANDOFF", replies, handoffReason: "tms_pending" };
  } finally {
    await releaseConversationLease(db, { conversationId: conv.id, lockedUntil: leased.locked_until }).catch(() => {
      // lease will expire; do not throw masking original result
    });
  }
}

/**
 * Response when an inline turn loses the outbox claim (another worker owns or finished it).
 * Performs no writes; returns a safe non-empty reply based on the row's current status.
 */
async function outboxOwnedElsewhereResult(
  db: Db,
  input: {
    conversationId: string;
    outboxId: number;
    language: Language;
    preferredReplies?: string[];
  },
): Promise<HandleInboundResult> {
  const current = await getOutboxRowById(db, input.outboxId);
  if (current?.status === "done") {
    const state: ConversationStateName = current.action === "opt_out" ? "OPTED_OUT" : "DONE";
    const fallback = current.action === "opt_out" ? safeOptOutReply(input.language) : safeConfirmedReply(input.language);
    return {
      ok: true,
      conversationId: input.conversationId,
      state,
      replies: input.preferredReplies && input.preferredReplies.length > 0 ? input.preferredReplies : [fallback],
    };
  }
  if (current?.status === "failed") {
    return {
      ok: true,
      conversationId: input.conversationId,
      state: "HANDOFF",
      handoffReason: "tms_terminal_error",
      replies: [safeTerminalErrorReply(input.language)],
    };
  }
  if (current?.action === "opt_out") {
    return {
      ok: true,
      conversationId: input.conversationId,
      state: "OPTED_OUT",
      replies: input.preferredReplies && input.preferredReplies.length > 0 ? input.preferredReplies : [safeOptOutReply(input.language)],
    };
  }
  return {
    ok: true,
    conversationId: input.conversationId,
    state: "AWAIT_CONFIRM",
    replies: [safeTeamConfirmReply(input.language)],
  };
}

export type ProcessOutboxBatchResult = {
  claimed: number;
  done: number;
  retryScheduled: number;
  failed: number;
};

async function loadConversationLang(db: Pick<Pool, "query">, conversationId: string | null): Promise<Language> {
  if (!conversationId) return "en";
  const res = await db.query<{ language: string | null }>(`select language from conversations where id = $1 limit 1`, [conversationId]);
  return asLanguage(res.rows[0]?.language ?? "en");
}

async function finalizeOutboxConversation(
  db: Db,
  row: OutboxRow,
  input: { state: ConversationStateName; handoffReason?: string | null; reply: string; eventType: string; eventDetail?: Record<string, unknown>; now: Date },
): Promise<void> {
  if (!row.conversation_id) return;
  await withTx(db, async (tx) => {
    const convRes = await tx.query<{ state: string; mode: string; handoff_reason: string | null }>(
      `select state, mode, handoff_reason from conversations where id = $1 limit 1 for update`,
      [row.conversation_id],
    );
    const conv = convRes.rows[0];
    if (!conv) return;

    // Never override human-owned conversations.
    if (conv.mode === "human") return;
    // Don't resurrect/contradict terminal local states.
    if (conv.state === "OPTED_OUT" || conv.state === "CLOSED") return;

    // Only reconcile conversations still waiting on this TMS outcome (or pending-noted handoff).
    const canReconcile =
      conv.state === "AWAIT_CONFIRM" ||
      (conv.state === "HANDOFF" && conv.handoff_reason === "tms_pending");
    if (!canReconcile) return;

    // Idempotency: avoid duplicate reconciliation reply for the same outbox row.
    const existingReply = await tx.query(
      `select 1 from messages
       where conversation_id = $1 and sender = 'bot' and (meta->>'outbox_id') = $2
       limit 1`,
      [row.conversation_id, String(row.id)],
    );
    const alreadyReplied = (existingReply.rowCount ?? 0) > 0;

    await appendEvent(tx, {
      tenantId: row.tenant_id,
      awb: row.awb,
      conversationId: row.conversation_id,
      type: input.eventType,
      detail: { outbox_id: row.id, action: row.action, ...(input.eventDetail ?? {}) },
    });
    await updateConversationState(tx, {
      conversationId: row.conversation_id!,
      state: input.state,
      handoffReason: input.handoffReason ?? null,
      resolvedAt: input.state === "DONE" || input.state === "OPTED_OUT" ? input.now : null,
    });
    if (!alreadyReplied) {
      await insertOutboundMessages(tx, {
        conversationId: row.conversation_id!,
        replies: [input.reply],
        meta: { kind: input.eventType, outbox_id: row.id },
      });
    }
  });
}

async function resolveTmsClientForOutboxRow(
  _db: DbQueryer,
  row: OutboxRow,
  fallback: TmsClient | null | undefined,
): Promise<{ client: TmsClient | null; lookupError?: boolean }> {
  const env = getEnv();
  if (row.tenant_id) {
    let key: string | null = null;
    try {
      key = await getTenantApiKey(row.tenant_id);
    } catch {
      return { client: null, lookupError: true };
    }
    if (key) {
      return {
        client: createTmsClient({
          baseUrl: env.TMS_BASE_URL,
          apiKey: key,
          tenantId: row.tenant_id,
          limiter: createDbRateLimiter(),
        }),
      };
    }
    // Tenant-scoped row without stored usable key: allow only env-single-tenant fallback.
    const envTenantId = env.TMS_API_KEY ? tenantIdFromApiKey(env.TMS_API_KEY) : null;
    if (fallback && envTenantId && row.tenant_id === envTenantId) return { client: fallback };
    return { client: null };
  }
  // No tenant scope (legacy row) => use fallback env client.
  return { client: fallback ?? null };
}

export async function processOutboxBatch(input: {
  limit: number;
  now: Date;
  db?: Db;
  tmsClient?: TmsClient | null;
}): Promise<ProcessOutboxBatchResult> {
  const db = input.db ?? getPool();
  const claimed = await claimOutboxBatch(db, { limit: input.limit, now: input.now });
  let done = 0;
  let retryScheduled = 0;
  let failed = 0;

  for (const row of claimed) {
    const resolved = await resolveTmsClientForOutboxRow(db, row, input.tmsClient);
    if (!resolved.client) {
      if (resolved.lookupError) {
        const nextRetryAt = nextOutboxRetryAt(row.tries, input.now);
        const won = await markOutboxRetry(db, {
          id: row.id,
          claimToken: row.claim_token,
          error: "tenant_key_lookup_error",
          nextRetryAt,
        });
        if (won) retryScheduled += 1;
        continue;
      }
      // Missing tenant credential is operator/config issue; don't spin forever.
      const failedWon = await markOutboxFailedTerminal(db, {
        id: row.id,
        claimToken: row.claim_token,
        error: "missing_tenant_tms_client",
      });
      if (!failedWon) continue;
      const lang = await loadConversationLang(db, row.conversation_id);
      await finalizeOutboxConversation(db, row, {
        state: "HANDOFF",
        handoffReason: "tms_terminal_error",
        reply: safeTerminalErrorReply(lang),
        eventType: "tms_write_terminal_error_batch",
        eventDetail: { reason: "missing_tenant_tms_client" },
        now: input.now,
      }).catch(() => {/* best effort */});
      failed += 1;
      continue;
    }
    const tmsClient = resolved.client;

    const exec = await executeOutboxRow(tmsClient, row);
    if (exec.ok) {
      const won = await markOutboxDone(db, { id: row.id, claimToken: row.claim_token });
      if (!won) continue; // claim was superseded; the new owner is responsible for finalization
      // Best-effort: reconcile conversation if inline path crashed after tx commit.
      const successState: ConversationStateName = row.action === "opt_out" ? "OPTED_OUT" : "DONE";
      const lang = await loadConversationLang(db, row.conversation_id);
      // Use safe generic confirmation (we don't have full context); better than lying "team will confirm" after success.
      const safeReply = row.action === "opt_out" ? safeOptOutReply(lang) : safeConfirmedReply(lang);
      await finalizeOutboxConversation(db, row, {
        state: successState,
        handoffReason: null,
        reply: safeReply,
        eventType: "tms_write_ok_batch",
        now: input.now,
      }).catch(() => {
        /* best effort; outbox is source of truth */
      });
      done += 1;
      continue;
    }
    // Give up after 8 tries and hand to a human. Opt-outs keep retrying: they must reach the TMS.
    if (exec.disposition === "terminal_error" || (row.tries >= 8 && row.action !== "opt_out")) {
      const won = await markOutboxFailedTerminal(db, { id: row.id, claimToken: row.claim_token, error: exec.reason });
      if (!won) continue; // claim was superseded; do not finalize someone else's row
      const lang = await loadConversationLang(db, row.conversation_id);
      await finalizeOutboxConversation(db, row, {
        state: "HANDOFF",
        handoffReason: "tms_terminal_error",
        reply: safeTerminalErrorReply(lang),
        eventType: "tms_write_terminal_error_batch",
        eventDetail: { reason: exec.reason },
        now: input.now,
      }).catch(() => {/* best effort */});
      failed += 1;
      continue;
    }
    // retryable_unknown or retryable_error
    const nextRetryAt = nextOutboxRetryAt(row.tries, input.now);
    const won = await markOutboxRetry(db, { id: row.id, claimToken: row.claim_token, error: exec.reason, nextRetryAt });
    if (won) retryScheduled += 1;
  }

  return { claimed: claimed.length, done, retryScheduled, failed };
}
