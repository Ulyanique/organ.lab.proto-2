---
"organum-infinitum": minor
---

Pluggable harmony models: the Harmony node now offers a `Модель` choice —
Марковская цепь (default), Функциональная (тоника/субдоминанта/доминанта с
каденциями) и Дрон (долгий тонический или доминантовый педаль). The engine loop
stays in `HarmonyUnit`; the next chord is chosen by a `HarmonyModel` strategy,
so new models can be added without touching the generator. Every model is
deterministic for a fixed seed.
