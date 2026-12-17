# Testit

CI-tiedosto `.github/workflows/ci.yml` käynnistyy jokaisesta pushista ja pull requestista. Ainoa job on `test`. Se ei rakenna imagea, ei julkaise pakettia eikä ota sovellusta käyttöön.

Job käyttää Nodea 22 ja Go:ta 1.22. Frontend ja SDK saavat ympäristöön nimen `XRPL_TESTNET` arvolla joka pitää verkkotestit pois. Backendissä ajetaan `gofmt -l` ja `go test ./...`.

## Frontend

Komento `npm test` on `vitest run` (`frontend/package.json`). Oletusympäristö on Node (`frontend/vitest.config.js`), ja `NODE_ENV` on `test`, joten `server.js` ei kuuntele porttia. Komponenttitestit merkitsevät tiedoston `@vitest-environment jsdom`. Ne korvaavat `xrpl-direct`-moduulin ja `fetch`-kutsun, eivätkä avaa verkkoa.

Aina ajetaan:

- `frontend/src/game/stats.test.ts` vertaa DNA-statsit Go-kaavaan.
- `frontend/src/errors.test.ts` lukee virhetekstin `Error`-oliosta, merkkijonosta ja `message`-kentästä.
- `frontend/src/components/EggShop.test.tsx` munakauppa, näppäimistö ja virheet.
- `frontend/src/components/Pet.test.tsx` munat, kuoriutuminen, tilivirhe ja haun virhe.
- `frontend/src/components/Battle.test.tsx` taistelu, tappio ja palkkion virhe.
- `frontend/src/components/App.test.tsx` hyppylinkki, fokus ja yhteyden virhe.
- `frontend/src/components/ConnectionStatus.test.tsx` proxyn tila, HTTP- ja XRPL-virhe, rikkoutunut JSON, uudelleenyritys, epäonnistunut ping ja irrotus kesken haun.
- `frontend/src/xrpl-connection-test.test.tsx` yhteystestin taulu, XRPL-virhe, rikkoutunut runko ja myöhäinen vastaus.
- `frontend/tests/unit/xrpl-direct.test.js` lukee tilin ja NFT:t `fetch`-valella. Yksikään kutsu ei ole `submit`.
- `frontend/tests/unit/xrpl-direct-payments.test.js` kokoaa maksun, mintin, palkkion ja rahoituksen `fetch`-valella. Selain ei lähetä, ja viiveet ajetaan heti.
- `frontend/tests/unit/proxy-read.test.js` tarkistaa että metodi puuttuu, `account_nfts` välittyy vakoillun asiakkaan kautta, lukuvirhe palautetaan ilman lähetystä, ja `submit` ilman kenttiä hylätään ennen `xrplClient.submit`-kutsua.
- `frontend/tests/unit/proxy-routes.test.js` kattaa `GET /test`, `ledger_accept`, lompakon välityksen, rahoitusreitin ja proxyn `submit`-haaran vakoillulla asiakkaalla.
- `frontend/tests/unit/fundAccount.test.js` ja `submitTransaction.test.js` korvaavat solmukutsut.
- `frontend/tests/unit/signTransaction.test.js` allekirjoittaa paikallisesti muistissa. Se ei lähetä.
- `frontend/tests/unit/xrplClient.test.js` ja `testnet-guard.test.js`.
- `frontend/tests/server.test.js` kutsuu `GET /` muistissa. Testnet-lohko on `skipIf`.

Verkkoon menevät lohkot, ohitettuina kun `XRPL_TESTNET` ei ole `1`:

- `frontend/tests/integration/nft-minting.test.js`
- `frontend/tests/integration/server-api.test.js`
- `frontend/tests/integration/xrpl-integration.test.js`
- `frontend/tests/server.test.js` (jälkimmäinen `describe`)
- `frontend/tests/xrpl.test.js`
- `frontend/tests/xrpl-nft-api.test.js`

`npm run test:testnet` asettaa lipun ja ajaa nämä. Sitä ei käytetä mock-kierroksella eikä CI:ssä. `frontend/tests/helpers/testnet.js` kieltää mainnet-osoitteet ja sallii vain yhden julkisen testnet-URL:n, jos joku siitä huolimatta yhdistää.

## SDK

`cd sdk && npm test` ajaa `sdk/sdk.test.ts`. Jokainen tapaus rakentaa `CreatureCrafterSDK`-olion injektoidulla asiakkaalla. `submitAndWait` heittää, myös `buyEgg`- ja `mintNFT`-kutsussa, joka allekirjoitetaan vain muistissa. Oletushinta on 10 XRP ja mintin oletusliput tarkistetaan samasta kieltäytymisestä. `findBattle` käyttää `fetch`-valetoteutusta osoitteeseen `http://matchmaker.local` ja hylkää väärän muotoisen vastauksen, lukukelvottoman rungon ja puuttuvan tilakoodin. `claimReward` ei yhdistä. Puuttuva saldo ja nollasaldo tarkistetaan. Hana, joka heittää, ei lähetä. Tuntematon verkkonimi heittää ennen asiakkaan luontia.

`npm run lint` on `tsc --noEmit`.

## Backend

`cd backend && go test ./...` kattaa:

- `internal/game` DNA-statsit ja taistelukierrokset, ilman satunnaislähteen verkkoa (`arena_test.go` antaa oman `intn`-funktion).
- `internal/xrplclient` varmistaa että `New` ei palauta asiakasta.
- `cmd/oracle` ja `cmd/matchmaker` käyttävät `httptest`-kutsua. Mint-testi odottaa onnistumista ilman lähetystä, myös tyhjällä objektilla. Hatch-testi hylkää rikkinäisen JSONin ja muuten odottaa 32 heksmerkkiä ja simuloitua tiivistettä, myös tyhjällä objektilla. Match-testi odottaa palkkiota 10 myös tyhjällä objektilla. Areenan testi tarkistaa osuman alarajan, kierroskaton voiton ja julkisen `Battle`-tuloksen muodon.

## Mitä CI ei aja

- Juuren `tests/` (Jest, Puppeteer). Skriptit kuten `tests/direct-xrpl-test.js` ja `tests/run-rippled-test.sh` on kirjoitettu oikeaa solmua varten.
- `hook/` Rust-koodi.
- `frontend` `npm run build`.
- Docker Compose.

`gofmt`-ero kaataa CI:n, koska workflow vaatii tyhjän `gofmt -l` -tulosteen.
