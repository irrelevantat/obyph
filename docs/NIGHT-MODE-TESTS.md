# Night mode tests

A protocol for comparing the night lab modes on real devices. The goal is to decide which of them
become part of the product. The torch is never used.

## Modes

| Mode | What it does                                                  | Where it runs      |
| ---- | ------------------------------------------------------------- | ------------------ |
| N1   | Camera exposure controls, as far as the camera offers them    | Baby device camera |
| N2   | Lower frame rate, which may allow longer exposure             | Baby device camera |
| N3   | Gain, gamma, contrast, grayscale, frame averaging, split view | Parent device GPU  |
| N4   | The same filter before encoding                               | Baby device GPU    |
| N5   | Dim red screen as a night light                               | Baby device screen |

N1, N2, N4 and the fine-tuning of N3 are under "Technik". The strength of N3 ("Bild aufhellen") and N5
("Rotes Nachtlicht") are under "Dunkles Zimmer".

## Procedure

1. Put the baby device on a charger, 1–2 m from a doll or a similar object. Fix its position.
2. Write down the light: a lux meter app, or a description ("door ajar, hall light on").
3. Set the quality to "Mittel" and turn all modes off. Wait 30 s and record the baseline.
4. Turn on **one** mode, wait 30 s for the exposure to settle, and record a row. Copy the parameters
   from the line that starts with "Empfangen" under "Technik".
5. Test the promising modes in combination, for example N2 + N3, N2 + N4, and N5 + N3.
6. For battery and heat, run each candidate for at least 1 hour, unplugged and starting at 100 %.

Image quality: 1 = black, 2 = shapes, 3 = position recognizable, 4 = face recognizable, 5 = clear.

## Questions to answer

- N1: which controls does the iPhone report at all?
- N2: is the picture at 5 fps brighter than at 30 fps in the same light? (hypothesis)
- N4: does the app say "Worker" on iOS 18.4+, and does the frame rate keep up?
- N4 against N3: does filtering before encoding keep visibly more detail?
- Averaging: how much motion blur is acceptable to still see breathing or turning?
- N5: at which intensity does it help the camera without disturbing sleep?

## Results

| Date | Light | Baby device, iOS | Modes           | Parameters | Quality 1–5 | fps, resolution | Battery %/h | Temperature | Notes |
| ---- | ----- | ---------------- | --------------- | ---------- | ----------- | --------------- | ----------- | ----------- | ----- |
|      |       |                  | none (baseline) |            |             |                 |             |             |       |
