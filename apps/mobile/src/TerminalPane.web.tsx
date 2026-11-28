import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import { API_URL, type MuseApi } from "./api";

export function TerminalPane({
  api,
  sessionId,
  label,
  focused,
  showHeader,
  onFocus,
  onExit,
  onFlash,
  onRegisterRef,
  onRegisterSender,
  onBroadcastInput,
}: {
  api: MuseApi;
  sessionId: string;
  label?: string;
  focused: boolean;
  showHeader?: boolean;
  onFocus: () => void;
  onExit: () => void;
  onFlash: (msg: string) => void;
  onRegisterRef?: (id: string, term: Terminal | null) => void;
  onRegisterSender?: (id: string, send: ((data: string) => void) | null) => void;
  onBroadcastInput?: (sourceId: string, data: string) => boolean;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const broadcastCbRef = useRef(onBroadcastInput);
  broadcastCbRef.current = onBroadcastInput;

  useEffect(() => {
    if (!api || !sessionId || !hostRef.current) return;
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12,
      fontFamily: "monospace",
      theme: {
        background: "#0d1117",
        foreground: "#e6edf3",
        cursor: "#58a6ff",
        selectionBackground: "rgba(88, 166, 255, 0.35)",
      },
    });
    onRegisterRef?.(sessionId, term);
    const fit = new FitAddon();
    term.loadAddon(fit);
    hostRef.current.innerHTML = "";
    term.open(hostRef.current);
    fit.fit();
    if (focused) term.focus();

    const wsBase = API_URL.replace(/^http/, "ws");
    let closedByCleanup = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let ws: WebSocket;

    const sendRaw = (data: string) => {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "input", data }));
    };
    onRegisterSender?.(sessionId, sendRaw);

    const connect = () => {
      ws = new WebSocket(
        `${wsBase}/ws/terminals?id=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(api.token)}`,
      );
      ws.onopen = () =>
        ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            data?: string;
            exitCode?: number;
          };
          if ((msg.type === "history" || msg.type === "output") && msg.data) term.write(msg.data);
          if (msg.type === "exit") {
            term.writeln(`\r\n[Exited ${msg.exitCode}]`);
            onExit();
          }
        } catch {}
      };
      ws.onclose = () => {
        if (!closedByCleanup) {
          term.writeln("\r\n\x1b[33m[Reconnecting...]\x1b[0m");
          reconnectTimer = setTimeout(connect, 1500);
        }
      };
    };
    connect();

    let copyTimer: ReturnType<typeof setTimeout> | null = null;
    const onSel = term.onSelectionChange(() => {
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        const sel = term.getSelection();
        if (sel?.trim())
          void navigator.clipboard.writeText(sel).then(() => onFlash(`Copied (${sel.length})`));
      }, 250);
    });
    const onDataSub = term.onData((data) => {
      if (broadcastCbRef.current?.(sessionId, data)) return;
      sendRaw(data);
    });
    const observer = new ResizeObserver(() => {
      fit.fit();
      if (ws.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
    });
    observer.observe(hostRef.current);

    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (copyTimer) clearTimeout(copyTimer);
      observer.disconnect();
      onSel.dispose();
      onDataSub.dispose();
      ws?.close();
      term.dispose();
      onRegisterRef?.(sessionId, null);
      onRegisterSender?.(sessionId, null);
    };
  }, [api, sessionId]);

  return (
    <section
      aria-label={`Terminal ${label}`}
      onMouseDown={onFocus}
      style={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        minHeight: 0,
        width: "100%",
        height: "100%",
        border: focused ? "1px solid #58a6ff" : "1px solid #30363d",
        borderRadius: 6,
        overflow: "hidden",
        backgroundColor: "#0d1117",
      }}
    >
      {showHeader && (
        <div
          style={{
            height: 22,
            backgroundColor: focused ? "#1f6feb33" : "#161b22",
            borderBottom: "1px solid #30363d",
            padding: "0 8px",
            fontSize: 11,
            color: focused ? "#79c0ff" : "#8b949e",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexShrink: 0,
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {label || sessionId}
          </span>
          {focused && <span style={{ fontSize: 10 }}>ACTIVE</span>}
        </div>
      )}
      <div ref={hostRef} style={{ flex: 1, minHeight: 0, padding: 6, overflow: "hidden" }} />
    </section>
  );
}
