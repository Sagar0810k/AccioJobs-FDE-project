import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({ getPool: vi.fn() }));
vi.mock("./tms-runtime", () => ({ createTenantTmsRuntime: vi.fn() }));
vi.mock("./sync-db", () => ({
  ensureTenant: vi.fn(),
  upsertShipment: vi.fn(),
  upsertTenantApiKey: vi.fn(),
  getTenantApiKey: vi.fn(),
}));
vi.mock("./conversation-repo", () => ({
  createConversation: vi.fn(),
  getConversationById: vi.fn(),
  getConversationByTenantNdr: vi.fn(),
  insertMessage: vi.fn(),
  listMessages: vi.fn(),
}));
vi.mock("./orchestrator", () => ({ handleInboundMessage: vi.fn() }));
vi.mock("@/lib/env", () => ({ getEnv: vi.fn(() => ({ TMS_BASE_URL: "https://tms.example" })) }));

import { loadNdrShipmentFromTms, startOrGetConversationForNdr, handleEvalConversationMessage } from "./eval";
import { upsertShipment, upsertTenantApiKey, getTenantApiKey } from "./sync-db";
import { createConversation, getConversationByTenantNdr, insertMessage, listMessages, getConversationById } from "./conversation-repo";
import { handleInboundMessage } from "./orchestrator";

describe("eval service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loadNdrShipmentFromTms finds matching AWB", async () => {
    const tmsClient = {
      listNdrs: vi.fn().mockResolvedValue({
        items: [
          { awb: "OTHER", ndr_id: "n1", reason_code: "CUSTOMER_UNREACHABLE" },
          { awb: "AWB1", ndr_id: "n2", reason_code: "ADDRESS_ISSUE", customer: { preferred_language: "hi" }, address: { city: "Delhi", pincode: "110001" } },
        ],
      }),
    };
    const row = await loadNdrShipmentFromTms({ awb: "AWB1", tmsClient, tenantId: "t1" });
    expect(row?.ndrId).toBe("n2");
    expect(row?.reasonCode).toBe("ADDRESS_ISSUE");
    expect(row?.preferredLanguage).toBe("hi");
    expect(row?.city).toBe("Delhi");
  });

  it("startOrGetConversationForNdr returns existing conversation for same NDR", async () => {
    const tmsClient = {
      listNdrs: vi.fn().mockResolvedValue({
        items: [{ awb: "AWB1", ndr_id: "ndr-1", reason_code: "CUSTOMER_UNREACHABLE", customer: { preferred_language: "en" } }],
      }),
    };
    (getConversationByTenantNdr as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "conv-existing", public_token: "tok-existing" });
    (listMessages as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { sender: "bot", body: "Opening message" },
    ]);

    const db = { connect: vi.fn() } as unknown as import("pg").Pool;
    const result = await startOrGetConversationForNdr({ awb: "AWB1", tmsApiKey: "k", tmsClient, db });

    expect(result).toEqual({
      conversationId: "conv-existing",
      chatUrl: "/c/tok-existing",
      messages: [{ text: "Opening message" }],
    });
    expect(upsertTenantApiKey).toHaveBeenCalled();
    expect(upsertShipment).toHaveBeenCalled();
    expect(createConversation).not.toHaveBeenCalled();
    expect(insertMessage).not.toHaveBeenCalled();
  });

  it("startOrGetConversationForNdr creates conversation and opening message when new", async () => {
    const tmsClient = {
      listNdrs: vi.fn().mockResolvedValue({
        items: [{ awb: "AWB2", ndr_id: "ndr-2", reason_code: "CUSTOMER_UNREACHABLE", customer: { preferred_language: "en" } }],
      }),
    };
    (getConversationByTenantNdr as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const tx = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    };
    const db = { connect: vi.fn().mockResolvedValue(tx) } as unknown as import("pg").Pool;
    (createConversation as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "conv-new", public_token: "tok-new" });
    (insertMessage as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ inserted: true });

    const result = await startOrGetConversationForNdr({ awb: "AWB2", tmsApiKey: "k", tmsClient, db });

    expect(result.conversationId).toBe("conv-new");
    expect(result.chatUrl).toBe("/c/tok-new");
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.text.length ?? 0).toBeGreaterThan(0);
    expect(createConversation).toHaveBeenCalled();
    expect(insertMessage).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      conversationId: "conv-new",
      sender: "bot",
    }));
    expect(tx.query).toHaveBeenCalledWith("begin");
    expect(tx.query).toHaveBeenCalledWith("commit");
  });

  it("startOrGetConversationForNdr uses current TMS NDR, not a stale AWB conversation", async () => {
    const tmsClient = {
      listNdrs: vi.fn().mockResolvedValue({
        items: [{ awb: "AWB-REPEAT", ndr_id: "ndr-new", reason_code: "CUSTOMER_UNREACHABLE", customer: { preferred_language: "en" } }],
      }),
    };
    (getConversationByTenantNdr as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    (createConversation as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "conv-for-new-ndr", public_token: "tok-new-ndr" });
    (insertMessage as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ inserted: true });
    const tx = { query: vi.fn().mockResolvedValue({ rows: [] }), release: vi.fn() };
    const db = {
      // Simulates the old AWB-level fast path result that must NOT win over the current NDR.
      query: vi.fn().mockResolvedValue({ rows: [{ id: "conv-stale-old-ndr" }] }),
      connect: vi.fn().mockResolvedValue(tx),
    } as unknown as import("pg").Pool;

    const result = await startOrGetConversationForNdr({ awb: "AWB-REPEAT", tmsApiKey: "k", tmsClient, db });

    expect(tmsClient.listNdrs).toHaveBeenCalled();
    expect(result.conversationId).toBe("conv-for-new-ndr");
    expect(createConversation).toHaveBeenCalledWith(tx, expect.objectContaining({ awb: "AWB-REPEAT", ndrId: "ndr-new" }));
  });

  it("handleEvalConversationMessage returns this turn replies", async () => {
    (getConversationById as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "conv-1", tenant_id: "tenant-1" });
    (getTenantApiKey as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("tms-key");
    (handleInboundMessage as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      replies: ["Reply 1", "Reply 2"],
    });

    const db = {} as import("pg").Pool;
    const res = await handleEvalConversationMessage({ conversationId: "conv-1", text: "hello", db, now: new Date("2026-12-24T10:00:00Z") });

    expect(res).toEqual({ ok: true, messages: [{ text: "Reply 1" }, { text: "Reply 2" }] });
    expect(handleInboundMessage).toHaveBeenCalledWith(expect.objectContaining({
      conversationId: "conv-1",
      message: "hello",
      db,
      tmsClient: expect.any(Object),
    }));
  });
});
