// Cloudflare Pages Function: temiz karşılaştırma URL'leri (/renault-clio-2025.3.0-vs-opel-combo-2024.3.5)
// için SPA fallback + WhatsApp / X (Open Graph) dinamik başlık ve açıklama üretir.
// Tanınmayan yollar (katalogda olmayan seri) 404.html ile gerçek 404 döner (soft-404 olmasın).

// ön yüzdeki aileSlug (web/src/veri.js) ile aynı olmalı
const aileSlug = k => String(k || "").toLowerCase().replace(/\|/g, "-").replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");

let SERILER = null; // slug → "Marka Model" (isolate ömrü boyunca önbellek)
async function seriler(env, origin) {
  if (SERILER) return SERILER;
  const r = await env.ASSETS.fetch(new Request(new URL("/katalog-ozet.json", origin)));
  if (!r.ok) return null;
  const o = await r.json();
  SERILER = new Map((o.aileler || []).map(f => [aileSlug(f.key), `${f.marka} ${f.model}`]));
  return SERILER;
}

// model yılı makul aralıkta değilse (ör. 2099) başlıkta gösterilmez
const yilGecerli = y => y >= 1990 && y <= new Date().getFullYear() + 1;
function aracAdiCoz(parca, harita) {
  if (harita.has(parca)) return harita.get(parca); // "peugeot-3008": sayılı seri adı yıl sanılmasın
  // .motor.paket numaraları ve ad özetleri (_<motor>_<paket>, web/src/veri.js durumYolu) başlığa girmez
  const m = parca.match(/^(.+?)(?:-(\d{4})(?:\.\d+(?:\.\d+)?(?:_[0-9a-z]+){0,2})?)?$/);
  if (!m || !harita.has(m[1])) return null;
  const ad = harita.get(m[1]);
  return m[2] && yilGecerli(+m[2]) ? `${ad} (${m[2]})` : ad;
}

