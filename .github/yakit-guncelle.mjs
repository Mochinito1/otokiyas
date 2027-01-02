// Haftalık akaryakıt fiyatı güncelleyici (GitHub Actions her Salı çalıştırır; elle de çalıştırılabilir):
//   node yakit-guncelle.mjs <yakit.json yolu>
// Kaynak: Opet'in herkese açık fiyat servisi, İstanbul Avrupa Yakası ilçelerinin ortancası.
// Ürünler: Kurşunsuz 95 = A100. Motorin: önce A128 (EcoForce); Opet 22.12.2026'da listeden kaldırınca
// tek motorin A121 (UltraForce) kaldı, bu yüzden A128 yoksa A121 alınır. Kod değişirse hata mesajı gelen kodları yazar.
// LPG: Petrol Ofisi fiyat sayfası, "ISTANBUL (AVRUPA)" satırı, "Otogaz" başlıklı sütun, KDV dahil (with-tax) değer.
//   Okunursa elle.lpg silinir, otomatik.lpg = bugün yazılır. Okunamaz ya da %35'ten fazla saparsa benzin/motorin yine güncellenir;
//   eski LPG değeri ve tarihi kalır, günlüğe uyarı (::warning::) yazılır.
// Elektrik için otomatik kaynak yok: dosyadaki değer ve "elle.elektrik" tarihi aynen korunur.
// Yeniden deneme: Opet ya da PO isteği/okuması başarısız olursa 150 sn arayla en çok 3 kez daha denenir
//   (bekleme YAKIT_BEKLEME_MS ile kısaltılabilir). %35 sapma yeniden denenmez.
// Güvenlik: benzin/motorin alınamazsa ya da önceki değerden %35'ten fazla saparsa dosya DEĞİŞTİRİLMEZ (çıkış kodu 1).
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const URL_ = "https://api.opet.com.tr/api/fuelprices/prices?ProvinceCode=934&IncludeAllProducts=true";
const PO_URL = "https://www.petrolofisi.com.tr/akaryakit-fiyatlari";
const UA = { "user-agent": "Mozilla/5.0 (arackiyas yakit guncelleyici)" };
const duz = h => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

// Petrol Ofisi sayfasından İstanbul (Avrupa) Otogaz KDV dahil TL/lt. Sütun sıra numarasıyla değil başlıkla eşleşir.
export function lpgOku(html) {
  const basliklar = [...String(html).matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map(m => duz(m[1]));
  const sutun = basliklar.findIndex(b => /otogaz/i.test(b));
  if (sutun < 0) throw new Error("PO tablosunda 'Otogaz' sütunu yok");
  const satirlar = [...String(html).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(t => t[1]));
  const satir = satirlar.find(h => h.length && /ISTANBUL\s*\(AVRUPA\)/i.test(duz(h[0])));
  if (!satir) throw new Error("PO tablosunda 'ISTANBUL (AVRUPA)' satırı yok");
  const hucre = satir[sutun];
  const m = hucre && hucre.match(/class="[^"]*with-tax[^"]*"[^>]*>\s*([\d.,]+)\s*</i);
  if (!m) throw new Error("Otogaz hücresinde KDV dahil fiyat yok");
  const v = parseFloat(m[1].includes(".") ? m[1].replace(/,/g, "") : m[1].replace(",", "."));
  if (!(v >= 5 && v <= 300)) throw new Error("Otogaz fiyatı makul aralıkta değil: " + m[1]);
  return v;
}
export const BENZIN_KODLARI = ["A100"];
export const MOTORIN_KODLARI = ["A128", "A121"]; // öncelik sırasıyla
const ortanca = l => { const s = [...l].sort((a, b) => a - b); return s[s.length >> 1]; };

// Opet yanıtından (il listesi → prices[]) ürün kodu öncelik sırasıyla ilk bulunanın ortanca fiyatını döndürür
function urunFiyati(veri, kodlar) {
  for (const kod of kodlar) {
    const liste = veri.flatMap(i => (i.prices || []).filter(p => p.productCode === kod).map(p => p.amount)).filter(x => x > 0);
    if (liste.length) return { kod, fiyat: ortanca(liste) };
  }
  return null;
}

export function fiyatlariSec(ham) {
  const veri = Array.isArray(ham) ? ham : [];
  const gelen = [...new Set(veri.flatMap(i => (i.prices || []).map(p => p.productCode)))].sort();
  const benzin = urunFiyati(veri, BENZIN_KODLARI), dizel = urunFiyati(veri, MOTORIN_KODLARI);
  const eksik = [!benzin && `benzin (${BENZIN_KODLARI.join("/")})`, !dizel && `motorin (${MOTORIN_KODLARI.join("/")})`].filter(Boolean);
  if (eksik.length) throw new Error(`Fiyat okunamadı, eksik ürün: ${eksik.join(", ")}. Servisten gelen ürün kodları: ${gelen.join(", ") || "yok"}`);
  return { benzin: benzin.fiyat, dizel: dizel.fiyat, dizelKod: dizel.kod };
}

const YENIDEN = 3;
const BEKLEME_MS = Number(process.env.YAKIT_BEKLEME_MS ?? 150000);

// İsteği yapıp yanıtı okur; bağlantı, HTTP ya da okuma hatasında bekleyip yeniden dener, sonuncu hatayı fırlatır
async function dene(ad, url, oku) {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await oku(r);
    } catch (e) {
      const neden = e.message + (e.cause?.code ? ` (${e.cause.code})` : "");
      console.warn(`${ad}: deneme ${n}/${YENIDEN + 1} başarısız: ${neden}`);
      if (n > YENIDEN) throw new Error(neden);
      await new Promise(tamam => setTimeout(tamam, BEKLEME_MS));
    }
  }
}

