# Altyazı Stüdyosu

![Ekran görüntüsü](ekran-goruntusu.png)

Canlı: https://bahademir.github.io/altyazi-studyosu/

Tarayıcıda videoya altyazı yazıp SRT ya da VTT olarak indirmeye yarayan bir araç. İstenirse konuşmayı kendisi yazıya döker ve çevirir. Video bir sunucuya yüklenmez. Kurulacak bağımlılık ve derleme adımı yok.

## Özellikler

- Video açma (dosya seç ya da sürükle bırak) ve altyazıyı video üstünde canlı görme
- Başlangıç, bitiş ve metni listeden düzenleme; silineni geri alma
- Zaman çizelgesinde tıklayarak konuma gitme, blokları sürükleyerek zamanı kaydırma
- Uyarılar: hızlı okuma (saniyede 17 karakter üstü), uzun satır (42 karakter üstü), ikiden fazla satır, çakışma, hatalı bitiş zamanı
- SRT ve VTT içe aktarma, UTF-8 olarak indirme
- Otomatik altyazı: videodaki Türkçe ya da İngilizce konuşmayı yazıya döker
- Çeviri: Türkçe, İngilizce, Almanca, Fransızca, İspanyolca, Rusça, Arapça; özgün metin saklanır, iki görünüm arasında geçilir
- Altyazı taslağı tarayıcıda otomatik saklanır (video saklanmaz)
- Kısayollar: Boşluk, N, I, O, sol ve sağ ok

## Otomatik altyazı ve çeviri

Modeller [Transformers.js](https://github.com/huggingface/transformers.js) 4.3.2 ile tarayıcıda çalışır. Kütüphane ve modeller yalnız özellik ilk kullanıldığında, onay alındıktan sonra iner.

| İş | Model | İndirme | Lisans |
| --- | --- | --- | --- |
| Konuşma tanıma | `onnx-community/whisper-small_timestamped` | 413 MB (WebGPU) ya da 252 MB (WASM) | Apache-2.0 |
| Türkçeden İngilizceye | `Xenova/opus-mt-tr-en` | 110 MB | OPUS-MT, Helsinki-NLP: Apache-2.0 ve CC-BY-4.0 |
| İngilizceden de, fr, es, ru, ar | `Xenova/opus-mt-en-*` | her biri 110 MB | OPUS-MT, Helsinki-NLP: Apache-2.0 ve CC-BY-4.0 |
| İngilizceden Türkçeye | `Xenova/m2m100_418M` | 632 MB | MIT |

Sınırlar:

- Metinde ve zamanlamada hata olabilir; indirmeden önce okumak gerekir. Whisper, konuşma olmayan müzikli ya da gürültülü yerlerde olmayan sözler yazabilir.
- Çeviride deyimler ve öznesi söylenmeyen cümleler yanlış çıkabilir.
- Konuşma dili yalnız Türkçe ya da İngilizce. Türkçeden diğer dillere çeviri İngilizce üzerinden iki adımda yapılır, hata payı artar.
- 1 GB'tan büyük dosyalar kabul edilmez. Sesi tarayıcının çözemediği videolar yazıya dökülemez.
- WebGPU (shader-f16) yoksa WASM kullanılır ve belirgin biçimde yavaştır.
- İlk kullanım internet ister; modeller tarayıcı önbelleğinde durur, önbellek silinirse yeniden iner.

## Nasıl çalıştırılır

ES modülleri `file://` ile açılmaz, küçük bir yerel sunucu gerekir:

```
npx serve .
```

Komutun yazdığı adresi tarayıcıda aç ve "Örnekle dene" düğmesine bas. Otomatik altyazı için konuşma olan kendi videonu aç; örnek videoda konuşma yok.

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
- `src/speech.js`: sesi sessiz yerlerden bölme, kelimeleri altyazıya toplama (saf fonksiyonlar)
- `src/translate.js`: çeviri modeli seçimi, cümle gruplama, çeviriyi dağıtma (saf fonksiyonlar)
- `src/ai-worker.js`: modelleri arka planda (Web Worker) çalıştırma
- `src/ai-panel.js`: otomatik altyazı ve çeviri arayüzü
- `tests/`: `node:test` ile birim testleri

Baha Demir tarafından, Claude Code desteğiyle geliştirildi.