const bulunamadi = async (env, origin) => {
  const nf = await env.ASSETS.fetch(new Request(new URL("/404", origin)));
  return new Response(nf.ok ? nf.body : "Sayfa bulunamadı", { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
};

// Haberler (scripts/haberler.js): yalnız derlemede üretilmiş sayfalar sunulur. Üretilen adreslerin listesi /haberler/liste.json içindedir
// ({n, sayfalar}); yayında haber yoksa dosya da yoktur ve /haberler/ altı gerçek 404 döner (SPA yedeğine düşmez).
// Blog (scripts/blog.js) aynı kuralı kullanır: bolum "haberler" ya da "blog", liste /<bolum>/liste.json.
async function haberYolu(yol, url, env, request, bolum = "haberler") {
  let liste = null;
  try {
    const r = await env.ASSETS.fetch(new Request(new URL("/" + bolum + "/liste.json", url.origin)));
    if (r.ok && /json/.test(r.headers.get("content-type") || "")) liste = await r.json();
  } catch {}
  const sayfalar = liste && Array.isArray(liste.sayfalar) ? liste.sayfalar : [];
  let ad; try { ad = decodeURIComponent("/" + yol + "/").toLowerCase(); } catch { return bulunamadi(env, url.origin); }
  if (!sayfalar.includes(ad)) return bulunamadi(env, url.origin);
  if (url.pathname !== ad) return Response.redirect(url.origin + ad + url.search, 301);
  return env.ASSETS.fetch(request);
}

// Hazır karşılaştırma sayfaları (scripts/karsilastirma-sayfalar.js): yayındaki çiftlerin listesi /karsilastirma/liste.json içindedir
// ({n, cift:["a-vs-b"]}); yayında çift yoksa dosya da yoktur ve her şey eskisi gibi çalışır. Sayfanın kendisi /karsilastirma/<çift>/ altında
// durur ama adresi /<çift>'tir: o yola doğrudan gelen istek 301 ile /<çift>'e gider. Ters sıra (/b-vs-a) 301 ile tek adrese gider.
// Yıllı / paketli adresler (a-2025-vs-b-2025) ve listede olmayan çiftler bu kurala girmez: uygulama açılır (statik sayfaya geri dönmez).
let CIFTLER = { t: 0, s: new Set() };
async function ciftler(env, origin) {
  if (Date.now() - CIFTLER.t < 60000) return CIFTLER.s;
  let s = new Set();
  try {
    const r = await env.ASSETS.fetch(new Request(new URL("/karsilastirma/liste.json", origin)));
    if (r.ok && /json/.test(r.headers.get("content-type") || "")) { const j = await r.json(); if (j && Array.isArray(j.cift)) s = new Set(j.cift); }
  } catch {}
  CIFTLER = { t: Date.now(), s };
  return s;
}
// statik sayfa yanıtı: service worker bunu uygulama kabuğu olarak önbelleğe koymasın (pwa/sw.js, x-statik)
const statikYanit = r => { const h = new Headers(r.headers); h.set("X-Statik", "1"); return new Response(r.body, { status: r.status, headers: h }); };

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const yol = url.pathname.replace(/^\/+|\/+$/g, "");

  // /haberler ve /haberler/...: yalnız üretilmiş sayfalar (dosya uzantılı istekler — liste.json, görseller — aşağıdaki genel kurala kalır)
  if ((yol === "haberler" || yol.startsWith("haberler/")) && !/\.[a-z][a-z0-9]{0,7}$/i.test(yol)) return haberYolu(yol, url, env, request);
  // /blog ve /blog/...: aynı kural
  if ((yol === "blog" || yol.startsWith("blog/")) && !/\.[a-z][a-z0-9]{0,7}$/i.test(yol)) return haberYolu(yol, url, env, request, "blog");

  // /karsilastirma/<çift>/ iç adresi: adresi /<çift>'tir (yinelenen içerik olmasın)
  if (yol.startsWith("karsilastirma/") && !/\.[a-z][a-z0-9]{0,7}$/i.test(yol)) {
    const sl = yol.split("/")[1], l = await ciftler(env, url.origin);
    return l.has(sl) ? Response.redirect(url.origin + "/" + sl + url.search, 301) : bulunamadi(env, url.origin);
  }

  // Ana sayfa veya dosya uzantılı statik istekler doğrudan ASSETS'ten döner (uzantı harfle başlar: .js, .css, .png vb.)
  // statik alt sayfalar (gizlilik, sorunlar, motorlar /index.html; sorun/<kod>/ ve motor/<id>/ "/" içerdiği için zaten geçer) seri slug'ı sayılmaz
  if (!yol || /\.[a-z][a-z0-9]{0,7}$/i.test(yol) || yol.includes("/") || ["gizlilik", "sorunlar", "motorlar", "mtv-hesaplama", "hakkinda", "veri-kaynaklari", "iletisim"].includes(yol)) {
    return env.ASSETS.fetch(request);
  }

  // tek biçim: küçük harf, sonda "/" yok (yinelenen içerik olmasın) → 301
  let hedef = yol;
  try { hedef = encodeURI(decodeURIComponent(yol).toLowerCase()); } catch {}
  if (hedef !== yol || url.pathname !== "/" + yol) {
    return Response.redirect(`${url.origin}/${hedef}${url.search}`, 301);
  }

  // yayındaki çift: statik sayfa; ters sıra: 301 tek adrese
  const cl = await ciftler(env, url.origin);
  if (cl.size) {
    if (cl.has(yol)) { const r = await env.ASSETS.fetch(new Request(new URL("/karsilastirma/" + yol + "/", url.origin), request)); if (r.ok) return statikYanit(r); }
    const p = yol.split("-vs-");
    if (p.length === 2 && cl.has(p[1] + "-vs-" + p[0])) return Response.redirect(url.origin + "/" + p[1] + "-vs-" + p[0] + url.search, 301);
  }

  // "/index.html" istenirse Pages 308 ile "/"e yönlendirir ve bu yanıt tarayıcıya gider (adres kaybolur) → doğrudan "/" iste
  const res = await env.ASSETS.fetch(new Request(new URL("/", url.origin), request));
  const harita = await seriler(env, url.origin).catch(() => null);
  if (!harita) return res; // özet okunamazsa eski davranış: uygulamayı sun

  let parcalar = [];
  try { parcalar = decodeURIComponent(yol).toLowerCase().split("-vs-").map(p => aracAdiCoz(p, harita)).filter(Boolean).slice(0, 3); } catch {}
  if (!parcalar.length) {
    return bulunamadi(env, url.origin);
  }

  const baslik = `${parcalar.join(" vs ")} — AraçKıyas`;
  const aciklama = `${parcalar.join(" ve ")} teknik veriler, TSB kasko değeri, yıllık maliyet, TÜV ve kronik sorun karşılaştırması.`;
  const kanonik = `${url.origin}/${yol}`; // sorgu dizesi (utm vb.) kanonik adrese girmez

  return new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(baslik); } })
    .on('link[rel="canonical"]', { element(el) { el.setAttribute("href", kanonik); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute("content", aciklama); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute("content", baslik); } })
    .on('meta[property="og:description"]', { element(el) { el.setAttribute("content", aciklama); } })
    .on('meta[property="og:url"]', { element(el) { el.setAttribute("content", kanonik); } })
    .on('meta[name="twitter:title"]', { element(el) { el.setAttribute("content", baslik); } })
    .on('meta[name="twitter:description"]', { element(el) { el.setAttribute("content", aciklama); } })
    .transform(res);
}
