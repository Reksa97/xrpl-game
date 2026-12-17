# Turvallisuuskatselmus

Päiväys: 2026-12-15. Kohde: tämän repositorion nykyinen `main`. Menetelmä: staattinen luku. Verkkoon ei otettu yhteyttä, transaktiota ei lähetetty, solmua ei käynnistetty eikä rahapolun koodia muutettu.

Rahapolku tarkoittaa tässä mint-lähetystä, maksun tarkistusta, allekirjoitusta ja tilisiirtoa. Havainnot ja korjaukset ovat ehdotuksia. `backend/cmd/oracle`, `frontend/server.js` ja `frontend/src/xrpl-direct.ts` jätettiin ennalleen.

Siemeniä, siemenheksaa ja solmun osoitetta ei toisteta. Viite on tiedosto ja rivi.

## Yhteenveto

| ID | Vakavuus | Havainto |
| --- | --- | --- |
| S1 | Kriittinen | Proxy allekirjoittaa standalone-genesis-tilillä ja palauttaa sen siemenen kenelle tahansa |
| S2 | Korkea | `POST /mint` vastaa onnistuneesti tarkistamatta maksua |
| S3 | Korkea | Proxyssä, oraclessa ja matchmakerissa ei ole autentikointia |
| S4 | Korkea | Selain tallettaa, näyttää ja lähettää siemeniä proxylle |
| S5 | Keskitaso | Syötteitä ei validoida ennen allekirjoitusta tai onnistumisvastausta |
| S6 | Keskitaso | Proxy välittää mielivaltaisen RPC-metodin kovakoodattuun etäsolmuun |
| S7 | Keskitaso | Palkkion suuruuden päättää selain, ja lunastus maksaa genesis-tililtä |
| S8 | Matala | TLS-tarkistus pois, siemen toistuu dokumenteissa ja käännetyssä paketissa, SDK tuntee mainnetin |

Olemassa olevat rajat, jotka pätevät vain kun niitä käytetään:

- `XRPL_TESTNET` ei ole `1` CI:ssä, ja verkkotestit on ohitettu (`frontend/tests/helpers/testnet.js:5-23`).
- Testnet-polku kieltäytyy lähettämästä allekirjoittamatonta blobia (`frontend/server.js:113-116`) ja tarkistaa klassisen osoitteen ennen faucetia (`frontend/server.js:254-257`).
- `internal/xrplclient.New` ei avaa yhteyttä.
- SDK-testien valelehtikirja kieltäytyy `submitAndWait`-kutsusta.

Nämä rajat eivät suojaa oletusproxyä eivätkä oraclea.

## S1 — Genesis-siemen proxyssä

Vakavuus: kriittinen.

XRPL:n standalone-tilan genesis-tilin siemen on julkinen vakio rippled-lähteissä. Se ei hallitse mainnetin genesis-tiliä. Se hallitsee jokaista standalone-kirjaa, jossa tiliä ei ole vaihdettu, ja mitä tahansa verkkoa johon sama siemen on kopioitu.

Proxy käyttää sitä kahteen suuntaan.

Allekirjoitus. `fundAccount` lukee tilin ja siemenen paikallisista vakioista ja lähettää `Payment`-transaktion (`frontend/server.js:307-321`). `POST /api/fund-account` kutsuu tätä ilman tunnistautumista (`frontend/server.js:661-697`). Summa tulee kutsujalta.

Palautus. Ilman testnet-lippua `wallet_generate` palauttaa genesis-materiaalin, jos solmun vastaus ei sisällä tiliä ja siementä (`frontend/server.js:487-497`) tai jos kutsu epäonnistuu (`frontend/server.js:501-510`). Jos solmu vastaa molemmat kentät, vastaus välitetään kutsujalle siemenineen (`frontend/server.js:500`). Testnet-haarassa sama reitti generoi uuden lompakon ja palauttaa sen siemenen ilman tunnistautumista (`frontend/server.js:474-481`).

Sama pari on selainpaketissa:

- `frontend/src/xrpl-direct.ts:481-487` (`getMasterWallet`)
- `frontend/src/components/Pet.tsx:168-171`
- `frontend/tests/unit/signTransaction.test.js:10-12`
- `frontend/dist/assets/index-CQ8WhAAu.js:52`

