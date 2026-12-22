// Haftalık akaryakıt fiyatı güncelleyici (GitHub Actions her Salı çalıştırır; elle de çalıştırılabilir):
//   node yakit-guncelle.mjs <yakit.json yolu>
// Kaynak: Opet'in herkese açık fiyat servisi, İstanbul Avrupa Yakası ilçelerinin ortancası.
// Ürünler: Kurşunsuz 95 = A100. Motorin: önce A128 (EcoForce); Opet 22.12.2026'da listeden kaldırınca
// tek motorin A121 (UltraForce) kaldı, bu yüzden A128 yoksa A121 alınır. Kod değişirse hata mesajı gelen kodları yazar.
// LPG ve elektrik için otomatik kaynak yok: dosyadaki mevcut değerler ve "elle" tarihleri korunur.
// Güvenlik: veri alınamazsa ya da fiyat önceki değerden %35'ten fazla saparsa dosya DEĞİŞTİRİLMEZ (çıkış kodu 1).
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const URL_ = "https://api.opet.com.tr/api/fuelprices/prices?ProvinceCode=934&IncludeAllProducts=true";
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

async function calistir() {
  const yol = process.argv[2] || "yakit.json";
  const onceki = JSON.parse(fs.readFileSync(yol, "utf8"));
  let veri;
  try {
    const r = await fetch(URL_, { headers: { "user-agent": "Mozilla/5.0 (arackiyas yakit guncelleyici)" }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    veri = await r.json();
  } catch (e) { console.error("Fiyat servisi alınamadı:", e.message); process.exit(1); }

  let sec;
  try { sec = fiyatlariSec(veri); } catch (e) { console.error(e.message); process.exit(1); }
  const { benzin, dizel, dizelKod } = sec;
  for (const [ad, yeni] of [["benzin", benzin], ["dizel", dizel]]) {
    const eski = onceki.fiyat[ad];
    if (eski && Math.abs(yeni / eski - 1) > 0.35) { console.error(`${ad} fiyatı beklenmedik değişti (${eski} → ${yeni}); dosya değiştirilmedi`); process.exit(1); }
  }
  const bugun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }); // YYYY-MM-DD
  const yeni = { ...onceki, tarih: bugun, yer: "İstanbul Avrupa Yakası", kaynak: "Opet", fiyat: { ...onceki.fiyat, benzin, dizel } };
  if (JSON.stringify(yeni.fiyat) === JSON.stringify(onceki.fiyat) && onceki.tarih === bugun) { console.log("Değişiklik yok"); process.exit(0); }
  fs.writeFileSync(yol, JSON.stringify(yeni, null, 2) + "\n");
  console.log(`Güncellendi (${bugun}): benzin ${benzin}, motorin ${dizel} (${dizelKod})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await calistir();
