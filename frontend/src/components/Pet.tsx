import { useState, useEffect, useRef } from 'react';
import type { MintNFTResult, OwnedNFT, Wallet } from '../xrpl-direct';
import { getOwnedNFTs, mintNFT } from '../xrpl-direct';
import { petStatsFromDna, type PetStats } from '../game/stats';
import { alertStyle, buttonStyle, colors, statusStyle } from '../a11y/styles';
import { errorText, isAccountMissing } from '../errors';

function accountErrorTitle(message: string): string {
  if (message.startsWith('Error fetching')) {
    return 'Could not load eggs';
  }
  if (message.startsWith('Failed to fund')) {
    return 'Funding failed';
  }
  return 'Account Not Found';
}

function shortId(id: string): string {
  return id.slice(0, 8);
}

function StatMeter({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div>
      <p>{label}: {value}</p>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={100}
        aria-valuenow={value}
        style={{
          height: '10px',
          background: colors.meterTrack,
          border: `1px solid ${colors.border}`,
          borderRadius: '5px',
        }}
      >
        <div style={{
          height: '100%',
          width: `${value}%`,
          background: color,
          borderRadius: '5px',
        }}></div>
      </div>
    </div>
  );
}

interface PetProps {
  wallet: Wallet;
}

interface HatchedPet {
  id: string;
  dna: string;
  stats: PetStats;
}

interface NFT extends OwnedNFT {
  isNew?: boolean; // Flag for newly minted NFTs
}

interface MintOutcome {
  verified?: boolean;
  nfts?: NFT[];
  nft_count?: number;
  tx_hash?: string;
  result?: { engine_result?: string };
  error?: string;
}

function mintOutcome(result: MintNFTResult): MintOutcome {
  const engineResult =
    result.result && typeof result.result === "object" && "engine_result" in result.result
      ? (result.result as { engine_result?: unknown }).engine_result
      : undefined;
  return {
    verified: result.verified,
    nfts: result.nfts,
    nft_count: result.nft_count,
    tx_hash: result.tx_hash,
    result: typeof engineResult === "string" ? { engine_result: engineResult } : undefined,
  };
}

