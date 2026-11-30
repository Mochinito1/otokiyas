// KıyasOto service worker (deneme sürümü)
// - Sayfa ve katalog: önce ağ, ağ yoksa son kaydedilen kopya (veri güncel kalsın, çevrimdışı da açılsın)
// - Fotoğraflar, ikonlar ve yazı tipleri: önce önbellek (bir kez görülen fotoğraf çevrimdışı da görünür)
// - Ön yüz dosyaları (assets/: React + antd derlemesi, adları içerik özetli): önce önbellek; kurulumda sayfanın kullandıkları önceden alınır
// Yollar service worker'ın bulunduğu klasöre göredir: kökte (localhost) de GitHub Pages alt klasöründe de çalışır.
// SURUM değişince eski önbellekler silinir.
const SURUM = "kiyasoto-v9";
// katalog sürümden bağımsız önbellekte: sayfa (Uygulama.jsx katalogGetir) indirdiği kopyayı buraya kendisi yazar
const KATALOG = "kiyasoto-katalog";
const KABUK = SURUM + "-kabuk", FOTO = SURUM + "-foto", FONT = SURUM + "-font", ONYUZ = SURUM + "-onyuz";
const KOK = new URL("./", self.location).pathname; // ör. "/" ya da "/kiyasoto/"
const yol = p => KOK + p;
const KABUK_DOSYA = ["", "pwa/manifest.webmanifest", "pwa/ikon-192.png", "pwa/ikon-512.png", "pwa/ikon.svg"].map(yol);
const FOTO_SINIR = 400; // telefonda yer kaplamasın: en eski fotoğraflar silinir

self.addEventListener("install", e => {
  // S11: katalog kurulumda çekilmez (eskiden c.add() ilk ziyarette 12 MB'ı ağdan ikinci kez indiriyordu);
  // ilk ziyaretteki kopyayı sayfa KATALOG önbelleğine kendisi yazar, sonraki istekler aşağıdaki "önce ağ" ile güncellenir
  e.waitUntil(caches.open(KABUK).then(c => c.addAll(KABUK_DOSYA)
    .then(() => onyuzOnbellek(c))).then(() => self.skipWaiting()));
});

// sayfanın bağladığı derlenmiş dosyalar (assets/…js, …css) kurulumda önbelleğe alınır: ilk ziyaretten sonra çevrimdışı da açılsın
async function onyuzOnbellek(c) {
  try {
    const r = await c.match(yol(""));
    const html = r ? await r.text() : "";
    const l = [...new Set([...html.matchAll(/(?:src|href)="(?:\.\/)?(assets\/[^"]+)"/g)].map(m => yol(m[1])))];
    if (l.length) await caches.open(ONYUZ).then(o => o.addAll(l));
  } catch {}
}

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(l => Promise.all(l.filter(k => k.startsWith("kiyasoto-") && !k.startsWith(SURUM) && k !== KATALOG).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// önce ağ (zaman aşımıyla), olmazsa önbellek
async function onceAg(req, anahtar, sure = 6000, ad = KABUK) {
  const c = await caches.open(ad);
  try {
    const r = await Promise.race([fetch(req), new Promise((_, red) => setTimeout(() => red(new Error("zaman aşımı")), sure))]);
    if (r.ok) c.put(anahtar, r.clone());
    return r;
  } catch (hata) {
    const k = await c.match(anahtar);
    if (k) return k;
    throw hata;
  }
}

// önce önbellek; yoksa ağdan alıp kaydet
async function onceOnbellek(req, ad, sinir) {
  const c = await caches.open(ad);
  const k = await c.match(req);
  if (k) return k;
  const r = await fetch(req);
  if (r.ok || r.type === "opaque") {
    await c.put(req, r.clone());
    if (sinir) c.keys().then(l => { if (l.length > sinir) l.slice(0, l.length - sinir).forEach(x => c.delete(x)); });
  }
  return r;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === location.origin && url.pathname.startsWith(KOK)) {
    const p = url.pathname.slice(KOK.length); // köke göre yol
    // sayfa: adres çubuğundaki #karşılaştırma korunur, sorgu (?kaynak=pwa) önbellekte tek kopya
    if (req.mode === "navigate") return e.respondWith(onceAg(req, yol("")));
    if (p === "katalog.json") return e.respondWith(onceAg(req, yol("katalog.json"), 15000, KATALOG));
    if (p.startsWith("foto/")) return e.respondWith(onceOnbellek(req, FOTO, FOTO_SINIR));
    if (p.startsWith("pwa/")) return e.respondWith(onceOnbellek(req, KABUK));
    if (p.startsWith("assets/")) return e.respondWith(onceOnbellek(req, ONYUZ, 40));
    return;
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(onceOnbellek(req, FONT));
  }
});
