import { describe, expect, it } from "vitest";
import { detectAbuse, detectPromiseRequest, detectPrepaidIntent, detectReturnIntent, detectRescheduleIntent, hasActionableContent } from "./parse";

describe("abuse/promise/intent parsing", () => {
  it("detects abusive language", () => {
    expect(detectAbuse("you idiots are useless")).toBe(true);
    expect(detectAbuse("stupid delivery")).toBe(true);
    expect(detectAbuse("please reschedule")).toBe(false);
  });

  it("detects actionable content", () => {
    expect(hasActionableContent("tomorrow evening")).toBe(true);
    expect(hasActionableContent("I want prepaid")).toBe(true);
    expect(hasActionableContent("return it")).toBe(true);
    expect(hasActionableContent("you idiots")).toBe(false);
  });

  it("detects promise requests", () => {
    expect(detectPromiseRequest("give me a refund now")).toBe(true);
    expect(detectPromiseRequest("can I get discount or free delivery?")).toBe(true);
    expect(detectPromiseRequest("deliver at exact 5:37 pm")).toBe(true);
    expect(detectPromiseRequest("tomorrow evening please")).toBe(false);
  });

  it("detects prepaid/reschedule/return intents", () => {
    expect(detectPrepaidIntent("I will pay online")).toBe(true);
    expect(detectRescheduleIntent("please reschedule")).toBe(true);
    expect(detectReturnIntent("cancel and return it")).toBe(true);
  });
});
