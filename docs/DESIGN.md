# Design

The design system of the app, version 2.1. Tokens are in `src/styles/tokens.css`, components in
`src/styles/components.css`, `src/ui/components.ts`, `src/ui/watching.ts`, `src/ui/watch-screen.ts`,
`src/ui/limit-strip.ts` and `src/ui/connection-list.ts`, page layout in `src/styles/layout.css`.

A baby monitor is read by someone half asleep, across a dark room, in one second. obyph answers one question first, **is it still watching?**, and everything else waits behind it.

## Principles

1. **The picture never leaves the screen.** Not for an alarm, not for the settings. Things go around it, never over it.
2. **Everything but the picture alarms.** The rest of the screen flashes, so the alarm is loud and the baby stays in view and audible.
3. **One screen, one button.** While watching there are the picture, the live status, the last sound and the last movement. Everything that can be set is behind „Einstellungen“.
4. **State is a shape and a word.** Color alone is never enough: not in the red theme, not for color-blind eyes.
5. **Only a signal moves.** The disc in `LiveTag` beats when a heartbeat arrives. No heartbeat, no motion.
6. **Say what the app knows.** It knows signal, loudness and movement. It does not know whether the baby is well.
7. **Words, not icons.** Every action is written out.

## Live status

| Color  | Shape         | Tokens              | Word                           | When                               |
| ------ | ------------- | ------------------- | ------------------------------ | ---------------------------------- |
| Green  | Disc          | `live`, `on-live`   | Live                           | Picture and sound arrive now       |
| Orange | Dome          | `delay`, `on-delay` | Verzögert, Verbinde …, Nur Ton | Late, not yet there, or incomplete |
| Red    | Hollow square | `lost`, `on-lost`   | Kein Signal                    | Signal or microphone gone          |

`LiveTag` sits in the upper left corner of the picture in every view. The baby device and the notices show the same shapes on the calmer `watch` and `wait`.

## Alarms

| Alarm     | Shape          | Tokens                                | Word        |
| --------- | -------------- | ------------------------------------- | ----------- |
| Sound     | Triangle       | `loud`, `on-loud`, `loud-flash`       | Es ist laut |
| Movement  | Double chevron | `motion`, `on-motion`, `motion-flash` | Bewegung    |
| No signal | Hollow square  | `lost`, `on-lost`, `lost-flash`       | Kein Signal |

Never reuse these fills or shapes for anything else.

## Last sound and last movement

`LastSeen` stands in the lower left corner of the picture. The fresher a fact is, the bigger it is shown. Each line has an age of its own:

| Age      | When                 | Text                         | Look                                                 |
| -------- | -------------------- | ---------------------------- | ---------------------------------------------------- |
| `now`    | It is happening      | Bewegung **jetzt**           | Alarm color, shape 32px, time in `fresh`             |
| `fresh`  | Up to 2 minutes ago  | Bewegung **vor 10 Sekunden** | Time in `fresh` below the label, `on-stage`          |
| `recent` | Up to 30 minutes ago | Bewegung **vor 12 Minuten**  | One line, time in `label`, `on-stage`                |
| `recent` | Not measured         | Bewegung **nicht messbar**   | The same. Something is missing, so it must not fade. |
| `old`    | Longer ago           | Bewegung vor 1 Stunde        | One line in `note`, `on-stage-soft`                  |
| `none`   | Not since the start  | Kein Geräusch seit 14:29 Uhr | Like `old`                                           |

- Sound is always the upper line, so nobody has to search.
- Color and shape only for `now`. What is over must not look like an alarm.
- The size changes at once, without animation. The block grows upward from its corner.
- `fresh` falls to 22px in a picture up to 420px high or 340px wide, and while „Ganzes Bild“ is shown.
- Without a picture the reason stands above the facts, or beside them on a phone on its side.

## Color

- Color is a ground, never a text color. Text is `ink` or `ink-soft`; on a colored block it is that block's `on-…` token. On the stage quiet text is `on-stage-soft`, because `ink-soft` is dark in the day theme.
- `ground` shows only as the joint between blocks and behind titles. Everything else sits on `block`; controls sink into `block-sunk`.
- `go` marks the single step forward on a screen and controls that are switched on.
- `watch` barely glows at night on purpose. `live` is brighter, because it is small and has to read as green.
- The night theme is warm and has almost no blue. Use it by default on running screens.
- The day theme follows the device setting on the start and pairing screens.
- The red theme is a choice under „Anzeige“. It is almost pure red light, so eyes stay used to the dark, and it tints the camera picture as well. Only the QR code stays white. It has no color difference to rely on, which is why the shapes carry the meaning.
- `stage`, `code-paper` and `code-ink` never change with the theme.

## Type

