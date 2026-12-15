# Creature Crafter

XRPL-pohjaisen pelisilmukan todiste: muna, lemmikki, taistelu ja palkkio. Sama apukirjasto on erillisenä SDK:na.

Tämä README kuvaa repositorion nykyisen koodin. Vanhemmat juuren muistiot (`PLAN.md`, `ENABLE_NFT.md`, `FINAL_*.md`, `ULTIMATE_SOLUTION.md`, `SIGNING_SOLUTION.md`) ovat historiallisia eivätkä ole ajan tasalla.

## Osat

| Osa | Polku | Rooli |
| --- | --- | --- |
| Frontend | `frontend/` | React + Vite -käyttöliittymä ja Express-proxy (`frontend/server.js`) |
| SDK | `sdk/` | TypeScript-kirjasto lompakolle, NFT-luvulle ja taisteluhaulle. Frontend ei tuo sitä sisään. |
| Go-backend | `backend/` | Kaksi Gin-palvelua ja pelilogiikka, joka ei ole kytketty HTTP-käsittelijöihin |
| Oracle | `backend/cmd/oracle` | `POST /mint` ja `POST /hatch` portissa 8081 |
| Matchmaker | `backend/cmd/matchmaker` | `POST /match` portissa 8080 |
| Hook | `hook/` | Kääntämätön Rust-luonnos. CI ei rakenna sitä. |

Tarkempi kartta on [docs/architecture.md](docs/architecture.md).

## Paikallinen kehitys ilman verkkoa

Älä käynnistä `frontend/server.js`-proxyä äläkä Dockerin XRPL-solmua, jos tarkoitus on pysyä mockeissa. Proxy ottaa oletuksena yhteyden kovakoodattuun etäsolmuun. `XRPL_TESTNET=1` avaa julkisen testnetin.

Mockattu kehityssilmukka on testikomennoissa:

```bash
cd backend && go test ./...
cd sdk && npm ci && npm test
cd frontend && npm ci && XRPL_TESTNET=0 npm test
```

Oracle ja matchmaker voi käynnistää paikallisesti, koska ne eivät avaa XRPL-yhteyttä. Ne ovat tynkiä, eivät maksun tarkistajia. Ohje: [docs/local-development.md](docs/local-development.md).

## Testit ja ympäristö

CI (`.github/workflows/ci.yml`) ajaa samat kolme tarkistusta jokaiselle pushille ja pull requestille. Se ei julkaise eikä ota käyttöön mitään.

- Testit: [docs/testing.md](docs/testing.md)
- Ympäristömuuttujien nimet, ilman arvoja: [docs/environment.md](docs/environment.md)
- Turvallisuuskatselmus: [docs/security-review.md](docs/security-review.md)
