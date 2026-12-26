# Testit

CI-tiedosto `.github/workflows/ci.yml` käynnistyy jokaisesta pushista ja pull requestista. Ainoa job on `test`. Se ei rakenna imagea, ei julkaise pakettia eikä ota sovellusta käyttöön.

Job käyttää Nodea 22 ja Go:ta 1.22. Frontend ja SDK saavat ympäristöön nimen `XRPL_TESTNET` arvolla joka pitää verkkotestit pois. Backendissä ajetaan `gofmt -l` ja `go test ./...`.

## Frontend

Komento `npm test` on `vitest run` (`frontend/package.json`). Oletusympäristö on Node (`frontend/vitest.config.js`), ja `NODE_ENV` on `test`, joten `server.js` ei kuuntele porttia. Komponenttitestit merkitsevät tiedoston `@vitest-environment jsdom`. Ne korvaavat `xrpl-direct`-moduulin ja `fetch`-kutsun, eivätkä avaa verkkoa.

Aina ajetaan:

- `frontend/src/game/stats.test.ts` vertaa DNA-statsit Go-kaavaan, myös tyhjän DNA:n ja yhden heksan.
- `frontend/src/errors.test.ts` lukee virhetekstin `Error`-oliosta, merkkijonosta, tyhjästä ja ei-merkkijonomuotoisesta `message`-kentästä.
- `frontend/src/a11y/styles.test.ts` ja `frontend/src/test/contrast.test.ts` tarkistavat painikkeiden ja heksavärien kontrastin.
- `frontend/src/index.test.tsx` käynnistää sovelluksen `#root`-elementtiin ja hylkää puuttuvan juuren.
- `frontend/src/components/EggShop.test.tsx` munakauppa, näppäimistö, ostoksen odotustila, tallennettu lompakko, yhdistämisen odotus, rahoituksen odotus, desimaalisaldo ja virheet.
- `frontend/src/components/Pet.test.tsx` munat, kuoriutuminen, mintin jälkeinen merkintä, mintin uudelleenluvut, mintin varaluku, epäonnistunut mintti ilman Success-ilmoitusta, kuoriutumisen virhe, rahoituksen uudelleenyritys, tilivirhe ja haun virhe.
- `frontend/src/components/Battle.test.tsx` taistelu, tasatulos, vähimmäis- ja enimmäispalkkio, tappio, palkkion virhe ja taistelun käynnistysvirhe.
- `frontend/src/components/App.test.tsx` hyppylinkki, fokus ja yhteyden virhe.
- `frontend/src/components/ConnectionStatus.test.tsx` proxyn tila, HTTP- ja XRPL-virhe, rikkoutunut JSON, uudelleenyritys, pingin päivitys, pingin XRPL- ja JSON-virhe, abort, puuttuva palvelintieto, epäonnistunut ping, irrotus kesken haun ja solmuvirhe proxyn `result.error`-kentässä.
- `frontend/src/xrpl-connection-test.test.tsx` yhteystestin taulu, XRPL-virhe, HTTP-virhe, rikkoutunut runko, merkkijonovirhe, myöhäinen vastaus ja solmuvirhe proxyn `result.error`-kentässä.
- `frontend/tests/unit/xrpl-direct.test.js` lukee tilin ja NFT:t `fetch`-valella. Yksikään kutsu ei ole `submit`. Sama asiakas käytetään uudelleen, katkaisu yhdistää uudelleen, ja `server_info`-virhe sekä `actNotFound` hylätään. Proxyn `result.error` hylätään myös: solmuvirhe ei ole puuttuva tili eikä tyhjä NFT-lista, mutta `Account not found` säilyy rahoitusvirheenä.
- `frontend/tests/unit/xrpl-direct-payments.test.js` kokoaa maksun, mintin, palkkion ja rahoituksen `fetch`-valella. Selain ei lähetä, ja viiveet ajetaan heti. Maksu ilman tulosrunkoa, HTTP-virhe, epäonnistunut ledger-askel, 30 XRP:n osto, puuttuva tiiviste, vajaa tallennettu lompakko, rahoituksen uudelleenyritys, vajaa varmistus, mintin ei-allekirjoitusvirhe, hylätty minttitulos ja jonoon jäänyt mintti kuuluvat samaan tiedostoon.
- `frontend/tests/unit/proxy-read.test.js` tarkistaa että metodi puuttuu, `account_info` ja `account_nfts` välittyvät vakoillun asiakkaan kautta, lukuvirhe palautetaan ilman lähetystä, `GET /` ei kutsu solmua, `null`-runko hylätään ennen solmua, ja `submit` ilman kenttiä hylätään ennen `xrplClient.submit`-kutsua. Epäonnistunut `wallet_generate` ei kokoa tiliä.
- `frontend/tests/unit/proxy-routes.test.js` kattaa `GET /test`, `ledger_accept`, lompakon välityksen, rahoitusreitin ja proxyn `submit`-haaran vakoillulla asiakkaalla. `GET /test` hylkää solmuvirheen, joka tulee HTTP 200 -vastauksessa joko ylimpänä tai `result.error`-kentässä. Tyhjä tililuku ei merkitse tiliä olemassa olevaksi eikä allekirjoita minttiä. Olemassa olevan tilin rahoituspyyntö säilyttää kutsujan summan. Epätäydellinen tai epäonnistunut `wallet_generate` saa 502:n.
- `frontend/tests/unit/proxy-offline-guards.test.js` lukee täyden `GET /test`-vastauksen, mintin tyhjän tililuvun jälkeisen rahoituksen ja testnet-lipun suojat ilman verkkoa: allekirjoittamaton blob, kelvoton faucet-osoite ja paikallinen `wallet_generate`.
- `frontend/tests/unit/fundAccount.test.js` ja `submitTransaction.test.js` korvaavat solmukutsut. Rahoitus hylkää tec-tuloksen ja puuttuvan ledger-tuloksen.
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

