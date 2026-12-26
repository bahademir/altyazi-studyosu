# Altyazı Stüdyosu

![Ekran görüntüsü](ekran-goruntusu.png)

Canlı: https://bahademir.github.io/altyazi-studyosu/

Tarayıcıda videoya altyazı yazıp SRT ya da VTT olarak indirmeye yarayan bir araç. Video bir sunucuya yüklenmez. Bağımlılık ve derleme adımı yok.

## Özellikler

- Video açma (dosya seç ya da sürükle bırak) ve altyazıyı video üstünde canlı görme
- Başlangıç, bitiş ve metni listeden düzenleme; silineni geri alma
- Zaman çizelgesinde tıklayarak konuma gitme, blokları sürükleyerek zamanı kaydırma
- Uyarılar: hızlı okuma (saniyede 17 karakter üstü), uzun satır (42 karakter üstü), ikiden fazla satır, çakışma, hatalı bitiş zamanı
- SRT ve VTT içe aktarma, UTF-8 olarak indirme
- Altyazı taslağı tarayıcıda otomatik saklanır (video saklanmaz)
- Kısayollar: Boşluk, N, I, O, sol ve sağ ok

## Nasıl çalıştırılır

ES modülleri `file://` ile açılmaz, küçük bir yerel sunucu gerekir:

```
npx serve .
```

Komutun yazdığı adresi tarayıcıda aç ve "Örnekle dene" düğmesine bas.

## Testler

Node.js 20 ya da üstü yeterli:

```
npm test
```

## Kod nasıl düzenlendi

- `index.html`: sayfa yapısı ve liste satırının şablonu
- `style.css`: görünüm ve mobil yerleşim
- `src/srt.js`: SRT / VTT okuma, yazma ve zaman biçimi (saf fonksiyonlar)
- `src/checks.js`: altyazı denetimleri
- `src/cues.js`: sıralama, kaydırma, taslak doğrulama ve örnek veri
- `src/app.js`: arayüz ve olaylar
- `tests/`: `node:test` ile birim testleri

Baha Demir tarafından, Claude Code desteğiyle geliştirildi.
