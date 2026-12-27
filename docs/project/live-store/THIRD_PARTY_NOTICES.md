# Сторонние материалы сцены магазина

## Microsoft Rocketbox: персонажи и движения
MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Источник: https://github.com/microsoft/Microsoft-Rocketbox, коммит 0943055db6ec570bcef9f2c8b41c9e5467c808f9. Изменения: сетка упрощена, текстуры уменьшены, верх сотрудников перекрашен в оранжевый и чёрный, воротник поло дорисован на двух тканях модели без воротника, «DNS» и бейджи нанесены кодом. Из тех же моделей сделан персонаж видеообращения (`proba/a/v/boss.mp4`) и его изображение в обучающих роликах: одежда перекрашена, голова взята из другой модели.

## three.js 0.169.0: MIT, https://github.com/mrdoob/three.js

```text
The MIT License

Copyright © 2010-2024 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Lucide: значки (lucide-react 0.453.0): ISC, https://github.com/lucide-icons/lucide

```text
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

Часть значков взята из Feather, на неё действует MIT:

```text
The MIT License (MIT)

Copyright (c) 2013-2022 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```


## Poly Haven: CC0, https://polyhaven.com/license. Текстуры, растения, камера, снимки для экранов
## ambientCG: CC0, https://ambientcg.com. Картон

## Голоса
- Вводная: Piper, голос ru_RU-denis-medium, набор данных CC0 (OHF-Voice/voice-datasets), высота изменена.
- Гул зала (`proba/a/snd/hall.mp3`): синтезирован из речи Piper ru_RU-denis-medium (CC0) скриптом `src/audio/hall.py`.
- Реплики `proba/a/snd/v-call.mp3`, `v-artem.mp3`, `v-artem2.mp3`, `v-nastya.mp3`: синтезированы Qwen3-TTS 1.7B (Qwen, Apache-2.0, https://github.com/QwenLM/Qwen3-TTS). Голос взят по записям владельца проекта. Скрипты: `src/audio/lines.py`, `go.py`.
- `proba/a/snd/v-peak.mp3`: запись владельца проекта, не синтез.
- Голос директора в `proba/a/v/boss.mp4`: из прежнего ролика владельца проекта, не синтез.
- Недовольный покупатель: Chatterbox Multilingual (Resemble AI), MIT. Образец тембра синтезирован голосом ru_RU-dmitri-medium (CC0). Голос живого человека не копировался, встроенный водяной знак генератора не отключался.

## Материалы из этого же репозитория

Новых прав на эти файлы здесь не даётся, указан только источник. **Права на бренд-материалы ДНС (шрифты, логотипы, персонажи, изображения) этим файлом не передаются.** Пути ниже: слева в `proba/a/`, справа от корня репозитория.

| Файл | Источник | Что сделано |
|---|---|---|
| `r4.ttf`, `r7.ttf`, `r9.ttf` | `client/public/fonts/DNS RotondaC.ttf`, `DNS RotondaC-Bold.ttf`, `DNS RotondaC-Black.ttf` | байт в байт |
| `email.jpg`, `messenger.jpg`, `store_floor.jpg`, `warehouse.jpg` | `attached_assets/optimized/signal_*.jpg` с тем же именем после `signal_` | байт в байт |
| `boss.jpg`, `dir.jpg` | `attached_assets/signal_boss.png` | кадры; пиджак и рубашка перекрашены в чёрное поло |
| `artem.jpg` | `attached_assets/signal_warehouse.png` | кадр |
| `client.jpg` | `attached_assets/signal_client_complaint.png` | кадр |
| `alien-*.png` | `client/src/assets/brand/heroes/dnstech_alien_*.png` | обрезаны поля, уменьшены |
| `logo-dark.png`, `logo-light.png` | `client/src/assets/brand/logos/logo_dns_simcenter_dark.png`, `..._light.png` | обрезаны поля, уменьшены |

## Сигналы: происхождение не установлено

`proba/a/snd/ring.mp3`, `vcall.mp3`, `note.mp3`, `chat.mp3`. В материалах, переданных вместе с пробой, источник и лицензия этих четырёх звуков не указаны, скрипта их сборки в `src/` нет. До встраивания в продукт это нужно выяснить или заменить звуки.

## Созданы для пробы

- Рендеры Blender: `hall*.jpg`, `desk-*.jpg`, `m/bg/`.
- Снимки экрана: `old.jpg`, `new.jpg`.
- Ролики: `intro/`.

Если в этих файлах виден бренд ДНС, права на него тоже не передаются.
