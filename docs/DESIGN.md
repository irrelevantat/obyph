# Design

The design system of the app. Tokens are in `src/styles/tokens.css`, components in
`src/styles/components.css`, `src/ui/components.ts` and `src/ui/watching.ts`, page layout in
`src/styles/layout.css`.

A baby monitor is read by someone half asleep, across a dark room, in one second. obyph answers one question first, **is it still watching?**, and everything else waits behind it.

## Principles

1. **State is a shape.** Disc, dome, triangle, hollow square. The shape alone must be enough: in the red theme, for color-blind eyes, from the other side of the bed.
2. **Quiet is dark, urgent is bright.** At night `watch` barely glows. `loud` and `lost` light up the room.
3. **Only a signal moves.** The disc in `StateBlock` beats when a heartbeat arrives. No heartbeat, no motion. Nothing else on a running screen moves by itself. The picture moves only when someone moves it.
4. **Say what the app knows.** It knows signal and loudness. It does not know whether the baby is well.
5. **Words, not icons.** Every action is written out.

## The four states

| State     | Shape         | Fill and ink        | Word        | When                                              |
| --------- | ------------- | ------------------- | ----------- | ------------------------------------------------- |
| Watching  | Disc          | `watch`, `on-watch` | Ruhig       | Signal with a working microphone, below the limit |
| Waiting   | Dome          | `wait`, `on-wait`   | Verbinde …  | Not monitoring yet                                |
| Loud      | Triangle      | `loud`, `on-loud`   | Laut        | Above the limit                                   |
| No signal | Hollow square | `lost`, `on-lost`   | Kein Signal | Signal or microphone gone                         |

Movement is an alarm, not a state: a double chevron on `motion` with `on-motion`, and the word „Bewegung“. It appears only in `Alarm`.

Always show shape, word and color together. Never reuse these fills or shapes for anything that is not a state.

## Color

- Color is a ground, never a text color. Text is `ink` or `ink-soft`; on a colored block it is that block's `on-…` token.
- `ground` shows only as the joint between blocks and behind titles. Everything else sits on `block`; controls sink into `block-sunk`.
- `go` marks the single step forward on a screen and controls that are switched on.
- The night theme is warm and has almost no blue. Use it by default on running screens.
- The day theme follows the device setting on the start and pairing screens.
- The red theme is a choice under „Anzeige“. It is almost pure red light, so eyes stay used to the dark, and it tints the camera picture as well. Only the QR code stays white. It has no color difference to rely on, which is why the shapes carry the meaning.
- `stage`, `code-paper` and `code-ink` never change with the theme.

## Type

- Gabarito (`font-display`) for `alarm`, `state`, `title` and `block-title`. It is round and heavy like the shapes.
- Atkinson Hyperlegible Next (`font-text`) for everything that is read. It was drawn for low vision, and tired eyes at 3 a.m. are close to that.
- One `state` or one `alarm` per screen, never both.
- Nothing is smaller than `note` (16px). Instructions are `body` (18px).
- Numbers that change use tabular figures (`ob-num`).
- Both fonts are files under `src/fonts/` with an open license. Serve them from the app's own origin.

## Space and form

- A screen is a pile of blocks with `joint` (4px) between them. Blocks touch, they do not float: no shadows, no borders around blocks, no nested cards.
- On phones the pile sits at the bottom edge with the state on top. On wide screens the picture is left, state and settings right.
- `radius-block` for blocks, `radius-control` for everything inside them.
- The go button is square at the back and round at the front. No other button has that form.
- Anything that can be tapped is at least `touch` (60px) high. The button that ends an alarm is 112px.
- The focus ring is 3px solid `focus`, 3px away from the control. On the stage it is `on-stage` and touches the label, because the picture around it can have any color.
- What lies on the picture covers as little of it as possible: a label is only as large as its words. A button there is still 60px high, but the rest of it is invisible.

## Motion

- The beat takes half a second. Trigger it from real heartbeats, not from a timer.
- The alarm changes color once per second, never faster.
- An enlarged picture follows the fingers, and rolls to a stop when it is thrown. After a button, a key or a double tap it glides for a quarter of a second, so it stays clear which part is seen. With reduced motion it neither rolls nor glides.
- With reduced motion there is no beat and the alarm stands still in a 20px frame. „Letztes Signal vor 1 Sekunde“ carries the same information.

