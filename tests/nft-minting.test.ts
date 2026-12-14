const runAgainstTestnet = process.env.XRPL_TESTNET === "1";
const TESTNET_WSS = "wss://s.altnet.rippletest.net:51233";

(runAgainstTestnet ? describe : describe.skip)("NFT minting on XRPL testnet", () => {
  test("mints an NFToken with a faucet-funded wallet", async () => {
    const path = require("path");
    const xrpl = require(require.resolve("xrpl", {
      paths: [path.join(__dirname, "../frontend")],
    }));
    if (TESTNET_WSS !== "wss://s.altnet.rippletest.net:51233") {
      throw new Error("Refusing to use a non-testnet XRPL endpoint");
    }

    const client = new xrpl.Client(TESTNET_WSS);
    await client.connect();
    try {
      const { wallet } = await client.fundWallet();
      const uri = Buffer.from("https://example.com/nft/test").toString("hex").toUpperCase();
      const prepared = await client.autofill({
        TransactionType: "NFTokenMint",
        Account: wallet.address,
        URI: uri,
        Flags: 8,
        NFTokenTaxon: 0,
      });
      const signed = wallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);

      expect(result.result.meta.TransactionResult).toBe("tesSUCCESS");

      const nfts = await client.request({
        command: "account_nfts",
        account: wallet.address,
      });
      const minted = nfts.result.account_nfts.find((nft: { URI?: string }) => nft.URI === uri);
      expect(minted?.NFTokenID).toEqual(expect.any(String));
    } finally {
      await client.disconnect();
    }
  }, 180000);
});
