import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { handleMessage, type AgentState } from "./engine";
import { detectOptOut } from "./parse";

const cases = readFileSync("data/sample_conversations.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l))
  .filter((c) => c.gold.action === "address_update");

describe("gold address write-backs", () => {
  it("sends exactly the gold address for every case", () => {
    const wrong = cases.flatMap((c) => {
      let state: AgentState = { state: "AWAIT_INTENT", language: c.language, attempts: 0, context: {} };
      let got: unknown = null;
      for (const message of c.customer_turns) {
        const input = { state, message, now: new Date("2026-12-28T04:00:00Z"), reasonCode: c.reason_code };
        let out = handleMessage(input);
        const pincode = out.state.context.pincode;
        if (out.control && pincode) {
          out = handleMessage({ ...input, pincodeCheck: { pincode, serviceable: pincode !== c.gold.must_reject_pincode } });
        }
        state = out.state;
        const a = out.actions.find((x) => x.kind === "address_update");
        if (a?.kind === "address_update") got = [a.line1, a.landmark, a.pincode];
      }
      const want = [c.gold.line1, c.gold.landmark, c.gold.pincode];
      return JSON.stringify(got) === JSON.stringify(want) ? [] : [`${c.conversation_id} ${JSON.stringify(got)}`];
    });
    expect(wrong).toEqual([]);
  });
});

describe("opt-out phrases", () => {
  it.each(["मुझे मैसेज मत भेजो", "mujhe msg mat karo", "எனக்கு மெசேஜ் அனுப்பாதீர்கள்"])("%s", (m) => {
    expect(detectOptOut(m)).toBe(true);
  });
});
