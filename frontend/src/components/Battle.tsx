import { useEffect, useRef, useState } from "react";
import type { Wallet } from "../xrpl-direct";
import { claimReward } from "../xrpl-direct";
import { buttonStyle, colors, alertStyle, statusStyle } from "../a11y/styles";
import { errorText } from "../errors";

interface BattleProps {
  wallet: Wallet;
}

interface BattleResult {
  victory: boolean;
  spark: number;
}

export default function Battle({ wallet }: BattleProps) {
  const [battling, setBattling] = useState<boolean>(false);
  const [result, setResult] = useState<BattleResult | null>(null);
  const [claiming, setClaiming] = useState<boolean>(false);
  const [notice, setNotice] = useState<string>("");
  const [actionError, setActionError] = useState<string>("");
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (result) {
      resultRef.current?.focus();
    }
  }, [result]);

  const handleBattle = async () => {
    try {
      setBattling(true);
      setResult(null);
      setNotice("");
      setActionError("");

      // Simulate battle result
      await new Promise((resolve) => setTimeout(resolve, 1500));

      // 50/50 chance of winning
      const victory = Math.random() > 0.5;
      const reward = victory ? Math.floor(Math.random() * 20) + 5 : 0;

      setResult({ victory, spark: reward });
    } catch (err: unknown) {
      console.error("Battle failed:", err);
      setActionError(errorText(err, "Battle failed. Please try again."));
    } finally {
      setBattling(false);
    }
  };

  const handleClaimReward = async () => {
    if (!result) return;

    try {
      setClaiming(true);
      setActionError("");

      // Call the XRPL reward claim function
      await claimReward(wallet, String(result.spark));

      setNotice(`Claimed ${result.spark} SPARK tokens.`);
      setResult(null);
    } catch (err: unknown) {
      console.error("Failed to claim reward:", err);
      setActionError(errorText(err, "Failed to claim reward"));
    } finally {
      setClaiming(false);
    }
  };

  return (
    <section
      aria-labelledby="battle-heading"
      style={{ maxWidth: "600px", margin: "0 auto", padding: "20px" }}
    >
      <h2 id="battle-heading" tabIndex={-1}>
        Battle Arena
      </h2>

      <div style={{ marginBottom: "20px" }}>
        <button
          type="button"
          onClick={handleBattle}
          disabled={battling}
          style={buttonStyle("neutral", battling)}
        >
          {battling ? "Finding Match..." : "Find Battle"}
        </button>
      </div>

      {actionError && (
        <div role="alert" style={{ ...alertStyle, marginBottom: "16px" }}>
          {actionError}
        </div>
      )}

      {notice && (
        <div role="status" style={{ ...statusStyle, marginBottom: "16px" }}>
          {notice}
        </div>
      )}

      {result && (
        <div
          ref={resultRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          style={{
            border: `1px solid ${colors.border}`,
            borderRadius: "8px",
            padding: "20px",
            marginTop: "20px",
          }}
        >
          <h3>Battle Result</h3>

          <div
            style={{
              padding: "15px",
              background: result.victory ? "#d8f3dc" : "#f8d7da",
              color: colors.text,
              borderRadius: "5px",
              marginBottom: "20px",
              border: `1px solid ${result.victory ? colors.success : colors.danger}`,
            }}
          >
            <h3 style={{ margin: "0 0 10px" }}>
              {result.victory ? "Victory!" : "Defeat!"}
            </h3>

            {result.victory && <p>You've earned {result.spark} SPARK tokens!</p>}
          </div>

          {result.victory && (
            <button
              type="button"
              onClick={handleClaimReward}
              disabled={claiming}
              style={buttonStyle("claim", claiming)}
            >
              {claiming ? "Claiming..." : `Claim ${result.spark} SPARK`}
            </button>
          )}
        </div>
      )}

      <div
        style={{
          marginTop: "20px",
          padding: "15px",
          background: "#f8f9fa",
          borderRadius: "5px",
        }}
      >
        <h3>XRPL Integration</h3>
        <p>All battle rewards are tracked using the XRPL ledger.</p>
        <p style={{ marginTop: "10px", fontSize: "0.9em", color: colors.muted }}>
          Note: Reward claiming is a simulated functionality and will show an error
          message. In a production environment, this would be implemented using an
          XRPL Hook or similar mechanism.
        </p>
      </div>
    </section>
  );
}
