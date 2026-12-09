import { describe, expect, it } from "vitest";
import { describeOperationsError } from "../src/operations/errors";

describe("operations error handling", () => {
  it.each([
    ["23P01","arbitrary constraint details","refresh","conflicts"],
    ["PT409","STALE_RESERVATION","refresh","changed"],
    ["PT409","STALE_ROOM","refresh","changed"],
    ["PT409","STALE_INVENTORY","refresh","changed"],
    ["40001","serialization failure","refresh","changed"],
    ["40P01","deadlock detected","refresh","changed"],
    ["23514","ACTIVE_RELEASE_REQUIRED","refresh","Security"],
    ["23514","ROOM_RESTRICTED","refresh","safety restriction"],
    ["23514","INVALID_FLAG_REASON","correct-input","valid safety"],
    ["23505","REQUEST_KEY_CONFLICT","correct-input","different details"],
    ["42501","OPERATIONS_FORBIDDEN","reauthenticate","Access denied"],
    ["57014","statement timeout","check-status","could not be confirmed"],
  ] as const)("maps %s %s to safe recovery", (code,message,recovery,word) => {
    const result=describeOperationsError({code,message,details:"private reservation ID 123"});
    expect(result.recovery).toBe(recovery);
    expect(result.message).toContain(word);
    expect(result.message).not.toContain("private reservation ID");
  });
  it("does not disclose unknown errors or assume an ambiguous write failed", () => {
    expect(describeOperationsError(new Error("secret connection details"))).toEqual({
      message:"The operation could not be confirmed. Refresh to check its status before retrying.",
      recovery:"check-status",
    });
    expect(describeOperationsError(null).recovery).toBe("check-status");
  });
});
