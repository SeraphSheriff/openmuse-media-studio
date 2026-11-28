import type { Terminal } from "@xterm/xterm";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MuseApi } from "./api";
import { TerminalPane } from "./TerminalPane.web";
import { useWorkspace } from "./workspace";

interface TerminalInfo {
  id: string;
  label: string;
  cwd: string;
  createdAt: number;
  alive: boolean;
  exitCode?: number;
}
type GridMode = "1" | "2" | "4" | "all";

const XTERM_CSS =
  ".xterm{position:relative;user-select:text;cursor:text}.xterm.focus,.xterm:focus{outline:none}.xterm .xterm-helpers{position:absolute;top:0;z-index:5}.xterm .xterm-helper-textarea{position:absolute;opacity:0;left:-9999em;top:0;width:0;height:0;z-index:-5;white-space:nowrap;overflow:hidden;resize:none}.xterm .xterm-viewport{background-color:#0d1117;overflow-y:scroll;cursor:default;position:absolute;right:0;left:0;top:0;bottom:0}.xterm .xterm-screen{position:relative}.xterm .xterm-screen canvas{position:absolute;left:0;top:0}.xterm-char-measure-element{display:inline-block;visibility:hidden;position:absolute;top:0;left:-9999em;line-height:normal}";

const DEFAULT_PRESETS = [
  { label: "OMS Root", cwd: "/home/cowboy/openmuse" },
  { label: "LifeOS", cwd: "/home/cowboy/.claude/skills/LifeOS" },
  { label: "Home (~)", cwd: "/home/cowboy" },
  { label: "Windows (C:)", cwd: "/mnt/c" },
];