export default function Pet({ wallet }: PetProps) {
  const [nfts, setNfts] = useState<NFT[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedNFT, setSelectedNFT] = useState<string | null>(null);
  const [hatching, setHatching] = useState<boolean>(false);
  const [pet, setPet] = useState<HatchedPet | null>(null);
  const [mintingStatus, setMintingStatus] = useState<string>('');
  const [lastMintedTokenId, setLastMintedTokenId] = useState<string | null>(null);
  const prevNftCountRef = useRef<number>(0);
  
  // State for account not found errors
  const [accountError, setAccountError] = useState<string | null>(null);
  const [isFunding, setIsFunding] = useState<boolean>(false);
  const [notice, setNotice] = useState<string>('');
  const [actionError, setActionError] = useState<string>('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const focusedView = useRef<string>('');
  
  // Function to fund the wallet when it doesn't exist
  const fundWallet = async () => {
    try {
      setIsFunding(true);
      setAccountError('Funding account...');
      
      // Import the fundAccount function
      const { fundAccount } = await import('../xrpl-direct');
      
      // Fund the wallet with 50 XRP
      await fundAccount(wallet.address, '50');
      
      // Wait for funding to complete
      setAccountError('Funding complete. Waiting for account activation...');
      
      // Wait an additional 5 seconds for the transaction to be processed
      await new Promise(resolve => setTimeout(resolve, 5000));
      
      // Clear the error and refetch NFTs
      setAccountError(null);
      const status = await fetchNFTs();
      
      if (status === 'missing') {
        setAccountError('Account may still be activating. Trying again...');
        await new Promise(resolve => setTimeout(resolve, 3000));
        await fetchNFTs();
      }
    } catch (err: unknown) {
      console.error('Failed to fund wallet:', err);
      setAccountError(`Failed to fund account: ${errorText(err)}`);
    } finally {
      setIsFunding(false);
    }
  };
  
  // Fetch NFTs with proper error handling
  const fetchNFTs = async (): Promise<'ok' | 'missing' | 'error'> => {
    try {
      // The first paint already uses loading=true. Later polls must not
      // replace the view, or keyboard focus is thrown away every 10 seconds.
      
      // Fetch NFTs directly from the user's wallet
      console.log(`Fetching NFTs from account: ${wallet.address}`);
      
      let ownedNFTs: NFT[] | undefined;
      try {
        ownedNFTs = await getOwnedNFTs(wallet);
      } catch (nftError: unknown) {
        if (isAccountMissing(nftError)) {
          setAccountError('Your account does not exist on the XRPL yet. It needs to be funded with XRP.');
          setNfts([]);
          return 'missing';
        } else {
          // For other errors, rethrow
          throw nftError;
        }
      }
      
      // Compare with previous count to detect new NFTs
      const currentCount = ownedNFTs.length;
      const prevCount = prevNftCountRef.current;
      
      console.log(`Found ${currentCount} NFTs (previously had ${prevCount})`);
      
      // Mark new NFTs if count increased (and we're not initializing)
      if (prevCount > 0 && currentCount > prevCount) {
        const enhancedNFTs = ownedNFTs.map(nft => ({
          ...nft,
          // Mark as new if it matches our last minted token ID or if we don't have a specific ID
          isNew: lastMintedTokenId ? nft.NFTokenID === lastMintedTokenId : true
        }));
        setNfts(enhancedNFTs);
      } else {
        setNfts(ownedNFTs);
      }
      
      // Update the reference count
      prevNftCountRef.current = currentCount;
      setAccountError(null);
      return 'ok';
    } catch (err: unknown) {
      console.error('Failed to fetch NFTs:', err);
      setNfts([]);
      setAccountError(`Error fetching NFTs: ${errorText(err)}`);
      return 'error';
    } finally {
      setLoading(false);
    }
  };
  
  useEffect(() => {
    fetchNFTs();
    // Set up polling for new NFTs
    const interval = setInterval(fetchNFTs, 10000);
    return () => clearInterval(interval);
  }, [wallet, lastMintedTokenId]);

  useEffect(() => {
    const view = loading ? 'loading' : accountError ? 'error' : pet ? 'pet' : 'eggs';
    if (view === 'loading') {
      focusedView.current = 'loading';
      return;
    }
    if (view === focusedView.current) {
      return;
    }
    focusedView.current = view;
    const target = view === 'error' ? alertRef.current : headingRef.current;
    target?.focus();
  }, [accountError, pet, loading]);
  
  const handleMintEgg = async () => {
    try {
      setLoading(true);
      setNotice('');
      setActionError('');
      setMintingStatus('Preparing to mint NFT...');
      
      // In a real app, this would happen on the backend after payment verification
      // For demo, we'll mint directly from the frontend
      const eggUri = "ipfs://QmXExS4BMc1YrH6iWERyryFKXdve5YUFJf1oaYxLxdvGmZ";
      
      // Store the current NFT count to compare after minting
      prevNftCountRef.current = nfts.length;
      
      // Clear any previous mint token ID
      setLastMintedTokenId(null);
      
      // Show status instead of alert for better UX
      setMintingStatus('Submitting NFT minting transaction to XRPL...');
      
      let result: MintOutcome | undefined;
      try {
        result = mintOutcome(await mintNFT(wallet, eggUri));
        console.log("Mint result:", result);
        
        if (result && result.verified) {
          setMintingStatus('NFT minted successfully! Refreshing your collection...');
        } else {
          setMintingStatus('Transaction submitted. Waiting for confirmation...');
        }
      } catch (mintError: unknown) {
        console.error("Error during NFT minting:", mintError);
        setMintingStatus('Error minting NFT. Using fallback approach...');
        setActionError(mintError instanceof Error ? mintError.message : 'Unknown minting error');
        
        // Fetch NFTs anyway to show what's available
        const masterWallet = { 
          address: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh', 
          seed: 'snoPBrXtMeMyMHUVTgbuqAfg1SUTb' 
        };
        const existingNFTs = await getOwnedNFTs(masterWallet);
        
        // Use existing NFTs as fallback result
        result = {
          nfts: existingNFTs,
          nft_count: existingNFTs.length,
          verified: false,
          error: mintError instanceof Error ? mintError.message : 'Unknown minting error',
          tx_hash: 'error-no-hash'
        };
      }
      
      // If the result includes updated NFTs, use them directly
      if (result && result.nfts && result.nfts.length > 0) {
        console.log(`Setting ${result.nfts.length} NFTs from mint result`);
        
        // Identify the new NFT (if we can)
        // In a real app with TokenIDs returned from minting, we'd use that
        // For now, we'll assume it's the last one if count increased
        if (result.nfts.length > prevNftCountRef.current) {
          // Sort by serial number (descending) to find the newest one
          const sortedNFTs = [...result.nfts].sort((a, b) => 
            (b.SerialNumber || 0) - (a.SerialNumber || 0)
          );
          
          // Assume the first one is the newest. Use the local id: setState has not rendered yet.
          const newTokenId = sortedNFTs[0]?.NFTokenID;
          if (newTokenId) {
            setLastMintedTokenId(newTokenId);
            console.log('New NFT identified:', newTokenId);
          }
          
          // Mark the new NFTs
          const enhancedNFTs = result.nfts.map((nft: NFT) => ({
            ...nft,
            isNew: newTokenId != null && nft.NFTokenID === newTokenId
          }));
          
          setNfts(enhancedNFTs);
        } else {
          // Just use the NFTs as-is
          setNfts(result.nfts);
        }
      } else {
        // Otherwise, fetch NFTs separately with a retry mechanism
        console.log("Fetching NFTs after mint...");
        // Try fetching a few times to allow for ledger finalization
        let retries = 3;
        let ownedNFTs: NFT[] = [];
        
        while (retries > 0) {
          try {
            ownedNFTs = await getOwnedNFTs(wallet);
            if (ownedNFTs.length > prevNftCountRef.current) {
              // Success! We found the new NFTs
              break;
            } else {
              setMintingStatus(`Waiting for NFT to appear (attempt ${4-retries}/3)...`);
              // Wait 2 seconds between retries
              await new Promise(resolve => setTimeout(resolve, 2000));
            }
          } catch (err) {
            console.warn('Error fetching NFTs, retrying:', err);
          }
          retries--;
        }
        
        if (ownedNFTs.length > prevNftCountRef.current) {
          // We have more NFTs than before, mark the new ones
          const enhancedNFTs = ownedNFTs.map(nft => ({
            ...nft,
            // Mark all new NFTs since we can't easily identify just one
            isNew: true
          }));
          setNfts(enhancedNFTs);
        } else {
          // Just use whatever we got
          setNfts(ownedNFTs);
        }
      }
      
      // Show the outcome in the page instead of a blocking dialog.
      if (!result) {
        throw new Error("Failed to mint NFT");
      }
      setMintingStatus('');
      if (result.error) {
        setNotice('');
      } else {
        setNotice(
          `NFT minting result: ${result.result?.engine_result || 'Success'}. ` +
          `You now have ${result.nft_count || result.nfts?.length || '?'} NFTs. ` +
          `Transaction hash: ${result.tx_hash?.substring(0, 10) || 'unknown'}.`
        );
        setActionError('');
      }
    } catch (err: unknown) {
      console.error('Failed to mint NFT:', err);
      setMintingStatus('');
      setActionError(err instanceof Error ? err.message : 'Failed to mint NFT');
    } finally {
      setLoading(false);
    }
  };
  
  const handleHatch = async (nftId: string) => {
    try {
      setHatching(true);
      setSelectedNFT(nftId);
      setActionError('');
      
      // Generate random DNA
      const dna = Array.from({ length: 32 }, () => 
        Math.floor(Math.random() * 16).toString(16)
      ).join('');
      
      // Create pet from DNA
      setPet({
        id: nftId,
        dna: dna,
        stats: petStatsFromDna(dna),
      });
      
      // In a real app, we would call the oracle service to sign the DNA on-chain
      // await fetch('http://localhost:8081/hatch', {
      //   method: 'POST',
      //   headers: { 'Content-Type': 'application/json' },
      //   body: JSON.stringify({ address: wallet.address, nft_id: nftId }),
      // });
      
    } catch (err) {
      console.error('Failed to hatch egg:', err);
      setActionError('Failed to hatch egg. Please try again.');
    } finally {
      setHatching(false);
    }
  };
  
  if (loading) {
    return <div aria-busy="true" style={{ maxWidth: '600px', margin: '0 auto', padding: '20px' }}>
      <h1 tabIndex={-1}>Your Eggs</h1>
      <p role="status">{mintingStatus || 'Loading your NFTs...'}</p>
    </div>;
  }
  
  // Display account not found error with funding button
  if (accountError) {
    return <div style={{ maxWidth: '600px', margin: '0 auto', padding: '20px' }}>
      <h1 tabIndex={-1}>Your Eggs</h1>
      <div
        ref={alertRef}
        tabIndex={-1}
        role="alert"
        style={{ 
          padding: '15px', 
          backgroundColor: colors.warningBg, 
          color: colors.warning,
          borderLeft: `4px solid ${colors.warning}`, 
          marginBottom: '20px',
          borderRadius: '4px'
        }}
      >
        <p style={{ margin: '0 0 10px 0' }}>
          <strong>{accountErrorTitle(accountError)}</strong>
        </p>
        <p>{accountError}</p>
        
        {!accountError.startsWith('Error fetching') && (
          <button
            type="button"
            onClick={fundWallet}
            disabled={isFunding}
            style={buttonStyle('primary', isFunding)}
          >
            {isFunding ? 'Funding...' : 'Fund My Account with 50 XRP'}
          </button>
        )}
      </div>
      
      {!accountError.startsWith('Error fetching') && (
        <p>
          The XRPL requires accounts to be funded with a minimum reserve of XRP before they can be used.
          Click the button above to fund your account with 50 XRP from the master test account.
        </p>
      )}
    </div>;
  }
  
  if (pet) {
    return (
      <div style={{ maxWidth: '600px', margin: '0 auto', padding: '20px' }}>
        <h1 ref={headingRef} tabIndex={-1}>Your Pet</h1>
        
        <div style={{ 
          border: `1px solid ${colors.border}`, 
          borderRadius: '8px', 
          padding: '20px', 
          marginBottom: '20px' 
        }}>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: '20px' }}>
            <div aria-hidden="true" style={{
              width: '100px',
              height: '100px',
              borderRadius: '50%',
              background: `linear-gradient(135deg, #${pet.dna.substring(0, 6)}, #${pet.dna.substring(6, 12)})`,
              marginRight: '20px'
            }}></div>
            
            <div>
              <h2>Creature #{shortId(pet.id)}...</h2>
              <p>DNA: {pet.dna.substring(0, 10)}...</p>
            </div>
          </div>
          
          <h3>Stats</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <StatMeter label="Strength" value={pet.stats.strength} color="#9b1c1c" />
            <StatMeter label="Speed" value={pet.stats.speed} color="#0f766e" />
            <StatMeter label="Intelligence" value={pet.stats.intelligence} color="#3730a3" />
            <StatMeter label="Endurance" value={pet.stats.endurance} color="#92400e" />
          </div>
        </div>
        
        <button
          type="button"
          onClick={() => setPet(null)}
          style={buttonStyle('neutral')}
        >
          Back to Eggs
        </button>
      </div>
    );
  }
  
  return (
    <div style={{ maxWidth: '600px', margin: '0 auto', padding: '20px' }}>
      <h1 ref={headingRef} tabIndex={-1}>Your Eggs</h1>

      {actionError && (
        <div role="alert" style={{ ...alertStyle, marginBottom: '16px' }}>{actionError}</div>
      )}
      {notice && (
        <div role="status" style={{ ...statusStyle, marginBottom: '16px' }}>{notice}</div>
      )}
      
      <div style={{ marginBottom: '20px' }}>
        <button
          type="button"
          onClick={handleMintEgg}
          disabled={loading}
          aria-describedby="mint-hint"
          style={buttonStyle('primary', loading)}
        >
          {loading ? 'Minting...' : 'Mint Test Egg NFT'}
        </button>
        
        {mintingStatus && (
          <div role="status" style={{ 
            marginTop: '10px', 
            padding: '10px', 
            backgroundColor: '#f8f9fa', 
            borderLeft: `4px solid ${colors.primary}`,
            borderRadius: '4px',
            color: colors.text
          }}>
            <p style={{ margin: 0, fontSize: '16px' }}>
              {mintingStatus}
            </p>
          </div>
        )}
        
        <p id="mint-hint" style={{ color: colors.muted, fontSize: '16px', marginTop: '10px' }}>
          This button directly mints an egg NFT for testing. In the real game, NFTs are minted after payment.
        </p>
      </div>
      
      {nfts.length === 0 ? (
        <div>
          <p>You don't have any eggs yet. Buy one from the shop or mint a test egg.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px' }}>
          {nfts.map((nft) => (
            <div
              key={nft.NFTokenID}
              className={nft.isNew ? 'egg-new' : undefined}
              style={{ 
                border: nft.isNew ? `2px solid ${colors.action}` : `1px solid ${colors.border}`, 
                borderRadius: '8px', 
                padding: '15px', 
                textAlign: 'center',
                width: '170px',
                position: 'relative'
              }}
            >
              {nft.isNew && (
                <span style={{
                  position: 'absolute',
                  top: '-10px',
                  right: '-10px',
                  backgroundColor: colors.action,
                  color: colors.onPrimary,
                  borderRadius: '999px',
                  padding: '2px 8px',
                  fontSize: '12px',
                  fontWeight: 'bold'
                }}>
                  New
                </span>
              )}
              
              <div aria-hidden="true" style={{
                width: '80px',
                height: '80px',
                borderRadius: '50%',
                background: nft.isNew 
                  ? 'linear-gradient(45deg, #a8e063, #1b5e20)' 
                  : 'linear-gradient(45deg, #f9c5d1, #3730a3)',
                margin: '0 auto 15px'
              }}></div>
              
              <p style={{ 
                fontWeight: nft.isNew ? 'bold' : 'normal',
                color: nft.isNew ? colors.success : colors.text
              }}>
                NFT ID: {shortId(nft.NFTokenID)}...
              </p>
              
              <button
                type="button"
                onClick={() => handleHatch(nft.NFTokenID)}
                disabled={hatching && selectedNFT === nft.NFTokenID}
                style={buttonStyle(nft.isNew ? 'action' : 'primary', hatching && selectedNFT === nft.NFTokenID)}
              >
                {hatching && selectedNFT === nft.NFTokenID
                  ? `Hatching egg ${shortId(nft.NFTokenID)}`
                  : `Hatch egg ${shortId(nft.NFTokenID)}`}
              </button>
            </div>
          ))}
        </div>
      )}
      
      <div style={{ marginTop: '20px', padding: '15px', background: '#f8f9fa', borderRadius: '5px' }}>
        <h3>XRPL Integration</h3>
        <p>These are actual NFTs stored on the XRPL ledger.</p>
        <p style={{ marginTop: '10px', fontSize: '16px', color: colors.muted }}>
          When minting NFTs directly, we use the connected wallet's funds to pay the transaction fee.
          In a production environment, this would happen on the backend after purchase verification.
        </p>
      </div>
    </div>
  );
}