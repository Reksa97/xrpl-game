# Arkkitehtuuri

Creature Crafter on jaettu viiteen osaan, jotka eivät muodosta yhtä suljettua silmukkaa. Käyttöliittymä puhuu proxylle. Oracle, matchmaker ja SDK ovat erillisiä, ja pelin taistelulaskenta elää Go-paketissa jota HTTP-palvelu ei kutsu.

```
Selain (frontend/src)
  |  fetch, siemen mukana submit-kutsussa
  v
Express-proxy (frontend/server.js :3001)
  |  HTTP JSON-RPC, kun XRPL_TESTNET ei ole 1
  v
Kovakoodattu etäsolmu (frontend/server.js:18-19)
  tai, vain kun XRPL_TESTNET=1, julkinen testnet

Selain ei kutsu oraclea eikä matchmakeria.
SDK ei ole frontendin riippuvuus.
Go-palvelut eivät käytä internal/xrplclient-yhteyttä.
```

## Frontend

React-sovellus on `frontend/src`. `App` näyttää ensin yhteystestin ja sen jälkeen joko munakaupan tai lemmikin ja areenan.

- `frontend/src/components/EggShop.tsx` luo lompakon `xrpl`-kirjaston `Wallet.generate`-kutsulla, tallentaa sen `localStorage`-avaimeen `xrpl_wallet` ja näyttää saldon.
- `frontend/src/components/Pet.tsx` listaa NFT:t proxyn kautta, yrittää mintata ja kuoriutuu paikallisesti arvotulla DNA:lla. Stats tulevat `frontend/src/game/stats.ts`-funktiosta `petStatsFromDna`.
- `frontend/src/components/Battle.tsx` arpoo voiton selaimessa. Se ei kutsu matchmakeria. Palkinnon lunastus kutsuu `claimReward`.
- `frontend/src/xrpl-direct.ts` on ainoa XRPL-asiakas. Proxy-osoite on kovakoodattu `http://localhost:3001`. Munakaupan osoite on kovakoodattu samassa tiedostossa (rivi 676). Vite-määrittely korvaa `import.meta.env.VITE_EGG_SHOP_ADDR`-nimen kovakoodatulla osoitteella (`frontend/vite.config.ts:49-51`), joten `.env` ei ohjaa kauppaa.

Vite kuuntelee porttia 3002 (`frontend/vite.config.ts`). Dev-palvelin välittää polut `/api/matchmaker`, `/api/oracle`, `/api/xrpl-proxy` ja `/api/fund-account`. Asiakas ohittaa matchmaker- ja oracle-välityksen ja kutsuu proxyä suoraan portista 3001.

`docker-compose.yml` julkaisee frontend-kontin porttiin 3000 ja käynnistää `npm run dev`, joka kuuntelee 3002:ta. Samassa tiedostossa XRPL-kontin portti 80 julkaistaan isännän porttiin 8080, joka on myös matchmakerin portti.

## Proxy

`frontend/server.js` on Express-palvelu portissa 3001. Se tekee neljä asiaa:

1. Välittää JSON-RPC-kutsut eteenpäin (`POST /api/xrpl-proxy`).
2. Allekirjoittaa kutsujan antaman transaktion kutsujan antamalla salaisuudella (`method: submit`).
3. Rahoittaa tilin (`POST /api/fund-account`) standalone-genesis-tililtä, kun testnet-lippu ei ole päällä.
4. Tarjoaa `GET /` ja `GET /test` diagnostiikkaa.

Kun `XRPL_TESTNET` ei ole `1`, `xrplClient` lähettää HTTP POST -pyynnön kovakoodattuun osoitteeseen (`frontend/server.js:18-19` ja `81-99`). Kun lippu on `1`, luku- ja submit-kutsut käyttävät julkista testnet-WebSocketia ja rahoitus käyttää julkista faucetia. Tämä dokumentti ei käske kytkeä lippua päälle.

`wallet_generate` palauttaa testnet-lipulla uuden lompakon siemenen (`frontend/server.js:474-481`). Muulloin se välittää solmun vastauksen, jos siinä on tili ja siemen. Jos solmu ei palauta molempia kenttiä tai kutsu epäonnistuu, proxy vastaa HTTP 502 eikä kokoa tiliä paikallisesta materiaalista.