`cd sdk && npm test` ajaa `sdk/sdk.test.ts`. Jokainen tapaus rakentaa `CreatureCrafterSDK`-olion injektoidulla asiakkaalla. `submitAndWait` heittää, myös `buyEgg`- ja `mintNFT`-kutsussa, joka allekirjoitetaan vain muistissa. Oletushinta on 10 XRP ja mintin oletusliput tarkistetaan samasta kieltäytymisestä. Mukautettu mintin siirtomaksu ja liput jäävät valmisteltuun transaktioon. Kelvoton hinta ei päädy `submitAndWait`-kutsuun. `findBattle` käyttää `fetch`-valetoteutusta osoitteeseen `http://matchmaker.local`, lähettää osoitteen ja lemmikin tunnisteen, hyväksyy matchmakerin `spark`-kentän palkkiona ja hylkää väärän muotoisen vastauksen, lukukelvottoman rungon, ei-äärellisen palkkion ja puuttuvan tilakoodin. Nollapalkkio kelpaa. Onnistunut `buyEgg` ja `mintNFT` palauttavat valetun ledger-tuloksen, kun `submitAndWait` ei heitä. `claimReward` ei yhdistä, myös nollalla. Puuttuva saldo, nollasaldo ja murto-osa tarkistetaan. Hana, joka heittää, ei lähetä. Yhteyden avausvirhe ei lähetä. Katkaisu ilman yhteyttä ei kutsu asiakasta. Tuntematon verkkonimi heittää ennen asiakkaan luontia. `mainnet`-nimi injektoidulla asiakkaalla ei avaa yhteyttä.

`npm run lint` on `tsc --noEmit`.

## Backend

`cd backend && go test ./...` kattaa:

- `internal/game` DNA-statsit ja taistelukierrokset, ilman satunnaislähteen verkkoa (`arena_test.go` antaa oman `intn`-funktion). Tyhjä DNA täytetään nollilla. Tasan 32 merkin DNA säilyy. Virheelliset DNA-merkit lasketaan nolliksi. Nopeuden ja älykkyyden kokonaisjako tarkistetaan. Haastaja voi hävitä kierroskatolla.
- `internal/xrplclient` varmistaa että `New` ei palauta asiakasta.
- `cmd/oracle` ja `cmd/matchmaker` käyttävät `httptest`-kutsua. Mint-testi odottaa onnistumista ilman lähetystä, myös tyhjällä objektilla ja JSON-`null`-arvolla. Tyhjä runko ja taulukko hylätään. Hatch-testi hylkää rikkinäisen JSONin, tyhjän rungon ja taulukon, ja muuten odottaa 32 heksmerkkiä ja simuloitua tiivistettä, myös tyhjällä objektilla ja `null`-arvolla. Match-testi odottaa palkkiota 10 myös tyhjällä objektilla ja `null`-arvolla, hylkää tyhjän rungon, ja molemmat arvontatulokset esiintyvät. Väärä HTTP-metodi saa 404:n. Areenan testi tarkistaa osuman alarajan, kierroskaton voiton, julkisen `Battle`-tuloksen muodon ja tyhjät osoittimet.

## Mitä CI ei aja

- Juuren `tests/` (Jest, Puppeteer). Skriptit kuten `tests/direct-xrpl-test.js` ja `tests/run-rippled-test.sh` on kirjoitettu oikeaa solmua varten.
- `hook/` Rust-koodi.
- `frontend` `npm run build`.
- Docker Compose.

`gofmt`-ero kaataa CI:n, koska workflow vaatii tyhjän `gofmt -l` -tulosteen.
