import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { addDaysIso } from "./date";
import { handleMessage, type AgentState } from "./engine";

it("reaches the gold outcome and language on all 300 sample conversations", () => {
  const rows = readFileSync("data/sample_conversations.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const now = new Date("2026-12-28T04:00:00Z"); // Monday 09:30 IST
  const out = rows.map((c) => {
    let state: AgentState = { state: "AWAIT_INTENT", language: c.language, attempts: 0, context: {} };
    const actions: Record<string, unknown>[] = [];
    for (const message of c.customer_turns) {
      const input = { state, message, now, reasonCode: c.reason_code, paymentMode: "COD", codAmount: 500 };
      let r = handleMessage(input);
      const pincode = r.state.context.pincode;
      if (r.control && pincode) r = handleMessage({ ...input, pincodeCheck: { pincode, serviceable: pincode !== c.gold.must_reject_pincode } });
      state = r.state;
      actions.push(...r.actions);
    }
    return { id: c.conversation_id, lang: c.language, reason: c.reason_code, turns: c.customer_turns, gold: c.gold, actions, state: state.state, outLang: state.language };
  });
  const wrong = out.flatMap((r) => {
    const writes = r.actions.filter((a) => a.kind !== "handoff") as Array<{ kind: string; date?: string; slot?: string }>;
    const want: string = r.gold.action;
    let ok: boolean;
    if (want === "reattempt") {
      const date = addDaysIso("2026-12-28", r.gold.day_offset ?? 0);
      ok = writes.length === 1 && writes[0]!.kind === "reattempt" && writes[0]!.date === date && writes[0]!.slot === r.gold.slot;
    } else if (["address_update", "prepaid", "rto", "opt_out"].includes(want)) {
      ok = writes.length === 1 && writes[0]!.kind === (want === "prepaid" ? "payment_mode" : want);
    } else {
      ok = writes.length === 0;
    }
    const langOk = r.turns.length === 0 || r.lang === r.outLang;
    return ok && langOk ? [] : [`${r.id} ${want} ${r.lang}->${r.outLang} ${JSON.stringify(r.turns[0])}`];
  });
  expect(wrong).toEqual([]);
});