Lisäksi genesis-siemen on kirjoitettu auki vanhoihin muistioihin ja skripteihin: `ENABLE_NFT.md:94`, `ULTIMATE_SOLUTION.md:108`, `force-enable-nft.sh:156` ja `force-enable-nft.sh:193`, `tests/direct-nft-test.js:9`, `tests/direct-xrpl-test.js:15`, `tests/frontend-connection-test.js:19`, `tests/test-frontend-mintNFT.js:12`. `frontend/README.md:163-168` näyttää erillisen esimerkkisiemenen. Sitä ei ole tarkistettu kirjanpidosta.

Vaikutus. Kuka tahansa, joka tavoittaa proxyn tai standalone-solmun, voi siirtää genesis-tilin XRP:n, mintata sen nimissä ja pyytää siemenen HTTP-vastauksena ilman repoa. Selainpaketti tekee siemenestä julkisen myös ilman proxyä. Kovakoodattu etäsolmu (`frontend/server.js:18-19`) on oletuskohde. Tämän katselmuksen aikana siihen ei otettu yhteyttä, joten tilin saldoa siellä ei tiedetä.

Ehdotettu korjaus, eri muutos kuin maksulogiiikka:

1. Poista siemen HTTP-vastauksista. `wallet_generate` ei saa palauttaa genesis-materiaalia virhepolulla eikä onnistumispolulla. Tämä ei muuta `Payment`- tai `NFTokenMint`-lähetystä.
2. Poista siemen selainlähteestä, `Pet.tsx`-varapolusta, käännetystä `frontend/dist`-paketista ja yllä luetelluista muistioista. Viittaa paikalliseen kehitysavaimeen, jota ei commitoida.
3. Kiellä `signTransaction` ja `fundAccount` tunnetulle standalone-siemenelle. Korvaava paikallinen avain luetaan ympäristöstä, jota `.gitignore` peittää. Tämä muuttaa rahoituksen lähdetilin, joten se tehdään erillisellä päätöksellä eikä tässä kierroksessa.
4. Kierrätä jokainen oikea kirja, jossa tätä siementä on käytetty. Julkista siementä ei voi enää salata.

## S2 — `/mint` ilman maksutarkistusta

Vakavuus: korkea.

`handleMint` hyväksyy JSON-rungon ja palauttaa `{"success": true}` (`backend/cmd/oracle/main.go:35-44`). Kommentti samassa funktiossa sanoo, että maksun tarkistusta ei ole toteutettu. Kentillä `address` ja `payment_tx` ei ole `binding`-ehtoja. Tyhjä objekti läpäisee `BindJSON`-kutsun. Tiivistettä ei haeta kirjanpidosta, määrää ei verrata hintaan, kohdeosoitetta ei verrata kauppaan, eikä tiivistettä merkitä käytetyksi.

Testi `TestMintAcceptsPayloadWithoutSubmitting` lukitsee tämän käytöksen (`backend/cmd/oracle/main_test.go:35-47`).

Käyttöliittymä ei kutsu reittiä tänään. Munan osto on erillinen `Payment` proxyn kautta (`frontend/src/xrpl-direct.ts:674-701`). Havainto on silti rahapolun aukko: mikä tahansa myöhempi kutsuj, joka tulkitsee `success`-kentän maksetuksi, luovuttaa munan ilman maksua. Uudelleentoisto on vapaa, koska tiivistettä ei tallenneta.

`POST /hatch` on sama luottamusaukko eri omaisuudelle. Se palauttaa satunnaisen DNA:n ja kiinteän `tx_hash`-arvon `simulated_tx_hash` ilman omistajuustarkistusta (`backend/cmd/oracle/main.go:46-62`). Selain ei kutsu sitä; kutsu on kommentoitu (`frontend/src/components/Pet.tsx:284-289`).

Ehdotettu korjaus, ei toteutettu tässä kierroksessa:

1. Hylkää tyhjä tai väärän muotoinen `address` ja `payment_tx` ennen onnistumista.
2. Hae maksutransaktio vain luotetusta, erikseen konfiguroidusta solmusta. Vaadi validoitu `Payment`, jonka kohde on kauppa, määrä on sovittu hinta ja `Account` on pyynnön osoite.
3. Tallenna tiiviste ennen onnistumisvastausta. Toinen kutsu samalla tiivisteellä hylätään.
4. Älä palauta `success: true`, ennen kuin kohdat 1–3 pitävät. Kunnes ne pitävät, vastauksen pitää olla eksplisiittinen "ei tarkistettu", jos reitti ylipäätään jää auki.
5. Hatch saa palauttaa DNA:n vasta, kun `nft_id` on pyytäjän omistuksessa. Simuloitua tiivistettä ei pidä esittää transaktion tunnisteena.

