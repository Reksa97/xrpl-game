# Paikallinen kehitys mockeilla

Tämän repositorion turvallinen paikallinen silmukka ei avaa XRPL-yhteyttä, ei allekirjoita transaktiota eikä käynnistä solmua. Mockit ovat testien valeyhteyksiä ja kahta Go-tynkäpalvelua.

Älä aja tässä silmukassa:

- `frontend/server.js`, `npm start` tai `docker compose up`. Proxy ottaa oletuksena yhteyden kovakoodattuun etäsolmuun (`frontend/server.js:18-19`).
- `XRPL_TESTNET=1`. Se kytkee julkisen testnetin ja faucetin (`frontend/server.js:23-44` ja `253-298`).
- `./start-dev.sh`, `./start-firebase.sh` tai `make firebase`. Ne käynnistävät solmun tai etätestejä.
- SDK:n oletusvientiä `sdk` ilman injektoitua asiakasta. Konstruktori ilman asiakasta valitsee testnet-osoitteen (`sdk/index.ts:67-76` ja `237`).

## Mitä mockataan

| Kohde | Miten yhteys vältetään |
| --- | --- |
| Go-pelilogiikka | Puhtaita funktioita. `xrplclient.New` palauttaa virheen eikä soita. |
| Oracle ja matchmaker | `httptest` testissä. Prosessi itse ei importtaa XRPL-asiakasta. |
| SDK | Testi injektoi `Ledger`-olion. `submitAndWait` heittää `refusing to submit`. `fetch` on korvattu. |
| Frontendin lukukutsut | `frontend/tests/unit/xrpl-direct.test.js` korvaa `fetch`-funktion. |
| Proxyn lukureitit | `frontend/tests/unit/proxy-read.test.js` vakoilee `xrplClient.request` eikä lähetä. |
| Rahoitus ja allekirjoitus yksikkötesteissä | `fundAccount.test.js` ja `submitTransaction.test.js` korvaavat `xrplClient.submit` ja `request`. |

Integraatiotiedostot `frontend/tests/integration/` sekä `frontend/tests/server.test.js`, `xrpl.test.js` ja `xrpl-nft-api.test.js` on kääritty `describe.skipIf(!runAgainstTestnet)`. Ilman lippua ne eivät yhdistä. Juuren `tests/`-Jest-paketti ei ole tässä silmukassa eikä CI:ssä. Useat sen skriptit avaavat verkon.

## Komennot

Backend, ei verkkoa:

```bash
cd backend
go test ./...
```

SDK, valelehtikirja:

```bash
cd sdk
npm ci
npm test
```

Frontend, lukukutsut ja proxy mockattuina:

```bash
cd frontend
npm ci
XRPL_TESTNET=0 npm test
npm run lint
```

`npm run lint` on `tsc --noEmit` sekä frontendissä että SDK:ssa. Go-muoto tarkistetaan CI:ssä komennolla `gofmt -l`.

## Go-tyngät ilman kirjanpitoa

Oracle ja matchmaker voi käynnistää paikallisesti, koska niiden `main` ei avaa socketia XRPL:ään:

```bash
cd backend
go run ./cmd/oracle
go run ./cmd/matchmaker
```

Oracle kuuntelee porttia 8081, matchmaker porttia 8080, kaikilla verkkoliitännöillä. `POST /mint` vastaa onnistuneesti tarkistamatta `payment_tx`-kenttää. Älä julkaise näitä portteja. Katselmus: [security-review.md](security-review.md).

Käyttöliittymä ei käytä näitä palveluita. Munakauppa, mint ja palkkio kulkevat proxyn kautta, ja proxy ei ole mocki kun prosessi on käynnissä.

## Mitä käyttöliittymä vaatisi oikealta solmulta

`npm run dev` (Vite, portti 3002) ja erillinen `node server.js` (portti 3001) muodostavat polun, joka lukee ja allekirjoittaa oikeaa kirjanpitoa. Sitä ei käytetä mock-kehityksessä. `frontend/.env` ja `docker-compose.yml` asettavat `VITE_*`-nimiä, mutta asiakas ei lue niitä ajoon: proxy-osoite ja kauppaosoite on kovakoodattu. Nimet on listattu [environment.md](environment.md).
