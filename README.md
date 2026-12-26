# Altyazı Stüdyosu

![Ekran görüntüsü](ekran-goruntusu.png)

Canlı: https://bahademir.github.io/altyazi-studyosu/

Tarayıcıda videoya altyazı yazıp SRT, VTT ya da After Effects betiği olarak indirmeye yarayan bir araç. İstenirse konuşmayı kendisi yazıya döker ve çevirir. Video bir sunucuya yüklenmez. Kurulacak bağımlılık ve derleme adımı yok.

## Özellikler

- Video açma (dosya seç ya da sürükle bırak) ve altyazıyı video üstünde canlı görme
- Başlangıç, bitiş ve metni listeden düzenleme; silmeyi ve biçime göre bölmeyi geri alma
- Zaman çizelgesinde tıklayarak konuma gitme, blokları sürükleyerek zamanı kaydırma
- Uyarılar: hızlı okuma (saniyede 17 karakter üstü), uzun satır (yatayda 42, dikeyde 24 karakter üstü), ikiden fazla satır, çakışma, hatalı bitiş zamanı
- SRT ve VTT içe aktarma, UTF-8 olarak indirme (boş altyazılar atlanır)
- Video biçimi: yatay 16:9 ya da dikey 9:16. Video açılınca kendiliğinden seçilir; önizleme, uyarılar, otomatik altyazı ve çeviri seçilen biçime uyar
- "Altyazıları biçime göre böl": uzun altyazıları kelime sınırından böler, aynı cümlenin parçalarını yer varsa birleştirir (`<i>` gibi etiketler yeniden bölünen altyazıda kaybolur)
- After Effects için `.jsx` betiği indirme
- Otomatik altyazı: videodaki Türkçe ya da İngilizce konuşmayı yazıya döker
- Çeviri: Türkçe, İngilizce, Almanca, Fransızca, İspanyolca, Rusça, Arapça; özgün metin saklanır, iki görünüm arasında geçilir
- Altyazı taslağı tarayıcıda otomatik saklanır (video saklanmaz)
- "Yeni video": videoyu, listeyi ve süren otomatik işi temizleyip başlangıç ekranına döner; son hali indirilmemiş altyazı varsa önce sorar
- Kısayollar: Boşluk, N, I, O, sol ve sağ ok

## Kurgu programına aktarma

| | Yatay 16:9 | Dikey 9:16 |
| --- | --- | --- |
| Satır | en çok 42 karakter, 2 satır | en çok 24 karakter, 2 satır |
| Süre | en çok 6 saniye | en çok 3 saniye |
| Yazı boyu | yüksekliğin %4,8'i | genişliğin %6,2'si |
| Alt boşluk | %8 | %25 |

- CapCut (masaüstü): Captions (Altyazılar) bölümünde "Add captions", "Import file" ile SRT dosyasını seç. Telefon uygulaması SRT almıyor.
- DaVinci Resolve: File, Import, Subtitle ile SRT dosyasını al, sonra zaman çizelgesine sürükle. Ücretsiz sürümde de çalışır.
- After Effects: SRT açmaz. "After Effects indir" ile `.jsx` dosyasını al, kompozisyonunu aç, File, Scripts, Run Script File ile çalıştır. Her altyazı ayrı bir metin katmanı olur.

SRT yazı tipi ve boyutu taşımaz; boyutu programda bir kez ayarla. After Effects betiği yalnız sahte nesnelerle test edildi, After Effects içinde denenmedi.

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
- `src/formats.js`: 16:9 ve 9:16 sınırları, biçime göre bölme, önizleme kutusu (saf fonksiyonlar)
- `src/after-effects.js`: After Effects betiği üretme (saf fonksiyon)
- `src/cues.js`: sıralama, kaydırma, taslak doğrulama ve örnek veri
- `src/app.js`: arayüz ve olaylar
- `src/speech.js`: sesi sessiz yerlerden bölme, kelimeleri altyazıya toplama (saf fonksiyonlar)
- `src/translate.js`: çeviri modeli seçimi, cümle gruplama, çeviriyi dağıtma (saf fonksiyonlar)
- `src/ai-worker.js`: modelleri arka planda (Web Worker) çalıştırma
- `src/ai-panel.js`: otomatik altyazı ve çeviri arayüzü
- `tests/`: `node:test` ile birim testleri

Baha Demir tarafından, Claude Code desteğiyle geliştirildi.