- Gabarito (`font-display`) for `alarm`, `state`, `title`, `block-title` and `fresh`. It is round and heavy like the shapes.
- Atkinson Hyperlegible Next (`font-text`) for everything that is read. It was drawn for low vision, and tired eyes at 3 a.m. are close to that.
- `state` appears only on the baby device, `alarm` only during an alarm.
- `fresh` (28px) is only for the time in `LastSeen`.
- Nothing is smaller than `note` (16px). Instructions are `body` (18px).
- Numbers that change use tabular figures (`ob-num`).
- Both fonts are files under `src/fonts/` with an open license. Serve them from the app's own origin.

## Space and form

- A screen is a pile of blocks with `joint` (4px) between them. Blocks touch, they do not float: no shadows, no borders around blocks, no nested cards.
- The running parent screen is the exception: there the picture fills everything on black `stage`, and `WatchScreen` places the rest.
- During an alarm at least `alarm-frame` (16px) of flashing color surrounds the picture.
- On other phone screens the pile sits at the bottom edge.
- `radius-block` for blocks, `radius-control` for everything inside them.
- The go button is square at the back and round at the front. No other button has that form.
- Anything that can be tapped is at least `touch` (60px) high. The button that ends an alarm is 112px.
- The focus ring is 3px solid `focus`, 3px away from the control. On the stage it is `on-stage`, because the picture around it can have any color.

## Motion

- The beat takes half a second. Trigger it from real heartbeats, not from a timer.
- An enlarged picture follows the fingers, and rolls to a stop when it is thrown. After a key or a double tap it glides for a quarter of a second, so it stays clear which part is seen. With reduced motion it neither rolls nor glides.
- The alarm changes color once per second, never faster.
- With reduced motion there is no beat and the alarm color stands still, with a 10px frame around the picture. `LiveTag` still changes its color, shape and word.

## Words

The interface is German first and says „du“. Write short main clauses, with a verb and an object on every button.

| Write                  | Not                           |
| ---------------------- | ----------------------------- |
| Es ist laut            | Das Baby schreit              |
| Kein Signal            | Fehler: Verbindung verloren!  |
| Live, Verzögert 5 s    | Letztes Signal vor 5 Sekunden |
| Bewegung vor 3 Minuten | Baby schläft seit 3 Minuten   |
| Bildschirm abdunkeln   | Dimmen                        |
| Beim Baby / Bei dir    | Sender / Empfänger            |

- A problem names what is wrong and then what to do: „Kein Zugriff auf Kamera und Mikrofon. Erlaube beides im Browser und versuch es noch einmal.“
- No exclamation marks, not even in an alarm. No emoji.
- Technical values belong in a `note` next to the plain word: „Mittel“, then „15 Bilder/s“.
- In English: Live, Delayed, Connecting …, It is loud, Movement, No signal; With the baby, With you.

## Iconography

There is no icon set. The five shapes for status and alarms and the two door forms are the only pictograms, and each has one meaning. The mark is in `docs/logo/`.

## Screens and flow

Four moments, each with one job.

### 1. Choose the place

„Wo steht dieses Gerät?“ with two `RoleDoor`s, „Beim Baby“ and „Bei dir“. The device keeps its place, so after the first night the app opens straight into step 3.

„Kopplung löschen“ and the note that this is not a certified medical or safety device sit in a `Tray` below the doors.

### 2. Pair

The baby device shows `StateBlock` in `wait` and the `PairingCard`. When the parent device connects, the card disappears and the state changes to `watch`.

On the parent device, `Field` accepts a pasted link. An iPhone Home Screen app needs this. The connection enters the list of past connections as soon as it has worked once. Until then it waits on top of the list as „Neues Babygerät“, with the go button.

### 3. Get ready

**Parent device:** `ConnectionList`, latest first. One tap on „Verbinden“ is enough, without a QR code. „Neues Babygerät koppeln“ and „Alarm testen“ stand below.

**Baby device:** one go button, „Starten“.

Both show the notice to keep the screen on here, before it matters.

### 4. Watch

**Parent device:** `WatchScreen` with the picture, `LiveTag`, `LastSeen` and „Einstellungen“. Nothing else.

The settings open next to the picture, below it on phones:

| Tray              | Holds                                                          |
| ----------------- | -------------------------------------------------------------- |
| Geräuschalarm     | On or off, `LimitStrip`, how long it must be loud              |
| Bewegungsalarm    | On or off, `LimitStrip`, how long something must move          |
| Alarm ohne Signal | Seconds without a signal                                       |
| Bild              | Quality, small floating window                                 |
| Dunkles Zimmer    | Brighten the picture, red night light                          |
| Anzeige           | Night, day or red theme                                        |
| Technik           | Connection values, camera values, the experimental night modes |
| Always open       | „Alarm testen“, „Überwachung beenden“                          |

**Baby device:** `StateBlock`, its own preview, „Bildschirm abdunkeln“ as the go button, then switch camera and show the QR code. In the dark only `SleepScreen` is visible.

### Alarm

The picture stays, and everything around it flashes until someone turns the alarm off. After that comes the main screen, with a note such as „Alarm pausiert noch 40 Sekunden“.

Without a signal there is no live picture. The screen says since when, and the picture returns by itself.