## Words

The interface is German first and says „du“. Write short main clauses, with a verb and an object on every button. On the picture the verb is enough, because the button lies on its object: „Vergrößern“.

| Write                        | Not                          |
| ---------------------------- | ---------------------------- |
| Ruhig                        | Alles gut                    |
| Es ist laut                  | Das Baby schreit             |
| Kein Signal                  | Fehler: Verbindung verloren! |
| Letztes Signal vor 1 Sekunde | Live                         |
| Bildschirm abdunkeln         | Dimmen                       |
| Beim Baby / Bei dir          | Sender / Empfänger           |

- A problem names what is wrong and then what to do: „Kein Zugriff auf Kamera und Mikrofon. Erlaube beides im Browser und versuch es noch einmal.“
- No exclamation marks, not even in an alarm. No emoji.
- Technical values belong in a `note` next to the plain word: „Mittel“, then „15 Bilder/s“.
- In English: Quiet, Connecting …, Loud, No signal; With the baby, With you.

## Iconography

There is no icon set. The four state shapes, the double chevron of the motion alarm and the two door forms are the only pictograms, and each has one meaning. The mark is in `docs/logo/`.

## Screens and flow

Four moments, each with one job.

### 1. Choose the place

„Wo steht dieses Gerät?“ with two `RoleDoor`s, „Beim Baby“ and „Bei dir“. The device keeps its place, so after the first night the app opens straight into step 3.

„Kopplung löschen“ and the note that this is not a certified medical or safety device sit in a `Tray` below the doors.

### 2. Pair

The baby device shows `StateBlock` in `wait` and the `PairingCard`. When the parent device connects, the card disappears and the state changes to `watch`.

On the parent device, `Field` accepts a pasted link. An iPhone Home Screen app needs this.

### 3. Get ready

One go button, „Verbinden“ or „Starten“, at the bottom edge. „Alarm testen“ stands above it. The notice to keep the screen on is shown here, before it matters.

### 4. Watch

**Parent device**, from top to bottom: `StateBlock`, `Stage`, `SoundStrip`, then these trays:

| Tray           | Holds                                                                                   |
| -------------- | --------------------------------------------------------------------------------------- |
| Alarm          | Noise alarm, motion alarm with its live measurement, seconds without signal, test alarm |
| Bild           | Sound only, low, medium, high                                                           |
| Dunkles Zimmer | Brighten the picture, red night light                                                   |
| Anzeige        | Night, day or red theme                                                                 |
| Technik        | Connection values, camera values, the experimental night modes                          |

If something fails, `StateBlock` says so and offers the one action that helps. The picture disappears at once.

`Stage` says at the top what is seen: „Live“, and „Ausschnitt 2,5×“ as long as a part of the picture is out of sight. At the bottom are its buttons (`stageButton`). Neither changes its size with the picture, and both disappear with it.

„Kleines Fenster öffnen“ has its own row above the zoom buttons, so that no button moves when others appear. It shows the picture in a floating window. Without a live picture that window is a card with shape and words on the fill of the state, because nothing else is near it to tell the state.

**Baby device**: `StateBlock`, its own preview, „Bildschirm abdunkeln“ as the go button, then switch camera and show the QR code. In the dark only `SleepScreen` is visible.

### Alarm

`Alarm` covers either screen of the parent device until someone turns it off. It has three kinds:

| Alarm  | Shape          | Fill     | Word        | Sound                  |
| ------ | -------------- | -------- | ----------- | ---------------------- |
| Loss   | Hollow square  | `lost`   | Kein Signal | Harsh two-tone siren   |
| Noise  | Triangle       | `loud`   | Es ist laut | Fast rising chime      |
| Motion | Double chevron | `motion` | Bewegung    | Two long falling tones |

Loss replaces noise, and noise replaces motion. An alarm that cannot work says so: „Bewegungsalarm nicht aktiv“.

`MotionMeter` shows the movement of the last second against the limit. Above it, the bar takes the color of the loud columns in `SoundStrip`.

After a noise or motion alarm the next one waits a minute; the state block says so: „Geräuschalarm pausiert noch 40 Sekunden“.
