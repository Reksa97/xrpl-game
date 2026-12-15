# Ympäristömuuttujat

Tässä ovat nimet ja se, mikä koodi niitä lukee. Arvoja ei ole. Paikallinen mock-työ jättää verkkolipun asettamatta tai CI:n käyttämään pois-asentoon. Älä kytke testnet-lippua päälle mock-kierroksella.

Go-backend ei lue ympäristöä. Oracle ja matchmaker kuuntelevat kiinteitä portteja.

## Prosessi

| Nimi | Missä luetaan | Merkitys |
| --- | --- | --- |
| `XRPL_TESTNET` | `frontend/server.js:24`, `frontend/tests/helpers/testnet.js:5`, `tests/nft-minting.test.ts:1`, `.github/workflows/ci.yml` | Vain yksi sovittu arvo kytkee proxyn julkiseen testnetiin ja päästää verkkotestit ajoon. Muut arvot pitävät testit ohitettuina. Proxyn prosessi käyttää silloin kovakoodattua etäsolmua, ei mockia. |
| `NODE_ENV` | `frontend/server.js:720`, asetetaan `frontend/vitest.config.js` | Testiarvo estää proxyä kuuntelemasta porttia. |

## Vite ja Compose

Nämä nimet esiintyvät `frontend/.env`-tiedostossa ja `docker-compose.yml`-palvelun `environment`-listassa. Nykyinen TypeScript-asiakas ei lue niitä ajon aikana. `frontend/vite.config.ts:49-51` korvaa `VITE_EGG_SHOP_ADDR`-nimen käännösaikaisella vakio-osoitteella.

| Nimi | Missä nimi esiintyy |
| --- | --- |
| `VITE_XRPL_WS` | `frontend/.env`, `docker-compose.yml` |
| `VITE_XRPL_HTTP` | `docker-compose.yml` |
| `VITE_EGG_SHOP_ADDR` | `frontend/.env`, `docker-compose.yml`, `frontend/vite.config.ts` |
| `VITE_LOCAL_DEVELOPMENT` | `frontend/.env`, `docker-compose.yml` |
| `VITE_XRPL_DEBUG` | `docker-compose.yml` |
| `VITE_ENABLE_PROXY` | `docker-compose.yml` |
| `VITE_MATCHMAKER_URL` | `frontend/.env` |
| `VITE_ORACLE_URL` | `frontend/.env` |
| `NODE_TLS_REJECT_UNAUTHORIZED` | `docker-compose.yml:31` |

`NODE_TLS_REJECT_UNAUTHORIZED` on asetettu Compose-tiedostossa tavalla, joka kytkee TLS-varmenteen tarkistuksen pois frontend-kontissa. Sitä ei tarvita mock-testeihin. Perustelu ja korjausehdotus ovat [security-review.md](security-review.md).

`frontend/.env` on versionhallinnassa (`.gitignore` ohittaa vain `node_modules`). Tiedosto ei ole salaisuusvarasto; se nimeää paikallisia URL-osoitteita ja julkisen tiliosoitteen. Siemeniä ei kuulu ympäristötiedostoon eikä dokumenttiin.