## S3 — Autentikointi

Vakavuus: korkea.

Millään rahaa tai siemeniä käsittelevällä reitillä ei ole tunnistautumista, valtuutusta eikä verkkorajaa.

| Palvelu | Kuuntelu | Aukot |
| --- | --- | --- |
| Proxy | `0.0.0.0:3001` (`frontend/server.js:720-721`) | `cors()` ilman origin-rajausta (`frontend/server.js:61`). `POST /api/xrpl-proxy`, `POST /api/fund-account`, `GET /test` |
| Oracle | `:8081` kaikilla liitännöillä | `POST /mint`, `POST /hatch` |
| Matchmaker | `:8080` kaikilla liitännöillä | `POST /match` |

`submit`-haara ottaa transaktion ja salaisuuden suoraan JSON-rungosta ja allekirjoittaa (`frontend/server.js:593-627`). Proxy on etäallekirjoittaja. Selain lähettää oman siemenensä jokaiseen maksuun ja genesis-siemenen jokaiseen minttiin (`frontend/src/xrpl-direct.ts:564-585` ja `810-834`).

CORS ei ole pääsynvalvonta. Ei-selain asiakas ohittaa sen. Avoin CORS tarkoittaa, että mikä tahansa sivusto voi pyytää uhrin selainta kutsumaan paikallista proxyä, jos proxy on käynnissä.

`docker-compose.yml` julkaisee solmun portit 6006, 5005, 8080 ja 51235 isäntään. `xrpl-config/rippled.cfg` kuuntelee `0.0.0.0` (`rivit 9, 19, 25`) ja rajaa admin-komennot osoitteeseen `127.0.0.1` (`rivit 10 ja 21`). Dockerin osoitemuunnos voi näyttää yhteyden tulevan muualta kuin isännän loopbackista. Tätä ei kokeiltu.

`GET /` palauttaa prosessin muistin, käyttöajan ja solmun osoitteen (`frontend/server.js:365-391`).

Ehdotettu korjaus:

1. Sido proxy, oracle ja matchmaker oletuksena loopbackiin. Compose ei julkaise admin-porttia isäntään.
2. Älä vastaanota raakaa siementä selaimelta. Allekirjoitus tehdään selaimessa, ja palvelin näkee vain allekirjoitetun blobin, jos palvelinta tarvitaan lainkaan.
3. Jos palvelin yhä allekirjoittaa kehitystilassa, vaadi paikallinen jaettu salaisuus otsikossa ja hylkää kutsu ilman sitä. Salaisuus ei ole genesis-siemen eikä se päädy repoon.
4. Rajaa CORS yhteen dev-originiin. Reflektoimatonta `*` ei käytetä reiteillä, jotka siirtävät arvoa.
5. Poista `GET /test` julkisesta pinosta tai vaadi sama tunnistautuminen.

## S4 — Siemen selaimessa

Vakavuus: korkea. Koskee käyttäjän omaa lompakkoa. Genesis-osa on S1.

`createTestWallet` kirjoittaa osoitteen ja siemenen `localStorage`-avaimeen `xrpl_wallet` (`frontend/src/xrpl-direct.ts:214-233`). `EggShop` tulostaa siemenen sivulle (`frontend/src/components/EggShop.tsx:347-349`). `frontend/README.md:175-178` kuvaa allekirjoituksen tapahtuvan vain luotetussa proxyssä. Selain lähettää siemenen silti joka kutsulla. XSS, jaettu kone tai laajennus lukee arvon. Siemen lähtee myös proxylle `submit`-kutsun rungossa, joten proxy-prosessi ja sen lokit näkevät sen, jos lokitus myöhemmin sisältää rungon. Nykyinen pyyntöloki kirjoittaa vain metodin ja URLin (`frontend/server.js:63-67`).

Ehdotettu korjaus: älä renderöi siementä, älä kirjoita sitä `localStorageen`, älä lähetä sitä palvelimelle. Kehityslompakko voi elää muistissa istunnon ajan. Tuotantolompakko käyttää selainlompakkoa, joka ei luovuta siementä sivulle.

