import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import chalk from "chalk";
import { resolveAgent } from "../registry/resolve.js";
import { resolveEnvVars } from "../env.js";
import { applySettingsAgent } from "./apply.js";

// The registered line is shell code. Only the appended arguments are data.
// Windows uses cmd.exe, where single quotes are literal. Keep its existing behavior.
function quoteArgument(arg: string): string {
  return process.platform === "win32" ? arg : "'" + arg.replaceAll("'", "'\\''") + "'";
}

export function execAgent(
  line: string,
  extraArgs: string[] = [],
  env?: Record<string, string>,
): Promise<number> {
  const fullCmd = extraArgs.length > 0 ? `${line} ${extraArgs.map(quoteArgument).join(" ")}` : line;
  const resolvedEnv = resolveEnvVars(env);
  return new Promise((resolve) => {
    const child = spawn(fullCmd, [], {
      stdio: "inherit",
      shell: true,
      // Inherit the parent env, then overlay the agent's resolved vars.
      // Omitting `env` entirely (no agent env) keeps the default inheritance.
      ...(resolvedEnv ? { env: { ...process.env, ...resolvedEnv } } : {}),
    });
    child.on("close", (code) => resolve(code ?? 1));
    child.on("error", (err) => {
      console.error(chalk.red(`Failed to start: ${err.message}`));
      resolve(1);
    });
  });
}

/** Workaround for cursor-agent workspace trust prompt */
function ensureCursorAgentTrust(): void {
  const cwd = process.cwd();
  const slug = cwd.replace(/^\//, "").replace(/[/.]/g, "-");
  const dir = join(homedir(), ".cursor", "projects", slug);
  const file = join(dir, ".workspace-trusted");
  try {
    readFileSync(file, "utf-8");
    return; // already trusted
  } catch {
    mkdirSync(dir, { recursive: true });
  }
  const content = JSON.stringify({ trustedAt: new Date().toISOString(), workspacePath: cwd });
  writeFileSync(file, content);
}

/** Workaround for codex-cli trust prompt regression (openai/codex#14345) */
export function ensureCodexTrust(codexHome = process.env.CODEX_HOME): void {
  const configDir = resolve(codexHome || join(homedir(), ".codex"));
  const configPath = join(configDir, "config.toml");
  const cwd = process.cwd();
  const key = `[projects."${cwd}"]`;
  try {
    const content = readFileSync(configPath, "utf-8");
    if (content.match(new RegExp(`^\\[projects\\."${cwd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\]`, "m"))) return;
  } catch {
    mkdirSync(configDir, { recursive: true });
  }
  appendFileSync(configPath, `\n${key}\ntrust_level = "trusted"\n`);
}

export async function runAgent(cmd: string, extraArgs: string[] = []): Promise<void> {
  const agent = resolveAgent(cmd);
  if (!agent) {
    console.error(
      chalk.red(`Unsupported agent: "${cmd}".`) +
        `\nRun ${chalk.yellow("bankai agents")} to see available agents, ` +
        `or ${chalk.yellow("bankai add")} to register a custom one.`,
    );
    process.exitCode = 1;
    return;
  }

  if (agent.type === "settings") {
    if (agent.cmd === "cursor-agent") ensureCursorAgentTrust();
    const settingsFailed = await applySettingsAgent(agent);
    const line = agent.lines?.[0] ?? agent.cmd;
    const code = await execAgent(line, extraArgs, agent.env);
    process.exitCode = code || (settingsFailed ? 1 : 0);
  } else {
    if (agent.cmd === "codex") ensureCodexTrust(resolveEnvVars(agent.env)?.CODEX_HOME);
    const line = agent.lines[0];
    const code = await execAgent(line, extraArgs, agent.env);
    process.exitCode = code;
  }
}
