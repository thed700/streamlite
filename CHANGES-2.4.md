# StreamLite 2.4 — nima o'zgardi

## Android (video ochilmasligi tuzatildi)
- Piece hisobi xato edi (fayl piece chegarasidan boshlanmasa, hali yuklanmagan ma'lumot o'qilardi) — to'g'rilandi.
- libtorrent handle asinxron paydo bo'ladi, oldin kutilmasdi — endi kutiladi.
- Boshlash/to'xtatish poygasi (stop yangi streamni o'chirib yuborardi) — qulf bilan tuzatildi.
- To'g'ri MIME (mkv/webm/avi), `bytes=-N` range, piece chegarasidan oshmaydigan o'qish.
- Keyingi piece'larga oldindan deadline (silliq oqim, tez seek), boshi+oxiri tezroq.
- ExoPlayer: tez start (kichik buffer), decoder fallback, IO xatolarida avto-qayta urinish, formatni ijro etib bo'lmasa VLC/MX taklifi.
- Qidiruv parallel (7 s chegara), gzip, qisqa timeoutlar. Sessiya ilova ochilganda oldindan isitiladi (DHT tayyor).
- Pleer paneli yangi dizayn; CI endi enhance.js va polish.css ni ham ko'chiradi.

## Windows / Linux
- Oyna darrov ochiladi, torrent engine fonda ishga tushadi.
- Qidiruv: eng sekin manbani kutmaydi (birinchi natijadan keyin 1.2 s), YTS mirrorlari parallel, 5 daqiqalik kesh.
- Magnetlarga qo'shimcha tez trackerlar.

## UI (ikkala platforma)
- `src/renderer/polish.css`: shisha effektli panel, gradient tugmalar, poster hover/shimmer, yangi hero, plavayuvchi pastki navigatsiya (telefonda), safe-area, katta tugmalar.
