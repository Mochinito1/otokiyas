// Haftalık akaryakıt fiyatı güncelleyici (GitHub Actions her Salı çalıştırır; elle de çalıştırılabilir):
//   node yakit-guncelle.mjs <yakit.json yolu>
// Kaynak: Opet'in herkese açık fiyat servisi, İstanbul Avrupa Yakası ilçelerinin ortancası (Kurşunsuz 95, Motorin EcoForce).
// LPG ve elektrik için otomatik kaynak yok: dosyadaki mevcut değerler ve "elle" tarihleri korunur.
// Güvenlik: veri alınamazsa ya da fiyat önceki değerden %35'ten fazla saparsa dosya DEĞİŞTİRİLMEZ (çıkış kodu 1).
import fs from "node:fs";
const yol = process.argv[2] || "yakit.json";
const URL_ = "https://api.opet.com.tr/api/fuelprices/prices?ProvinceCode=934&IncludeAllProducts=true";
const ortanca = l => { const s = [...l].sort((a, b) => a - b); return s[s.length >> 1]; };

const onceki = JSON.parse(fs.readFileSync(yol, "utf8"));
let veri;
try {
  const r = await fetch(URL_, { headers: { "user-agent": "Mozilla/5.0 (arackiyas yakit guncelleyici)" }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  veri = await r.json();
} catch (e) { console.error("Fiyat servisi alınamadı:", e.message); process.exit(1); }

const al = kod => ortanca(veri.flatMap(i => i.prices.filter(p => p.productCode === kod).map(p => p.amount)).filter(x => x > 0));
const benzin = al("A100"), dizel = al("A128");
if (!(benzin > 0) || !(dizel > 0)) { console.error("Benzin/motorin fiyatı okunamadı"); process.exit(1); }
for (const [ad, yeni] of [["benzin", benzin], ["dizel", dizel]]) {
  const eski = onceki.fiyat[ad];
  if (eski && Math.abs(yeni / eski - 1) > 0.35) { console.error(`${ad} fiyatı beklenmedik değişti (${eski} → ${yeni}); dosya değiştirilmedi`); process.exit(1); }
}
const bugun = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }); // YYYY-MM-DD
const yeni = { ...onceki, tarih: bugun, yer: "İstanbul Avrupa Yakası", kaynak: "Opet", fiyat: { ...onceki.fiyat, benzin, dizel } };
if (JSON.stringify(yeni.fiyat) === JSON.stringify(onceki.fiyat) && onceki.tarih === bugun) { console.log("Değişiklik yok"); process.exit(0); }
fs.writeFileSync(yol, JSON.stringify(yeni, null, 2) + "\n");
console.log(`Güncellendi (${bugun}): benzin ${benzin}, motorin ${dizel}`);
