import { describe, expect, it } from "vitest";
import { mergeServerMessages, type MergeableChatMessage } from "./chat-merge";

const msg = (id: string, overrides: Partial<MergeableChatMessage> = {}): MergeableChatMessage => ({
  id,
  sender: "bot",
  body: `m${id}`,
  created_at: "2026-12-25T08:00:00.000Z",
  ...overrides,
});

describe("mergeServerMessages", () => {
  it("appends only new server messages and keeps local pending/failed messages", () => {
    const prev: MergeableChatMessage[] = [
      msg("1"),
      msg("2"),
      msg("local_c1", { sender: "customer", body: "hi", clientId: "c1", pending: true }),
      msg("local_c0", { sender: "customer", body: "retry me", clientId: "c0", failed: true }),
    ];
    const incoming: MergeableChatMessage[] = [msg("2"), msg("3"), msg("4", { sender: "customer", body: "hi", client_id: "c1" })];
    const merged = mergeServerMessages(prev, incoming);
    expect(merged.map((m) => m.id)).toEqual(["1", "2", "3", "4", "local_c0"]);
  });

  it("does not duplicate server messages across incremental polls", () => {
    const prev = [msg("1"), msg("2")];
    const merged = mergeServerMessages(prev, []);
    expect(merged.map((m) => m.id)).toEqual(["1", "2"]);
  });

  it("sorts confirmed messages numerically", () => {
    const merged = mergeServerMessages([msg("2"), msg("10")], [msg("3")]);
    expect(merged.map((m) => m.id)).toEqual(["2", "3", "10"]);
  });

  it("drops a local message once the server echoes its client_id", () => {
    const prev = [msg("local_abc", { sender: "customer", body: "yes", clientId: "abc", pending: false })];
    const merged = mergeServerMessages(prev, [msg("9", { sender: "customer", body: "yes", client_id: "abc" })]);
    expect(merged.map((m) => m.id)).toEqual(["9"]);
  });
});
