import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import os from "node:os";
import type { Duplex } from "node:stream";
import * as pty from "node-pty";
import { WebSocket, WebSocketServer } from "ws";
import type { Auth } from "./auth.ts";

export interface TerminalInfo {
  id: string;
  label: string;
  cwd: string;
  createdAt: number;
  alive: boolean;
  exitCode?: number;
}

interface TerminalSession extends TerminalInfo {
  owner: string;
  proc: pty.IPty;
  buffer: string;
  clients: Set<WebSocket>;
}

const MAX_BUFFER_CHARS = 60_000;

export class TerminalManager {
  private readonly sessions = new Map<string, TerminalSession>();
  private readonly wss = new WebSocketServer({ noServer: true });

  list(owner: string): TerminalInfo[] {
    return [...this.sessions.values()]
      .filter((s) => s.owner === owner)
      .map(({ id, label, cwd, createdAt, alive, exitCode }) => ({
        id,
        label,
        cwd,
        createdAt,
        alive,
        exitCode,
      }));
  }

  create(
    owner: string,
    opts?: { label?: string; cwd?: string; cols?: number; rows?: number },
  ): TerminalInfo {
    const id = randomUUID();
    const shell = process.env.SHELL || (process.platform === "win32" ? "powershell.exe" : "bash");
    const cwd = opts?.cwd && existsSync(opts.cwd) ? opts.cwd : os.homedir();
    const label = opts?.label?.trim() || `Term ${this.list(owner).length + 1}`;

    const proc = pty.spawn(shell, [], {
      name: "xterm-256color",
      cols: opts?.cols || 120,
      rows: opts?.rows || 32,
      cwd,
      env: { ...process.env, TERM: "xterm-256color" } as Record<string, string>,
    });

    if (opts?.cwd && existsSync(opts.cwd) && opts.cwd !== os.homedir()) {
      setTimeout(() => {
        try {
          proc.write(`cd ${JSON.stringify(opts.cwd)} && clear\r`);
        } catch {}
      }, 120);
    }
    const session: TerminalSession = {
      id,
      owner,
      label,
      cwd,
      createdAt: Date.now(),
      alive: true,
      proc,
      buffer: "",
      clients: new Set(),
    };

    proc.onData((chunk) => {
      session.buffer += chunk;
      if (session.buffer.length > MAX_BUFFER_CHARS) {
        session.buffer = session.buffer.slice(-MAX_BUFFER_CHARS);
      }
      const msg = JSON.stringify({ type: "output", data: chunk });
      for (const client of session.clients) {
        if (client.readyState === WebSocket.OPEN) client.send(msg);
      }
    });

    proc.onExit(({ exitCode }) => {
      session.alive = false;
      session.exitCode = exitCode;
      const msg = JSON.stringify({ type: "exit", exitCode });
      for (const client of session.clients) {
        if (client.readyState === WebSocket.OPEN) client.send(msg);
      }
    });

    this.sessions.set(id, session);
    return { id, label, cwd, createdAt: session.createdAt, alive: true };
  }

  rename(owner: string, id: string, label: string): TerminalInfo | null {
    const session = this.sessions.get(id);
    if (!session || session.owner !== owner) return null;
    session.label = label.trim() || session.label;
    return {
      id: session.id,
      label: session.label,
      cwd: session.cwd,
      createdAt: session.createdAt,
      alive: session.alive,
      exitCode: session.exitCode,
    };
  }

  kill(owner: string, id: string): boolean {
    const session = this.sessions.get(id);
    if (!session || session.owner !== owner) return false;
    try {
      session.proc.kill();
    } catch {}
    for (const client of session.clients) client.close();
    this.sessions.delete(id);
    return true;
  }

  async handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, auth: Auth) {
    try {
      const url = new URL(req.url ?? "", "http://localhost");
      if (url.pathname !== "/ws/terminals") return false;

      const token = url.searchParams.get("token") ?? "";
      const id = url.searchParams.get("id") ?? "";
      const owner = await auth.owner(`Bearer ${token}`);
      const session = this.sessions.get(id);
      if (!session || session.owner !== owner) {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return true;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        session.clients.add(ws);
        if (session.buffer) {
          ws.send(JSON.stringify({ type: "history", data: session.buffer }));
        }
        ws.on("message", (raw) => {
          try {
            const payload = JSON.parse(String(raw)) as
              | { type: "input"; data: string }
              | { type: "resize"; cols: number; rows: number };
            if (payload.type === "input" && session.alive) {
              session.proc.write(payload.data);
            } else if (payload.type === "resize" && session.alive) {
              session.proc.resize(Math.max(10, payload.cols), Math.max(4, payload.rows));
            }
          } catch {}
        });
        ws.on("close", () => {
          session.clients.delete(ws);
        });
      });
      return true;
    } catch {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return true;
    }
  }

  disposeAll() {
    for (const session of this.sessions.values()) {
      try {
        session.proc.kill();
      } catch {}
    }
    this.sessions.clear();
  }
}
