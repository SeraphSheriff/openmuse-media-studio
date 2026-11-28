import { useCallback, useEffect, useState } from "react";
import type { MuseApi } from "./api";
import { useWorkspace } from "./workspace";

interface StatvsEvt {
  ts: string;
  kind: string;
  title: string;
  ref?: string;
}
type DocKey = "telos" | "identity" | "projects";

const DOC_LABELS: { key: DocKey; label: string; path: string }[] = [
  { key: "telos", label: "TELOS.md", path: "~/.claude/USER/TELOS/TELOS.md" },
  {
    key: "identity",
    label: "DA_IDENTITY.md",
    path: "~/.claude/USER/DIGITAL_ASSISTANT/DA_IDENTITY.md",
  },
  { key: "projects", label: "PROJECTS.md", path: "~/.claude/USER/PROJECTS.md" },
];

export function LifeOsInspector({ api: propApi }: { api?: MuseApi }) {
  const wsCtx = useWorkspace() as { api?: MuseApi } | null;
  const api = propApi ?? wsCtx?.api;
  const [files, setFiles] = useState<Record<DocKey, string>>({
    telos: "",
    identity: "",
    projects: "",
  });
  const [activeDoc, setActiveDoc] = useState<DocKey>("telos");
  const [events, setEvents] = useState<StatvsEvt[]>([]);
  const [status, setStatus] = useState<string>("");

  const loadState = useCallback(async () => {
    if (!api) return;
    try {
      const res = await api.request<{ files: Record<DocKey, string>; events: StatvsEvt[] }>(
        "/api/lifeos",
      );
      setFiles(res.files);
      setEvents(res.events);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Failed to load LifeOS");
    }
  }, [api]);

  const saveDoc = useCallback(async () => {
    if (!api) return;
    setStatus("Saving...");
    try {
      await api.request("/api/lifeos", { file: activeDoc, content: files[activeDoc] }, "PUT");
      setStatus("Saved & synced to Muse!");
      setTimeout(() => setStatus(""), 2200);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Save failed");
    }
  }, [api, activeDoc, files]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const meta = DOC_LABELS.find((d) => d.key === activeDoc) ?? DOC_LABELS[0];
  return (
    <div
      style={{
        display: "flex",
        gap: 14,
        width: 1260,
        maxWidth: "100%",
        height: 680,
        margin: "0 auto 16px auto",
        fontFamily: "system-ui, sans-serif",
        color: "#e6edf3",
      }}
    >
      <div
        style={{
          flex: 3,
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#0d1117",
          border: "1px solid #30363d",
          borderRadius: 12,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: 42,
            backgroundColor: "#161b22",
            borderBottom: "1px solid #30363d",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 12px",
          }}
        >
          <div style={{ display: "flex", gap: 6 }}>
            {DOC_LABELS.map((d) => (
              <button
                key={d.key}
                type="button"
                onClick={() => setActiveDoc(d.key)}
                style={{
                  backgroundColor: activeDoc === d.key ? "#1f6feb" : "#21262d",
                  color: "#fff",
                  border: "1px solid #30363d",
                  borderRadius: 6,
                  padding: "4px 10px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {d.label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {status && <span style={{ color: "#3fb950", fontSize: 12 }}>{status}</span>}
            <button
              type="button"
              onClick={() => void saveDoc()}
              style={{
                backgroundColor: "#238636",
                color: "#fff",
                border: "none",
                borderRadius: 6,
                padding: "5px 12px",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Save & Sync
            </button>
          </div>
        </div>
        <div
          style={{
            padding: "4px 12px",
            fontSize: 11,
            color: "#8b949e",
            backgroundColor: "#161b2288",
            borderBottom: "1px solid #30363d",
          }}
        >
          {meta.path}
        </div>
        <textarea
          value={files[activeDoc]}
          onChange={(e) => setFiles((p) => ({ ...p, [activeDoc]: e.target.value }))}
          spellCheck={false}
          style={{
            flex: 1,
            backgroundColor: "#0d1117",
            color: "#e6edf3",
            border: "none",
            padding: 14,
            fontFamily: "monospace",
            fontSize: 13,
            lineHeight: 1.5,
            resize: "none",
            outline: "none",
          }}
        />
      </div>
      <div
        style={{
          flex: 2,
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#0d1117",
          border: "1px solid #30363d",
          borderRadius: 12,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: 42,
            backgroundColor: "#161b22",
            borderBottom: "1px solid #30363d",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 12px",
          }}
        >
          <span style={{ fontWeight: 600, fontSize: 13 }}>
            STATVS Work Stream ({events.length})
          </span>
          <button
            type="button"
            onClick={() => void loadState()}
            style={{
              backgroundColor: "#21262d",
              color: "#c9d1d9",
              border: "1px solid #30363d",
              borderRadius: 6,
              padding: "4px 10px",
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            Refresh
          </button>
        </div>
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {events.length === 0 ? (
            <div style={{ color: "#8b949e", fontSize: 12, padding: 12 }}>
              No STATVS events logged yet. Complete a task, goal, or GPU render in OMS to see live
              rows here.
            </div>
          ) : (
            events.map((ev) => (
              <div
                key={`${ev.ts}-${ev.kind}-${ev.title}`}
                style={{
                  backgroundColor: "#161b22",
                  border: "1px solid #30363d",
                  borderRadius: 8,
                  padding: "8px 10px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 10,
                    color: "#58a6ff",
                    marginBottom: 3,
                  }}
                >
                  <span style={{ fontWeight: 700, textTransform: "uppercase" }}>{ev.kind}</span>
                  <span style={{ color: "#8b949e" }}>
                    {ev.ts ? new Date(ev.ts).toLocaleTimeString() : ""}
                  </span>
                </div>
                <div style={{ fontSize: 13, color: "#e6edf3", fontWeight: 500 }}>{ev.title}</div>
                {ev.ref && (
                  <div style={{ fontSize: 11, color: "#8b949e", marginTop: 2 }}>{ev.ref}</div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
