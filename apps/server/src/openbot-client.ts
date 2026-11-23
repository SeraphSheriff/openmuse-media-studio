import { randomUUID } from "node:crypto";
import { OpenBotAdapter, type OpenBotTransport } from "../../../packages/backends/src/openbot.ts";
import type { Config } from "./config.ts";

export function createOpenBotTransport(config: Config): OpenBotTransport | undefined {
  const baseUrl = (config.openbotBaseUrl ?? "http://127.0.0.1:3001").replace(/\/+$/, "");
  const runtimePath = config.openbotRuntimePath ?? "/api/copilotkit";
  const token = config.openbotInstallToken?.trim();
  if (!token) return undefined;
  return {
    runtimeUrl: `${baseUrl}${runtimePath.startsWith("/") ? runtimePath : `/${runtimePath}`}`,
    request(path, init) {
      const target = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
      const headers = new Headers(init?.headers);
      headers.set("Cookie", `openbot_install=${token}`);
      if ((init?.method ?? "GET").toUpperCase() !== "GET" && !headers.has("Idempotency-Key")) {
        headers.set("Idempotency-Key", randomUUID());
      }
      return fetch(target, { ...init, headers });
    },
  };
}

export function createOpenBotAdapter(config: Config): OpenBotAdapter {
  return new OpenBotAdapter({
    enabled: config.openbotEnabled === true,
    agentId: config.openbotAgentId ?? "personal-assistant",
    transport: createOpenBotTransport(config),
  });
}
