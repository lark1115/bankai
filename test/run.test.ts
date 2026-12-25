import { describe, expect, it } from "vitest";
import { execAgent } from "../src/commands/run.js";

describe.skipIf(process.platform === "win32")("execAgent on POSIX", () => {
  it("passes each argument literally while evaluating the registered command", async () => {
    const args = [
      "--name", "two words", "it's 'quoted'", '"double"', "$HOME", "`echo expanded`",
      ";", "(group)", "line\nbreak", "日本語", "", "-leading",
    ];
    const line = `cd . && node -e 'require("node:assert/strict").deepEqual(process.argv.slice(1), JSON.parse(process.env.EXPECTED))' -- "$LABEL"`;
    expect(await execAgent(line, args, {
      LABEL: "registered value",
      EXPECTED: JSON.stringify(["registered value", ...args]),
    })).toBe(0);
  });

  it("preserves the exit code with no extra arguments", async () => {
    expect(await execAgent("exit 17")).toBe(17);
  });
});
