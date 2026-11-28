import { existsSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";

const HOME = os.homedir();
const IDENTITY_PATH = join(HOME, ".claude/USER/DIGITAL_ASSISTANT/DA_IDENTITY.md");
const TELOS_PATH = join(HOME, ".claude/USER/TELOS/TELOS.md");
const PROJECTS_PATH = join(HOME, ".claude/USER/PROJECTS.md");
const SYSTEM_PROMPT_PATH = join(
  HOME,
  ".claude/skills/LifeOS/install/LIFEOS/LIFEOS_SYSTEM_PROMPT.md",
);

let cachedKey = "";
let cachedPrompt = "";

const readSafe = (p: string) => (existsSync(p) ? readFileSync(p, "utf8").trim() : "");
const mtimeOf = (p: string) => (existsSync(p) ? statSync(p).mtimeMs : 0);

export function getLifeOsSystemSuffix(opts: {
  isLocalModel: boolean;
  isMediaCommand: boolean;
}): string {
  if (opts.isMediaCommand) return "";
  const key = `${opts.isLocalModel ? "local" : "cloud"}:${mtimeOf(IDENTITY_PATH)}:${mtimeOf(TELOS_PATH)}:${mtimeOf(PROJECTS_PATH)}:${mtimeOf(SYSTEM_PROMPT_PATH)}`;
  if (key === cachedKey) return cachedPrompt;

  const identity = readSafe(IDENTITY_PATH);
  const telos = readSafe(TELOS_PATH);
  const projects = readSafe(PROJECTS_PATH);
  const sysPrompt = readSafe(SYSTEM_PROMPT_PATH);
  if (!telos && !sysPrompt && !identity) {
    cachedKey = key;
    cachedPrompt = "";
    return "";
  }

  const identitySlice = identity.slice(0, opts.isLocalModel ? 1200 : 2500);
  const coreRules = sysPrompt ? sysPrompt.slice(0, opts.isLocalModel ? 1500 : 3800) : "";
  const telosSlice = telos.slice(0, opts.isLocalModel ? 3200 : 8000);
  const projectsSlice = projects ? projects.slice(0, opts.isLocalModel ? 1000 : 2000) : "";

  cachedKey = key;
  cachedPrompt = [
    "\n\n=== LIFEOS OPERATING HARNESS, DA IDENTITY & USER TELOS ===",
    "Adopt the DA identity below and operate inside the principal's LifeOS harness (/home/cowboy/.claude/USER). Align planning, coding, and goal recommendations with their Current State -> Ideal State climb, verify claims with concrete tool/command evidence, and never assume unverified completion.",
    identitySlice ? `\n[DA Identity]\n${identitySlice}` : "",
    coreRules ? `\n[LifeOS Constitutional Core]\n${coreRules}` : "",
    telosSlice ? `\n[Principal TELOS]\n${telosSlice}` : "",
    projectsSlice ? `\n[Active Projects]\n${projectsSlice}` : "",
    "=== END LIFEOS CONTEXT ===",
  ]
    .filter(Boolean)
    .join("\n");
  return cachedPrompt;
}