// GitHub Actions'ta nedeni çalışma özetinde gösterir
function hataylaCik(mesaj) { console.error("::error::" + mesaj); process.exit(1); }

async function calistir() {
  const yol = process.argv[2] || "yakit.json";
  const onceki = JSON.parse(fs.readFileSync(yol, "utf8"));
  let sec;
  try { sec = await dene("Opet", URL_, async r => fiyatlariSec(await r.json())); }
  catch (e) { hataylaCik("Benzin/motorin alınamadı, dosya değiştirilmedi: " + e.message); }
  const { benzin, dizel, dizelKod } = sec;
  for (const [ad, yeni] of [["benzin", benzin], ["dizel", dizel]]) {
    const eski = onceki.fiyat[ad];
    if (eski && Math.abs(yeni / eski - 1) > 0.35) hataylaCik(`${ad} fiyatı beklenmedik değişti (${eski} → ${yeni}); dosya değiştirilmedi`);
  }
  // LPG: hata benzin/motorin güncellemesini durdurmaz
  let lpg = null;
  try {
    lpg = await dene("LPG", PO_URL, async r => lpgOku(await r.text()));
    const eski = onceki.fiyat.lpg;
    if (eski && Math.abs(lpg / eski - 1) > 0.35) throw new Error(`LPG fiyatı beklenmedik değişti (${eski} → ${lpg})`);
  } catch (e) { lpg = null; console.warn(`::warning::LPG güncellenemedi, eski değer (${onceki.fiyat.lpg}) kaldı: ${e.message}`); }
  const bugun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }); // YYYY-MM-DD
  const yeni = { ...onceki, tarih: bugun, yer: "İstanbul Avrupa Yakası", kaynak: "Opet (benzin, motorin) · Petrol Ofisi (LPG)", fiyat: { ...onceki.fiyat, benzin, dizel } };
  yeni.aciklama = "benzin ve motorin Opet'ten, LPG Petrol Ofisi'nden (İstanbul Avrupa, KDV dahil) her Salı GitHub Actions ile (yayin/.github/workflows/yakit-guncelle.yml) güncellenir; elektrik (evde şarj: mesken üst kademe, 240 kWh/ay üzeri, vergiler dahil yaklaşık; EPDK 4 Nisan 2026 tarifesi) elle tutulur, 'elle' ve 'otomatik' tarihleri gösterilir.";
  if (lpg != null) {
    yeni.fiyat.lpg = lpg;
    const { lpg: _, ...elle } = onceki.elle || {}; yeni.elle = elle;
    yeni.otomatik = { ...(onceki.otomatik || {}), lpg: bugun };
  }
  if (JSON.stringify(yeni) === JSON.stringify(onceki)) { console.log("Değişiklik yok"); process.exit(0); }
  fs.writeFileSync(yol, JSON.stringify(yeni, null, 2) + "\n");
  console.log(`Güncellendi (${bugun}): benzin ${benzin}, motorin ${dizel} (${dizelKod}), LPG ${lpg ?? "değişmedi"}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await calistir();