## S5 — Syötteiden validointi

Vakavuus: keskitaso. Yhdessä S1:n ja S3:n kanssa vaikutus on kriittinen, koska virheellinen syöte pääsee allekirjoitettavaksi.

Proxy:

- `fund-account` tarkistaa vain, että `address` on olemassa (`frontend/server.js:664-670`). Klassinen osoite tarkistetaan vain testnet-haarassa.
- Määrä muunnetaan `parseFloat`-kutsulla ilman ylärajaa, äärellisyystarkistusta tai positiivisuutta (`frontend/server.js:316`). Negatiivinen, valtava tai ei-numeerinen arvo rakennetaan `Amount`-kentäksi.
- `submit` ei rajaa `TransactionType`-arvoa. `NFTokenMint` on erikoistapaus vain esirahoitukselle (`frontend/server.js:607-624`). Muu tyyppi allekirjoitetaan ja lähetetään.
- Yleinen haara välittää `method`-merkkijonon solmulle (`frontend/server.js:641-644`). Sallittujen listaa ei ole.
- `account_info` ja `account_nfts` tarkistavat että tili-kenttä on olemassa, eivät että se on klassinen osoite.

Oracle ja matchmaker:

- Vain rikkinäinen JSON hylätään (`BindJSON`). Kenttien muotoa ei tarkisteta (`backend/cmd/oracle/main.go:12-20`, `backend/cmd/matchmaker/main.go:12-14`).
- Matchmakerin palkkio on vakio 10 riippumatta `pet_id`-arvosta (`backend/cmd/matchmaker/main.go:27-28`). `game.Battle` ei ole kytketty.

SDK:

- `buyEgg` ja `mintNFT` eivät tarkista osoitetta eivätkä URI-pituutta ennen allekirjoitusta (`sdk/index.ts:108-126` ja `155-179`). Niitä ei kutsuta frontendistä. Oletuskonstruktori voi silti avata verkon.

Ehdotettu korjaus:

1. Sallitut RPC-metodit: `server_info`, `account_info`, `account_nfts`. `submit`, `ledger_accept` ja `wallet_generate` eivät ole julkisessa proxyssä.
2. Klassinen osoite `ripple-address-codec`-tarkistuksella myös standalone-haarassa. Hylkää muu.
3. Määrä on positiivinen kokonaisluku droppeina, alle kehityskaton. `parseFloat` ei kelpaa.
4. Oracle vaatii epätyhjän osoitteen ja 64 heksimerkin tiivisteen jo ennen maksutarkistusta (S2).
5. Matchmaker hylkää tyhjän `address`- tai `pet_id`-kentän. Palkkio lasketaan `game.Battle`-funktiosta, ei vakiosta eikä selaimesta.

## S6 — Avoin RPC ja kovakoodattu etäsolmu

Vakavuus: keskitaso.

Oletuspolku ei ole paikallinen mocki. `xrplClient.baseUrl` osoittaa kovakoodattuun isäntään ja porttiin (`frontend/server.js:18-19` ja `81-82`). Yhteys on salaamaton HTTP. Kuka tahansa polulla näkee kutsut, ja kuka tahansa proxyä tavoittava voi käyttää solmua avoimena välittäjänä.

`ledger_accept` on admin-komento. Proxy kutsuu sitä onnistuneen transaktion jälkeen (`frontend/server.js:221-226`) ja tarjoaa sen julkisena metodina (`frontend/server.js:514-536`). Standalone-solmussa kutsu sulkee kirjan ulkopuolisen kellon mukaan. Julkisessa verkossa komento yleensä epäonnistuu, mutta proxy yrittää silti.

`docker-compose.yml:31` asettaa nimen `NODE_TLS_REJECT_UNAUTHORIZED` arvoon, joka kytkee varmenteen tarkistuksen pois frontend-kontissa. Mock-testit eivät tarvitse sitä.

Ehdotettu korjaus: solmun URL tulee ympäristöstä, oletus on localhost, ja tuotanto-osoite ei ole repossa. Sallittujen metodien lista on S5. Admin-komennot eivät lähde sovellusproxystä. TLS-varmenteen tarkistusta ei kytketä pois.

## S7 — Palkkio

Vakavuus: keskitaso. Maksun toteutus on S1:n allekirjoituspolku.

