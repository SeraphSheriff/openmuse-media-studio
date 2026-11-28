import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, watch } from "node:fs";
import os from "node:os";
import { extname, join, resolve } from "node:path";

const HOME = os.homedir();
const STATVS_CLI = join(HOME, ".claude/skills/LifeOS/install/LIFEOS/STATVS/Statvs.ts");
const USER_STATVS_DIR = join(HOME, ".claude/USER/STATVS");
const LOCAL_MIRROR = join(USER_STATVS_DIR, "oms-events.jsonl");
const GEN_DIR = resolve(process.cwd(), "generated");

const MEDIA_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm", ".mp3", ".wav"]);
const recentKeys = new Map<string, number>();

function isDuplicate(dedupKey: string): boolean {
  const now = Date.now();
  const prev = recentKeys.get(dedupKey) ?? 0;
  if (now - prev < 10_000) return true;
  recentKeys.set(dedupKey, now);
  if (recentKeys.size > 200) {
    for (const [k, t] of recentKeys) if (now - t > 60_000) recentKeys.delete(k);
  }
  return false;
}

export function recordLifeOsStatvs(evt: {
  kind: "task_completed" | "goal_created" | "goal_completed" | "milestone_done" | "media_rendered";
  title: string;
  ref?: string;
  data?: Record<string, unknown>;
}): void {
  const dedupKey = `${evt.kind}:${evt.ref ?? evt.title}`;
  if (isDuplicate(dedupKey)) return;

  const payload = {
    ts: new Date().toISOString(),
    app: "openmuse",
    kind: evt.kind,
    title: evt.title,
    ref: evt.ref ?? "",
    data: evt.data ?? {},
  };

  try {
    mkdirSync(USER_STATVS_DIR, { recursive: true });
    appendFileSync(LOCAL_MIRROR, `${JSON.stringify(payload)}\n`, "utf8");
  } catch {}

  if (!existsSync(STATVS_CLI)) return;
  const bunBin = existsSync(join(HOME, ".bun/bin/bun")) ? join(HOME, ".bun/bin/bun") : "bun";
  const args = [
    STATVS_CLI,
    "append",
    "--writer",
    "openmuse",
    "--stream",
    "work",
    "--app",
    "openmuse",
    "--kind",
    evt.kind,
    "--title",
    evt.title,
    ...(evt.ref ? ["--ref", evt.ref] : []),
    "--data",
    JSON.stringify(evt.data ?? {}),
  ];
  execFile(bunBin, args, { timeout: 5000 }, () => {});
}

let watcherStarted = false;
export function startMediaStatvsWatcher(): void {
  if (
    process.env.NODE_ENV === "test" ||
    process.execArgv.includes("--test") ||
    process.argv.some((a) => a.endsWith(".test.ts"))
  )
    return;
  if (watcherStarted || !existsSync(GEN_DIR)) return;
  watcherStarted = true;
  try {
    const watcher = watch(GEN_DIR, (_eventType, filename) => {
      if (!filename) return;
      const ext = extname(filename).toLowerCase();
      if (!MEDIA_EXTS.has(ext)) return;
      setTimeout(() => {
        if (!existsSync(join(GEN_DIR, filename))) return;
        recordLifeOsStatvs({
          kind: "media_rendered",
          title: `Rendered ${filename}`,
          ref: `generated/${filename}`,
          data: { filename, ext },
        });
      }, 600);
    });
    watcher.unref();
  } catch {}
}
