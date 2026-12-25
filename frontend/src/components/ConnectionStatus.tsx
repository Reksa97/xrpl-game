import { useEffect, useState } from "react";
import { errorText } from "../errors";

const PROXY_URL = "/api/xrpl-proxy";
const PING_INTERVAL_MS = 5000;
const RECONNECT_DELAY_MS = 5000;

interface LedgerInfo {
  server_state?: string;
  complete_ledgers?: string;
}

interface ProxyPayload {
  error?: unknown;
  error_message?: string;
  result?: {
    info?: LedgerInfo;
    error?: unknown;
    error_message?: string;
  };
}

type Status = "connecting" | "connected" | "disconnected";

async function readProxy(signal: AbortSignal, failureName: "Proxy" | "Ping"): Promise<ProxyPayload> {
  const response = await fetch(PROXY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      method: "server_info",
      params: [{}],
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(`${failureName} error: ${response.status}`);
  }

  let payload: ProxyPayload;
  try {
    payload = (await response.json()) as ProxyPayload;
  } catch (err) {
    throw new Error(`${failureName} error: ${errorText(err, "invalid JSON")}`);
  }

  if (payload.error) {
    throw new Error(`XRPL error: ${errorText(payload.error_message || payload.error)}`);
  }

  if (payload.result?.error) {
    throw new Error(
      `XRPL error: ${errorText(payload.result.error_message || payload.result.error)}`,
    );
  }

  return payload;
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export default function ConnectionStatus() {
  const [status, setStatus] = useState<Status>("connecting");
  const [lastInfo, setLastInfo] = useState<LedgerInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnectCount, setReconnectCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let pingInterval: number | null = null;
    let reconnectTimeout: number | null = null;

    const clearTimers = () => {
      if (pingInterval !== null) {
        window.clearInterval(pingInterval);
        pingInterval = null;
      }
      if (reconnectTimeout !== null) {
        window.clearTimeout(reconnectTimeout);
        reconnectTimeout = null;
      }
    };

    const fail = (err: unknown) => {
      if (cancelled || isAbort(err)) {
        return;
      }
      if (pingInterval !== null) {
        window.clearInterval(pingInterval);
        pingInterval = null;
      }
      setStatus("disconnected");
      setError(errorText(err));
      if (reconnectTimeout !== null) {
        return;
      }
      reconnectTimeout = window.setTimeout(() => {
        reconnectTimeout = null;
        if (cancelled) {
          return;
        }
        setReconnectCount((prevCount) => prevCount + 1);
        void checkConnection();
      }, RECONNECT_DELAY_MS);
    };

    const checkConnection = async () => {
      try {
        if (cancelled) {
          return;
        }
        setStatus("connecting");
        setError(null);

        const payload = await readProxy(controller.signal, "Proxy");
        if (cancelled) {
          return;
        }

        setStatus("connected");
        setLastInfo(payload.result?.info ?? null);
        setReconnectCount(0);
        if (reconnectTimeout !== null) {
          window.clearTimeout(reconnectTimeout);
          reconnectTimeout = null;
        }

        if (pingInterval !== null) {
          window.clearInterval(pingInterval);
        }
        pingInterval = window.setInterval(() => {
          void readProxy(controller.signal, "Ping")
            .then((ping) => {
              if (!cancelled) {
                setLastInfo(ping.result?.info ?? null);
              }
            })
            .catch((pingError: unknown) => {
              fail(pingError);
            });
        }, PING_INTERVAL_MS);
      } catch (connectionError) {
        fail(connectionError);
      }
    };

    void checkConnection();

    return () => {
      cancelled = true;
      controller.abort();
      clearTimers();
    };
  }, []);

  const getStatusColor = () => {
    switch (status) {
      case "connected":
        return "#8fd694";
      case "connecting":
        return "#ffe082";
      case "disconnected":
        return "#ffb4ab";
    }
  };

  return (
    <section
      role="status"
      aria-live="polite"
      style={{
        maxWidth: "600px",
        margin: "0 auto 24px",
        backgroundColor: "#1c1c1c",
        color: "#ffffff",
        padding: "12px 16px",
        borderRadius: "5px",
        fontSize: "14px",
      }}
    >
      <div>
        <span
          aria-hidden="true"
          style={{
            display: "inline-block",
            width: "10px",
            height: "10px",
            borderRadius: "50%",
            backgroundColor: getStatusColor(),
            marginRight: "8px",
          }}
        />
        <strong>XRPL status:</strong> {status}
        {reconnectCount > 0 && ` (Attempts: ${reconnectCount})`}
        {error ? `. ${error}` : ""}
      </div>

      {lastInfo && (
        <div style={{ fontSize: "14px", marginTop: "6px" }}>
          <div>Server: {lastInfo.server_state}</div>
          <div>Ledgers: {lastInfo.complete_ledgers}</div>
        </div>
      )}
    </section>
  );
}
