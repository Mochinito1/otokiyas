// Cloudflare Pages Function: temiz karşılaştırma URL'leri (/renault-clio-2025.3.0-vs-opel-combo-2024.3.5)
// için SPA fallback + WhatsApp / X (Open Graph) dinamik başlık ve açıklama üretir.
const KISALT = new Set(["bmw", "byd", "mg", "ds", "vw", "gmc", "kia", "suv", "gt", "rs", "amg", "t10x", "t10f", "crv", "hrv", "rav4", "c3", "c4", "c5", "q2", "q3", "q5", "q7", "q8", "x1", "x3", "x5", "a1", "a3", "a4", "a5", "a6", "s60", "xc40", "xc60", "xc90", "i10", "i20", "i30"]);
function baslikla(slug) {
  return slug.split("-").filter(Boolean).map(w => {
    if (KISALT.has(w) || /\d/.test(w)) return w.toUpperCase();
    return w[0].toUpperCase() + w.slice(1);
  }).join(" ");
}
function aracAdiCoz(parca) {
  const m = parca.match(/^(.+?)(?:-(\d{4})(?:\.\d+(?:\.\d+)?)?)?$/);
  if (!m) return null;
  const ad = baslikla(m[1]);
  return m[2] ? `${ad} (${m[2]})` : ad;
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const yol = url.pathname.replace(/^\/+|\/+$/g, "");

  // Ana sayfa veya dosya uzantılı statik istekler doğrudan ASSETS'ten döner (uzantı harfle başlar: .js, .css, .png vb.)
  if (!yol || /\.[a-z][a-z0-9]{0,7}$/i.test(yol) || yol.includes("/")) {
    return env.ASSETS.fetch(request);
  }

  const parcalar = yol.split("-vs-").map(aracAdiCoz).filter(Boolean).slice(0, 3);
  // "/index.html" istenirse Pages 308 ile "/"e yönlendirir ve bu yanıt tarayıcıya gider (adres kaybolur) → doğrudan "/" iste
  const res = await env.ASSETS.fetch(new Request(new URL("/", url.origin), request));
  if (!parcalar.length) return res;

  const baslik = `${parcalar.join(" vs ")} — AraçKıyas`;
  const aciklama = `${parcalar.join(" ve ")} teknik veriler, TSB kasko değeri, yıllık maliyet, TÜV ve kronik sorun karşılaştırması.`;

  return new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(baslik); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute("content", baslik); } })
    .on('meta[property="og:description"]', { element(el) { el.setAttribute("content", aciklama); } })
    .on('meta[property="og:url"]', { element(el) { el.setAttribute("content", url.href); } })
    .on('meta[name="twitter:title"]', { element(el) { el.setAttribute("content", baslik); } })
    .on('meta[name="twitter:description"]', { element(el) { el.setAttribute("content", aciklama); } })
    .transform(res);
}