## SDK

`sdk/index.ts` vie luokan `CreatureCrafterSDK`. Konstruktori valitsee verkon nimellä `testnet`, `devnet` tai `mainnet` (`sdk/index.ts:61-65`) ja luo `xrpl`-kirjaston `Client`-olion, ellei kutsujan injektoi `Ledger`-toteutusta.

Metodit:

- `connect`, `disconnect`, `getBalance`, `getOwnedNFTs` lukevat kirjanpitoa.
- `createTestWallet` kutsuu injektoidun asiakkaan `fundWallet`-metodia.
- `buyEgg` ja `mintNFT` täyttävät, allekirjoittavat ja kutsuvat `submitAndWait`.
- `findBattle` tekee HTTP POST -kutsun annettuun matchmaker-osoitteeseen polkuun `/match`.
- `claimReward` palauttaa paikallisen paikanpitäjän eikä lähetä transaktiota.

Oletusvienti `sdk` rakentuu ilman injektoitua asiakasta ja osoittaa testnetiin. Frontend ei tuo moduulia. Testit antavat valelehtikirjan, jonka `submitAndWait` heittää eikä lähetä (`sdk/sdk.test.ts`).

## Go-backend

Moduuli on `creature-crafter/backend` (Go 1.22, Gin).

`internal/game/pet.go` johtaa neljä stats-arvoa DNA-heksasta. Kaava on sama kuin `frontend/src/game/stats.ts`. `internal/game/arena.go` simuloi taistelun kestävyydestä, voimasta ja nopeudesta ja laskee palkkion. Kumpaakaan pakettia ei kutsu `cmd/oracle` eikä `cmd/matchmaker`.

`internal/xrplclient/client.go` funktio `New` palauttaa virheen eikä avaa yhteyttä. Testi `TestNewDoesNotConnect` varmistaa sen.

### Oracle

`backend/cmd/oracle/main.go` kuuntelee `:8081`.

- `POST /mint` lukee JSON-kentät `address` ja `payment_tx`. Se ei tarkista maksua eikä lähetä NFT-transaktiota. Kelvollinen JSON, myös tyhjä objekti, saa vastauksen `{"success": true}` (`backend/cmd/oracle/main.go:35-44`).
- `POST /hatch` arpoo 16 tavun DNA:n ja palauttaa `tx_hash`-kentässä merkkijonon `simulated_tx_hash`. Se ei tarkista, että osoite omistaa `nft_id`-tunnisteen.

Frontendin kuoriutuminen ei kutsu tätä palvelua. Kutsu on kommentoitu `frontend/src/components/Pet.tsx:284-289`. DNA arvotaan selaimessa.

### Matchmaker

`backend/cmd/matchmaker/main.go` kuuntelee `:8080`. `POST /match` lukee `address` ja `pet_id`, arpoo voiton `math/rand`-kutsulla ja palauttaa aina `spark: 10`. Se ei lataa lemmikkiä eikä kutsu `game.Battle`.

Käyttöliittymän areena ei kutsu tätä reittiä. SDK:n `findBattle` on ainoa kutsujakoodi, ja sitä käyttävät vain SDK-testit.

## Hook

`hook/src/lib.rs` on `no_std`-luonnos, joka yrittäisi polttaa yhden prosentin XRP-maksusta. Sitä ei ole kytketty solmuun, eikä CI rakenna Rust-koodia.

## Mitä silmukka oikeasti tekee

| Askel | Toteutus nyt |
| --- | --- |
| Lompakko | Selain generoi siemenen ja tallentaa sen `localStorageen` |
| Rahoitus | Proxy allekirjoittaa maksun standalone-genesis-tililtä, tai testnet-lipulla faucet |
| Munan osto | Selain lähettää Payment-transaktion proxyn `submit`-reitille. Oraclea ei kutsuta. |
| Mint | Selain pyytää proxyä allekirjoittamaan `NFTokenMint` genesis-tilin siemenellä |
| Kuoriutuminen | Paikallinen satunnainen DNA ja `petStatsFromDna` |
| Taistelu | Selaimen `Math.random`. Go-areena ja matchmaker ovat irrallaan. |
| Palkkio | `claimReward` lähettää XRP:tä genesis-tililtä käyttäjän osoitteeseen proxyn kautta |