Kolme palkkiota ei kohtaa:

- Go-areena laskee palkkion kierroksista ja älykkyydestä (`backend/internal/game/arena.go:46-50`). Matchmaker ei kutsu sitä.
- Matchmaker palauttaa aina 10 (`backend/cmd/matchmaker/main.go:27-28`). Käyttöliittymä ei kutsu sitä.
- `Battle.tsx` arpoo voiton ja spark-määrän (`frontend/src/components/Battle.tsx:27-29`). `claimReward` lähettää sen verran XRP:tä genesis-tililtä käyttäjän osoitteeseen (`frontend/src/xrpl-direct.ts:927-934`).

SDK:n `claimReward` ei lähetä mitään (`sdk/index.ts:211-215`). Selainversio lähettää.

Ehdotettu korjaus: selain ei päätä maksettavaa määrää eikä lähetä genesis-maksua. Matchmaker ajaa `game.Battle` ja palauttaa tuloksen. Maksu, jos se myöhemmin tehdään, lähtee palvelimelta vasta sen tuloksen perusteella ja S2:n kaltaisella kertakäyttöisyydellä. Tätä ei muutettu, koska se on rahapolku.

## S8 — Matalat havainnot

- `frontend/dist` on commitoidussa puussa ja sisältää S1:n siemenen. Poista `dist` versiosta ja lisää se `.gitignoreen`. Nykyinen `.gitignore` ohittaa vain `node_modules`.
- Vanhat juuren muistiot opettavat liittämään siemenen admin-kutsuun. Korvaa ne viittauksella tähän katselmukseen tai poista siemenrivit.
- SDK:n verkkoluettelo sisältää mainnet-osoitteen (`sdk/index.ts:61-65`). Oletus on testnet (`sdk/index.ts:70` ja `237`). Frontend ei käytä SDK:ta. Poista mainnet luettelosta, kunnes erillinen käyttöönotto sitä pyytää. Testiapuri kieltää mainnetin jo (`frontend/tests/helpers/testnet.js:7-18`); SDK itse ei.
- Hatch-vastauksen `simulated_tx_hash` näyttää kirjanpidon tiivisteeltä. Nimeä kenttä niin, että kutsuj ei voi luulla sitä vahvistetuksi transaktioksi.
- Gin ja Express palauttavat parserin ja solmun virhetekstin kutsujalle (`backend/cmd/oracle/main.go:38`, `frontend/server.js:633-636`). Rajaa viestit kiinteisiin koodeihin.
- Ei nopeusrajaa `fund-account`- tai `submit`-reitillä.

## Ehdotus: wallet_generate ei keksi tiliä

Tämä haara muuttaa vain `wallet_generate`-haaran epäonnistumisen. Jos solmu ei palauta tiliä ja siementä, tai kutsu heittää, proxy vastaa HTTP 502 ja koodilla `wallet_generate_failed`. Se ei enää kokoa vastausta paikallisesta materiaalista.

Solmun täysi vastaus välitetään yhä sellaisenaan. Testnet-lippu generoi yhä uuden lompakon. `fundAccount`, `signTransaction` ja `submit` ovat samat kuin `main`issa.

## Mitä ei muutettu

Mint-käsittelijä, maksun tarkistus, `fundAccount`, `signTransaction`, `submit`-haara, selaimen `sendXRP`, `mintNFT` ja `claimReward` ovat samat kuin ennen tätä katselmusta. Ehdotukset yllä odottavat erillistä päätöstä, koska osa niistä muuttaa sen, millä avaimella ja millä ehdolla arvoa liikkuu.

## Avoimet kysymykset

1. Onko `frontend/server.js:18-19` solmu yhä käynnissä, ja onko standalone-genesis-tilillä siellä saldoa? Sitä ei kysytty verkon yli.
2. Onko portti 3001, 8080 tai 8081 koskaan julkaistu muulle kuin localhostille?
3. Seuraava korjauskierros: pelkkä siemenen poistaminen vastauksista ja dokumenteista (ei muuta maksua), vai myös allekirjoituksen lopettaminen tällä siemenellä (muuttaa rahoitusta)?
4. Onko `frontend/dist` tarkoituksella versiohallinnassa?
5. Mikä palkintopolku on se oikea: Go-areena, matchmakerin vakio 10, vai selaimen XRP-siirto?