export function TerminalHub({ api: propApi }: { api?: MuseApi }) {
  const wsCtx = useWorkspace() as { api?: MuseApi } | null;
  const api = propApi ?? wsCtx?.api;
  const [sessions, setSessions] = useState<TerminalInfo[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [gridMode, setGridMode] = useState<GridMode>("1");
  const [broadcast, setBroadcast] = useState(false);
  const [customPresets, setCustomPresets] = useState<{ label: string; cwd: string }[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("oms_term_presets") || "[]");
    } catch {
      return [];
    }
  });
  const [editingId, setEditingId] = useState<string>("");
  const [draftLabel, setDraftLabel] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [copiedNote, setCopiedNote] = useState<string>("");
  const [maximized, setMaximized] = useState(false);
  const [size, setSize] = useState({ width: 1260, height: 680 });
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const termMapRef = useRef<Map<string, Terminal>>(new Map());
  const senderMapRef = useRef<Map<string, (data: string) => void>>(new Map());

  useEffect(() => {
    if (typeof document === "undefined" || document.getElementById("oms-xterm-css")) return;
    const style = document.createElement("style");
    style.id = "oms-xterm-css";
    style.textContent = XTERM_CSS;
    document.head.appendChild(style);
  }, []);

  const flashNote = useCallback((msg: string) => {
    setCopiedNote(msg);
    setTimeout(() => setCopiedNote(""), 1800);
  }, []);
  const registerRef = useCallback((id: string, term: Terminal | null) => {
    if (term) termMapRef.current.set(id, term);
    else termMapRef.current.delete(id);
  }, []);
  const registerSender = useCallback((id: string, fn: ((data: string) => void) | null) => {
    if (fn) senderMapRef.current.set(id, fn);
    else senderMapRef.current.delete(id);
  }, []);

  const copySelection = useCallback(async () => {
    const sel = termMapRef.current.get(activeId)?.getSelection();
    if (!sel) return flashNote("Select text first");
    await navigator.clipboard.writeText(sel);
    flashNote("Copied!");
  }, [activeId, flashNote]);

  const refreshSessions = useCallback(async () => {
    if (!api) return;
    try {
      const data = await api.request<{ terminals: TerminalInfo[] }>("/api/terminals");
      setSessions(data.terminals);
      setActiveId((p) =>
        p && data.terminals.some((t) => t.id === p) ? p : (data.terminals.at(0)?.id ?? ""),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load terminals");
    }
  }, [api]);

  const spawnTerminal = useCallback(
    async (preset?: { label: string; cwd: string }) => {
      if (!api) return;
      setError("");
      try {
        const data = await api.request<{ terminal: TerminalInfo }>("/api/terminals", {
          label: preset?.label,
          cwd: preset?.cwd,
        });
        setSessions((prev) => [...prev, data.terminal]);
        setActiveId(data.terminal.id);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to spawn terminal");
      }
    },
    [api],
  );

  const addCustomFolder = useCallback(() => {
    const cwd = window.prompt("Enter directory path (e.g. /home/cowboy/projects or /mnt/c/Users):");
    if (!cwd?.trim()) return;
    const clean = cwd.trim();
    const label = clean.split("/").filter(Boolean).pop() || clean;
    const next = [...customPresets.filter((p) => p.cwd !== clean), { label, cwd: clean }];
    setCustomPresets(next);
    try {
      localStorage.setItem("oms_term_presets", JSON.stringify(next));
    } catch {}
    void spawnTerminal({ label, cwd: clean });
  }, [customPresets, spawnTerminal]);

  const closeTerminal = useCallback(
    async (id: string) => {
      if (!api) return;
      await api.request(`/api/terminals/${id}`, undefined, "DELETE").catch(() => {});
      setSessions((prev) => {
        const next = prev.filter((t) => t.id !== id);
        if (activeId === id) setActiveId(next.at(0)?.id ?? "");
        return next;
      });
    },
    [api, activeId],
  );

  const commitRename = useCallback(
    async (id: string) => {
      if (!api || !draftLabel.trim()) return setEditingId("");
      try {
        const res = await api.request<{ terminal: TerminalInfo }>(
          `/api/terminals/${id}`,
          { label: draftLabel.trim() },
          "PATCH",
        );
        setSessions((prev) => prev.map((t) => (t.id === id ? res.terminal : t)));
      } finally {
        setEditingId("");
      }
    },
    [api, draftLabel],
  );

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  const startDrag = (e: React.MouseEvent) => {
    if (maximized) return;
    const sx = e.clientX - offset.x,
      sy = e.clientY - offset.y;
    const onMove = (ev: MouseEvent) => setOffset({ x: ev.clientX - sx, y: ev.clientY - sy });
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startResize = (e: React.MouseEvent) => {
    e.stopPropagation();
    const sx = e.clientX,
      sy = e.clientY,
      sw = size.width,
      sh = size.height;
    const onMove = (ev: MouseEvent) =>
      setSize({
        width: Math.max(760, sw + ev.clientX - sx),
        height: Math.max(380, sh + ev.clientY - sy),
      });
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const visibleSessions = (() => {
    if (gridMode === "all") return sessions;
    const cap = Number(gridMode);
    if (sessions.length <= cap) return sessions;
    const idx = Math.max(
      0,
      sessions.findIndex((s) => s.id === activeId),
    );
    const start = Math.min(idx, sessions.length - cap);
    return sessions.slice(start, start + cap);
  })();

  const handleBroadcastInput = useCallback(
    (_sourceId: string, data: string) => {
      if (!broadcast || visibleSessions.length <= 1) return false;
      for (const s of visibleSessions) senderMapRef.current.get(s.id)?.(data);
      return true;
    },
    [broadcast, visibleSessions],
  );

  const gridStyle: React.CSSProperties =
    gridMode === "1" || visibleSessions.length <= 1
      ? {
          flex: 1,
          display: "grid",
          gridTemplateColumns: "1fr",
          gridTemplateRows: "1fr",
          gap: 6,
          padding: 6,
          overflow: "hidden",
        }
      : gridMode === "2"
        ? {
            flex: 1,
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gridTemplateRows: "1fr",
            gap: 6,
            padding: 6,
            overflow: "hidden",
          }
        : {
            flex: 1,
            display: "grid",
            gridTemplateColumns: `repeat(${visibleSessions.length >= 5 ? 3 : 2}, minmax(0, 1fr))`,
            gridAutoRows: "minmax(0, 1fr)",
            gap: 6,
            padding: 6,
            overflow: "hidden",
          };

  const allPresets = [...DEFAULT_PRESETS, ...customPresets];
  const activeSession = sessions.find((s) => s.id === activeId);
  const boxStyle: React.CSSProperties = maximized
    ? {
        position: "fixed",
        inset: 16,
        zIndex: 200,
        display: "flex",
        backgroundColor: "#0d1117",
        border: "1px solid #58a6ff",
        borderRadius: 12,
        overflow: "hidden",
        fontFamily: "system-ui, sans-serif",
        boxShadow: "0 20px 60px rgba(0,0,0,0.75)",
      }
    : {
        position: "relative",
        transform: `translate(${offset.x}px, ${offset.y}px)`,
        width: size.width,
        maxWidth: "100%",
        height: size.height,
        flexShrink: 0,
        display: "flex",
        backgroundColor: "#0d1117",
        border: "1px solid #30363d",
        borderRadius: 12,
        overflow: "hidden",
        margin: "0 auto 16px auto",
        fontFamily: "system-ui, sans-serif",
      };

  return (
    <div style={boxStyle}>
      <div
        style={{
          width: 225,
          backgroundColor: "#161b22",
          borderRight: "1px solid #30363d",
          display: "flex",
          flexDirection: "column",
          padding: 12,
          gap: 10,
        }}
      >
        <button
          type="button"
          onClick={() => void spawnTerminal()}
          style={{
            backgroundColor: "#238636",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            padding: "8px 12px",
            fontWeight: 600,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          + New Terminal
        </button>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {allPresets.map((p) => (
            <button
              key={p.cwd}
              type="button"
              onClick={() => void spawnTerminal(p)}
              style={{
                backgroundColor: "#21262d",
                color: "#c9d1d9",
                border: "1px solid #30363d",
                borderRadius: 6,
                padding: "4px 7px",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              + {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={addCustomFolder}
            style={{
              backgroundColor: "#161b22",
              color: "#58a6ff",
              border: "1px dashed #58a6ff66",
              borderRadius: 6,
              padding: "4px 7px",
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            + Folder
          </button>
        </div>
        <div style={{ fontSize: 11, color: "#8b949e", textTransform: "uppercase" }}>
          Active ({sessions.length})
        </div>
        <div
          style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}
        >
          {sessions.map((s) => (
            <div
              key={s.id}
              role="option"
              aria-selected={s.id === activeId}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActiveId(s.id);
                }
              }}
              onClick={() => setActiveId(s.id)}
              onDoubleClick={() => {
                setEditingId(s.id);
                setDraftLabel(s.label);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "8px 10px",
                borderRadius: 8,
                backgroundColor: visibleSessions.some((v) => v.id === s.id)
                  ? "#1f6feb26"
                  : "#0d1117",
                border: s.id === activeId ? "1px solid #58a6ff" : "1px solid #30363d",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    backgroundColor: s.alive ? "#3fb950" : "#8b949e",
                    flexShrink: 0,
                  }}
                />
                {editingId === s.id ? (
                  <input
                    value={draftLabel}
                    onChange={(e) => setDraftLabel(e.target.value)}
                    onBlur={() => void commitRename(s.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void commitRename(s.id);
                      if (e.key === "Escape") setEditingId("");
                    }}
                    style={{
                      width: "100%",
                      backgroundColor: "#0d1117",
                      color: "#fff",
                      border: "1px solid #58a6ff",
                      borderRadius: 4,
                      padding: "2px 4px",
                      fontSize: 12,
                    }}
                  />
                ) : (
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        color: "#e6edf3",
                        fontSize: 13,
                        fontWeight: 500,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {s.label}
                    </div>
                    <div
                      style={{
                        color: "#8b949e",
                        fontSize: 10,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {s.cwd}
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTerminal(s.id);
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#8b949e",
                  cursor: "pointer",
                  fontSize: 14,
                  padding: "0 4px",
                }}
              >
                x
              </button>
            </div>
          ))}
        </div>
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <div
          role="toolbar"
          aria-label="Terminal window header"
          onMouseDown={startDrag}
          title="Drag header to move"
          style={{
            height: 38,
            backgroundColor: "#161b22",
            borderBottom: "1px solid #30363d",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 12px",
            color: "#8b949e",
            fontSize: 12,
            cursor: maximized ? "default" : "grab",
            userSelect: "none",
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            :: {activeSession ? `${activeSession.label} - ${activeSession.cwd}` : "No terminal"}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            {copiedNote && (
              <span style={{ color: "#3fb950", fontSize: 11, marginRight: 4 }}>{copiedNote}</span>
            )}
            {(["1", "2", "4", "all"] as GridMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setGridMode(m)}
                style={{
                  backgroundColor: gridMode === m ? "#1f6feb" : "#21262d",
                  color: "#fff",
                  border: "1px solid #30363d",
                  borderRadius: 6,
                  padding: "3px 7px",
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                {m === "all" ? "All" : `${m}x`}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setBroadcast((v) => !v)}
              title="Send keystrokes to all visible panes"
              style={{
                backgroundColor: broadcast ? "#d29922" : "#21262d",
                color: broadcast ? "#0d1117" : "#c9d1d9",
                fontWeight: broadcast ? 700 : 400,
                border: "1px solid #30363d",
                borderRadius: 6,
                padding: "3px 8px",
                fontSize: 11,
                cursor: "pointer",
                marginLeft: 4,
              }}
            >
              {broadcast ? "Broadcast: ON" : "Broadcast"}
            </button>
            <button
              type="button"
              onClick={() => void copySelection()}
              style={{
                backgroundColor: "#21262d",
                color: "#c9d1d9",
                border: "1px solid #30363d",
                borderRadius: 6,
                padding: "3px 8px",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              Copy
            </button>
            <button
              type="button"
              onClick={() => {
                setOffset({ x: 0, y: 0 });
                setMaximized((v) => !v);
              }}
              style={{
                backgroundColor: "#21262d",
                color: "#c9d1d9",
                border: "1px solid #30363d",
                borderRadius: 6,
                padding: "3px 8px",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              {maximized ? "Restore" : "Maximize"}
            </button>
          </div>
        </div>
        {error && (
          <div
            style={{
              backgroundColor: "#da363333",
              color: "#ff7b72",
              padding: "6px 12px",
              fontSize: 12,
            }}
          >
            {error}
          </div>
        )}
        {sessions.length === 0 || !api ? (
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              color: "#8b949e",
              gap: 12,
            }}
          >
            <div>No terminals running yet.</div>
            <button
              type="button"
              onClick={() =>
                void spawnTerminal({ label: "OMS Root", cwd: "/home/cowboy/openmuse" })
              }
              style={{
                backgroundColor: "#1f6feb",
                color: "#fff",
                border: "none",
                borderRadius: 8,
                padding: "8px 16px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Launch First Terminal
            </button>
          </div>
        ) : (
          <div style={gridStyle}>
            {visibleSessions.map((s) => (
              <TerminalPane
                key={s.id}
                api={api}
                sessionId={s.id}
                label={`${s.label} — ${s.cwd}`}
                focused={s.id === activeId}
                showHeader={visibleSessions.length > 1}
                onFocus={() => setActiveId(s.id)}
                onExit={() => void refreshSessions()}
                onFlash={flashNote}
                onRegisterRef={registerRef}
                onRegisterSender={registerSender}
                onBroadcastInput={handleBroadcastInput}
              />
            ))}
          </div>
        )}
      </div>
      {!maximized && (
        <hr
          aria-label="Resize terminal window"
          onMouseDown={startResize}
          title="Drag to resize"
          style={{
            position: "absolute",
            right: 2,
            bottom: 2,
            width: 16,
            height: 16,
            cursor: "nwse-resize",
            color: "#8b949e",
            fontSize: 13,
            lineHeight: "16px",
            textAlign: "center",
            userSelect: "none",
          }}
        />
      )}
    </div>
  );
}
