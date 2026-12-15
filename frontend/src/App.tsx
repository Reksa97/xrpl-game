import { useEffect, useRef, useState } from "react";
import type { Wallet } from "./xrpl-direct";
import EggShop from "./components/EggShop";
import Pet from "./components/Pet";
import Battle from "./components/Battle";
import ConnectionStatus from "./components/ConnectionStatus";
import { buttonStyle } from "./a11y/styles";
// @ts-ignore - JSX file without type definitions
import XrplConnectionTest from "./xrpl-connection-test.jsx";

export default function App() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [showConnectionTest, setShowConnectionTest] = useState(true);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (showConnectionTest) {
      return;
    }
    const heading = mainRef.current?.querySelector("h1");
    if (heading instanceof HTMLElement) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [showConnectionTest, wallet]);

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <main id="main" ref={mainRef} tabIndex={-1}>
        {showConnectionTest ? (
          <>
            <XrplConnectionTest />
            <div style={{ textAlign: "center", margin: "20px" }}>
              <button
                type="button"
                onClick={() => setShowConnectionTest(false)}
                style={buttonStyle("action")}
              >
                Continue to Application
              </button>
            </div>
          </>
        ) : (
          <>
            {!wallet ? (
              <EggShop onWallet={setWallet} />
            ) : (
              <>
                <Pet wallet={wallet} />
                <Battle wallet={wallet} />
              </>
            )}
            <ConnectionStatus />
          </>
        )}
      </main>
    </>
  );
}
