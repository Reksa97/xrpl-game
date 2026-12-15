import { useEffect, useState } from "react";

// Only use the proxy to avoid CORS issues
const PROXY_URL = "/api/xrpl-proxy";
const PING_INTERVAL = 5000; // 5 seconds

// Simple connection status component
const ConnectionStatus: React.FC = () => {
  const [status, setStatus] = useState<"connecting" | "connected" | "disconnected">(
    "connecting",
  );
  const [lastResponse, setLastResponse] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnectCount, setReconnectCount] = useState(0);

  useEffect(() => {
    let pingInterval: NodeJS.Timeout;
    let reconnectTimeout: NodeJS.Timeout;

    const checkConnection = async () => {
      try {
        setStatus("connecting");
        setError(null);

        // Use proxy connection - avoids CORS issues
        console.log(`Checking connection via proxy: ${PROXY_URL}`);

        const response = await fetch(PROXY_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            method: "server_info",
            params: [{}],
          }),
        });

        if (!response.ok) {
          throw new Error(`Proxy error: ${response.status}`);
        }

        const proxyResponse = await response.json();

        if (proxyResponse.error) {
          throw new Error(`XRPL error: ${proxyResponse.error}`);
        }

        console.log("Connection successful:", proxyResponse);
        setStatus("connected");
        setLastResponse(proxyResponse);
        setReconnectCount(0);

        // Set up periodic pings
        pingInterval = setInterval(async () => {
          try {
            const pingResponse = await fetch(PROXY_URL, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                method: "server_info",
                params: [{}],
              }),
            });

            if (pingResponse.ok) {
              const data = await pingResponse.json();
              setLastResponse(data);
            } else {
              throw new Error(`Ping error: ${pingResponse.status}`);
            }
          } catch (error) {
            console.error("Ping failed:", error);
            setStatus("disconnected");
            setError(error instanceof Error ? error.message : String(error));
          }
        }, PING_INTERVAL);
      } catch (error) {
        console.error("Connection failed:", error);
        setStatus("disconnected");
        setError(error instanceof Error ? error.message : String(error));

        // Schedule a reconnection attempt
        reconnectTimeout = setTimeout(() => {
          setReconnectCount((prevCount) => prevCount + 1);
          checkConnection();
        }, 5000);
      }
    };

    // Initial connection check
    checkConnection();

    // Cleanup on unmount
    return () => {
      if (pingInterval) {
        clearInterval(pingInterval);
      }
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
      }
    };
  }, []);

  // Color is a supplement to the status word, which is always in the text.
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

      {lastResponse && lastResponse.result && lastResponse.result.info && (
        <div style={{ fontSize: "14px", marginTop: "6px" }}>
          <div>Server: {lastResponse.result.info.server_state}</div>
          <div>Ledgers: {lastResponse.result.info.complete_ledgers}</div>
        </div>
      )}
    </section>
  );
};

export default ConnectionStatus;
