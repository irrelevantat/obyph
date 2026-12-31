import type { Filter } from './media/night/settings'
import type { LinkQuality } from './stats'
import type { Theme } from './theme'

/** Which of the two alarms are paused. */
export type Paused = 'noise' | 'motion' | 'both'

/** A share from 0 to 1 in percent, with one decimal at most. */
const percent = (share: number): string => number(Math.round(share * 1000) / 10)

type Unit = [one: string, many: string]
type Units = [second: Unit, minute: Unit, hour: Unit]

const DE_UNITS: Units = [
  ['Sekunden', 'Sekunden'],
  ['Minute', 'Minuten'],
  ['Stunde', 'Stunden'],
]
const EN_UNITS: Units = [
  ['seconds', 'seconds'],
  ['minute', 'minutes'],
  ['hour', 'hours'],
]

/** Below a minute in steps of ten seconds, so that the text does not change all the time. */
const timeSpan = (seconds: number, [second, minute, hour]: Units): string => {
  const [value, [one, many]] =
    seconds < 60
      ? [Math.max(1, Math.floor(seconds / 10)) * 10, second]
      : seconds < 3600
        ? [Math.floor(seconds / 60), minute]
        : [Math.floor(seconds / 3600), hour]
  return `${value} ${value === 1 ? one : many}`
}

const number = (value: number): string => value.toLocaleString(t.locale)

/** Every string the user can see. Add a language by adding an object of the same shape. */
const de = {
  /** For date and time formatting. */
  locale: 'de',
  appName: 'Babyphone',

  places: { baby: 'Beim Baby', parent: 'Bei dir' },

  home: {
    otherLanguage: 'English',
    title: 'Wo steht dieses Gerät?',
    intro: 'Bild und Ton gehen direkt von Gerät zu Gerät. Nichts wird gespeichert.',
    babyHint: 'Filmt und hört zu.',
    parentHint: 'Zeigt das Bild und schlägt Alarm.',
    paired: 'Gekoppelt',
    connections: (count: number) => (count === 1 ? '1 Verbindung' : `${count} Verbindungen`),
    manage: 'Kopplung und Hinweis',
    manageValue: (paired: boolean) =>
      `${paired ? 'Gekoppelt' : 'Nicht gekoppelt'}. Kein geprüftes Sicherheitsprodukt.`,
    resetHint:
      'Löscht die Kopplung und alle Verbindungen auf diesem Gerät. Ein alter Link gilt nicht mehr, sobald du auch das Gerät beim Baby zurücksetzt. Danach koppelst du die Geräte neu.',
    reset: 'Kopplung löschen',
    resetDone: (connections: number) =>
      `${
        connections === 0
          ? 'Kopplung gelöscht.'
          : connections === 1
            ? 'Kopplung und 1 Verbindung gelöscht.'
            : `Kopplung und alle ${connections} Verbindungen gelöscht.`
      } Koppel die Geräte jetzt neu.`,
    disclaimer: 'Experimentelles Projekt, kein geprüftes Medizin- oder Sicherheitsprodukt.',
  },

  tailscale: {
    title: 'Tailscale',
    value: (on: boolean): string => (on ? 'An' : 'Aus'),
    text: 'Nur nötig, wenn du die App Tailscale nutzt. Dann finden sich die Geräte auch ohne gemeinsames WLAN. Schalte es auf jedem iPhone, iPad und Mac mit Safari ein.',
    use: 'Über Tailscale verbinden',
    hint: 'Safari gibt die Adresse nur frei, wenn du die Kamera erlaubst, auch auf dem Gerät bei dir. Aufgenommen wird dabei nichts.',
    searching: 'Suche Tailscale …',
    found: (address: string) => `Gefunden. Dieses Gerät hat die Adresse ${address}.`,
    missing:
      'Tailscale ist auf diesem Gerät nicht erreichbar. Schalte es in der App Tailscale ein und erlaube hier die Kamera.',
  },

  common: {
    back: 'Zurück',
    stop: 'Beenden',
    change: 'Ändern',
    done: 'Fertig',
    show: 'Ansehen',
    hide: 'Schließen',
    foreground:
      'Bildschirm anlassen und diese Seite geöffnet lassen. Sonst stoppt die Überwachung.',
    noWakeLock:
      'Der Bildschirm bleibt hier nicht von selbst an. Schalte die automatische Sperre aus.',
    noIdentity:
      'Dieser Browser merkt sich die Kopplung nicht. Öffne die Seite in einem normalen Fenster, sonst musst du nach dem Neuladen neu koppeln.',
    slow: 'Das dauert länger als üblich. Prüfe, ob das andere Gerät läuft und dort nur ein Tab geöffnet ist. Am besten sind beide Geräte im selben WLAN.',
    noPicture: 'Kein aktuelles Bild',
    noPictureYet: 'Noch kein Bild',
    audioOnly: 'Nur Ton',
  },

  linkErrors: {
    'peer-connect-failed':
      'Keine direkte Verbindung möglich. Verbinde beide Geräte mit demselben WLAN. Falls du Tailscale nutzt, schalte es auf iPhone, iPad und Mac auch auf der Startseite dieser App ein.',
    'relay-failed':
      'Die Vermittlungsserver sind nicht erreichbar. Prüfe die Internetverbindung. Neuer Versuch läuft.',
    'decrypt-failed': 'Der Schlüssel passt nicht. Koppel die Geräte neu.',
    'room-full': 'Es ist schon ein anderes Gerät verbunden. Beende es dort zuerst.',
  } as Record<string, string>,

  baby: {
    readyTitle: 'Bereit zum Starten',
    ready: 'Stell das Gerät beim Baby auf und schließ das Ladegerät an.',
    start: 'Starten',
    stopLong: 'Übertragung beenden',
    starting: 'Starte …',
    startingDetail: 'Kamera und Mikrofon werden eingeschaltet.',
    waiting: 'Warte',
    notPaired: 'Noch kein Elterngerät gekoppelt.',
    notConnected: 'Das Elterngerät ist nicht verbunden.',
    connected: 'Verbunden',
    sending: 'Das Elterngerät empfängt Bild und Ton.',
    sendingAudio: 'Das Elterngerät empfängt nur Ton.',
    interrupted: 'Unterbrochen',
    captureLost: 'Kamera oder Mikrofon liefert nichts. Neuer Versuch läuft.',
    preview: 'Eigene Vorschau',
    dim: 'Bildschirm abdunkeln',
    wake: 'Tippen zum Aufwecken',
    switchCamera: 'Kamera wechseln',
    showPairing: 'QR-Code anzeigen',
    hidePairing: 'QR-Code ausblenden',
  },

  pairing: {
    title: 'Zweites Gerät holen',
    how: 'Scanne den Code dort mit der Kamera-App.',
    warning: 'Wer diesen Code hat, kann zusehen, bis ein Elterngerät gekoppelt ist.',
    alreadyPinned:
      'Es ist schon ein Elterngerät gekoppelt. Für ein anderes Gerät lösch zuerst die Kopplung auf der Startseite.',
    qrAlt: 'QR-Code mit dem Kopplungslink',
    copy: 'Link kopieren',
    copied: 'Link kopiert',
    copyFailed: 'Der Link lässt sich hier nicht kopieren. Scanne den QR-Code.',
    share: 'Link teilen',
  },

  captureErrors: {
    NotAllowedError:
      'Kein Zugriff auf Kamera und Mikrofon. Erlaube beides im Browser und versuch es noch einmal.',
    NotFoundError:
      'Keine Kamera oder kein Mikrofon gefunden. Schließ beides an und versuch es noch einmal.',
    NotReadableError:
      'Kamera oder Mikrofon wird gerade von einer anderen App benutzt. Schließ sie und versuch es noch einmal.',
    OverconstrainedError:
      'Diese Kamera unterstützt die gewünschte Einstellung nicht. Wähl am Elterngerät ein anderes Bild.',
    SecurityError:
      'Kamera und Mikrofon brauchen eine sichere Verbindung. Öffne die Seite mit https.',
    default: 'Kamera oder Mikrofon ist nicht gestartet. Versuch es noch einmal.',
  } as Record<string, string> & { default: string },

  connections: {
    pair: 'Neues Babygerät koppeln',
    newOne: 'Neues Babygerät',
    never: 'Noch nicht verbunden',
    unnamed: 'Babygerät',
    since: (day: string) => `Babygerät vom ${day}`,
    today: (time: string) => `Zuletzt verbunden heute um ${time} Uhr`,
    yesterday: (time: string) => `Zuletzt verbunden gestern um ${time} Uhr`,
    before: (day: string, time: string) => `Zuletzt verbunden am ${day} um ${time} Uhr`,
    earlier: 'Früher verbunden',
    edit: 'Bearbeiten',
    editTitle: 'Verbindung bearbeiten',
    editText:
      'Der Name hilft dir, mehrere Babygeräte zu unterscheiden. Er bleibt auf diesem Gerät.',
    name: 'Name',
    save: 'Speichern',
    remove: 'Verbindung entfernen',
    removeNew: 'Entfernen',
    deleted: 'Wurde die Kopplung am Babygerät gelöscht, scanne dort den neuen QR-Code.',
  },

  parent: {
    linkTitle: 'Noch nicht gekoppelt',
    needLink:
      'Öffne diese Seite auf dem Gerät beim Baby und tippe dort auf „Beim Baby“. Scanne dann den QR-Code mit der Kamera-App oder füge den Link hier ein.',
    linkLabel: 'Kopplungslink',
    linkPlaceholder: 'Link vom Babygerät einfügen',
    linkSave: 'Geräte koppeln',
    linkInvalid: 'Das ist kein gültiger Kopplungslink. Kopier ihn am Babygerät noch einmal.',
    readyTitle: 'Bereit zum Verbinden',
    ready: 'Danach laufen Bild, Ton und Alarm.',
    testAlarm: 'Alarm testen',
    connect: 'Verbinden',
    stopLong: 'Überwachung beenden',

    settings: (hints: number) =>
      hints === 0
        ? 'Einstellungen'
        : `Einstellungen, ${hints} ${hints === 1 ? 'Hinweis' : 'Hinweise'}`,
    noMic: 'Das Mikrofon des Babygeräts liefert keinen Ton. Prüfe das Babygerät.',
    paused: (which: Paused, seconds: number) =>
      `${
        {
          noise: 'Geräuschalarm pausiert',
          motion: 'Bewegungsalarm pausiert',
          both: 'Geräusch- und Bewegungsalarm pausieren',
        }[which]
      } noch ${seconds} ${seconds === 1 ? 'Sekunde' : 'Sekunden'}.`,
    enableSound: 'Ton einschalten',
    lastPicture: (time: string) => `Letztes Bild um ${time} Uhr`,
    retry: 'Jetzt neu verbinden',
    noCamera: 'Die Kamera des Babygeräts liefert kein Bild. Prüfe das Babygerät.',

    video: 'Live-Bild vom Babygerät',
    closeUp: (zoom: number) => `Ausschnitt ${number(zoom)}×`,
    wholePicture: 'Ganzes Bild',
    turn: 'Um 90° drehen',
    turned: (degrees: number) => `um ${degrees}° gedreht`,
    sounds: 'Geräusche',
    soundNow: (level: number) => `Jetzt ${level}`,

    noiseTitle: 'Geräuschalarm',
    noiseValue: (limit: number) => `An, ab Lautstärke ${limit}`,
    lossTitle: 'Alarm ohne Signal',
    lossValue: (seconds: number) => `Nach ${seconds} Sekunden`,
    noiseAlarm: 'Alarm bei Geräuschen',
    noiseHint: 'Die Grenze ziehst du am besten, wenn es im Zimmer ruhig ist.',
    noiseSeconds: 'Mindestens so lange laut',
    lossSeconds: 'Alarm ohne Signal nach',
    seconds: (seconds: number) => `${number(seconds)} ${seconds === 1 ? 'Sekunde' : 'Sekunden'}`,
    pauseHint:
      'Nach dem Ausschalten pausiert der Alarm eine Minute. Ein Geräuschalarm hält dabei auch den Bewegungsalarm an.',

    picture: 'Bild',
    quality: 'Qualität',
    qualities: {
      audio: { label: 'Nur Ton', frameRate: 0 },
      low: { label: 'Niedrig', frameRate: 10 },
      medium: { label: 'Mittel', frameRate: 15 },
      high: { label: 'Hoch', frameRate: 24 },
    },
    frameRate: (rate: number) => `${rate} Bilder/s`,
    pictureValue: (label: string, rate: number) =>
      rate === 0 ? label : `${label}, ${rate} Bilder pro Sekunde`,
    applyError: (error: string) =>
      `Das Babygerät übernimmt die Einstellung nicht (${error}). Wähl eine andere.`,

    display: 'Anzeige',
    theme: 'Farben',
    themes: { night: 'Nacht', day: 'Tag', red: 'Rot' } as Record<Theme, string>,
    themeHint:
      'Rot schont Augen, die sich an die Dunkelheit gewöhnt haben. Auch das Bild wird rot, nur im kleinen Fenster nicht.',

    tech: 'Technik',
    techValue: (quality: LinkQuality | null, modes: string) =>
      [
        quality === null
          ? 'Nicht verbunden'
          : {
              good: 'Verbindung gut',
              fair: 'Verbindung mittelmäßig',
              poor: 'Verbindung schlecht',
            }[quality],
        modes && `${modes} an`,
      ]
        .filter(Boolean)
        .join(', '),
    link: (rtt: number | null, loss: number) =>
      [rtt !== null && `Verzögerung ${rtt} ms`, `Verlust ${loss} %`].filter(Boolean).join(' · '),
    applied: (width: number, height: number, frameRate: number, kbps: number) =>
      `Babygerät sendet: ${width}×${height}, ${frameRate} Bilder/s${kbps ? `, max. ${kbps} kbit/s` : ''}`,
    appliedAudio: 'Babygerät sendet: nur Ton',
  },

  /** The live status on the picture. */
  live: {
    live: 'Live',
    late: 'Verzögert',
    connecting: 'Verbinde …',
    soundOnly: 'Nur Ton',
    muted: 'Ton ist aus',
    lost: 'Kein Signal',
    noSound: 'Kein Ton',
    seconds: (seconds: number) => `${seconds} s`,
  },

  /** The history with the limit of an alarm on it. */
  strip: {
    limit: 'Grenze',
    from: (seconds: number) => `vor ${timeSpan(seconds, DE_UNITS)}`,
    to: 'jetzt',
    verdict: (alarms: number, seconds: number) =>
      `Mit dieser Grenze: ${alarms === 0 ? 'kein Alarm' : alarms === 1 ? '1 Alarm' : `${alarms} Alarme`} in ${timeSpan(seconds, DE_UNITS)}.`,
    empty: 'Noch keine Messung.',
  },

  /** The last sound and the last movement on the main screen. */
  facts: {
    loud: {
      label: 'Geräusch',
      none: 'Kein Geräusch',
    },
    motion: {
      label: 'Bewegung',
      none: 'Keine Bewegung',
    },
    since: (time: string) => `seit ${time} Uhr`,
    now: 'jetzt',
    unmeasured: 'nicht messbar',
    ago: (seconds: number) => `vor ${timeSpan(seconds, DE_UNITS)}`,
  },

  motion: {
    title: 'Bewegungsalarm',
    strip: 'Bewegung im Bild',
    share: (share: number) => `${percent(share)} %`,
    now: (share: number) => `Jetzt ${percent(share)} %`,
    trayValue: (share: number, active: boolean) =>
      `An, ab ${percent(share)} % des Bildes${active ? '' : ', aber nicht aktiv'}`,
    alarm: 'Alarm bei Bewegung',
    hint: 'Dieses Gerät vergleicht dafür das Bild. Bei „Nur Ton“ oder ohne Bild ist der Alarm nicht aktiv.',
    warning:
      'Auch Schatten, Ventilatoren und Haustiere können ihn auslösen. Ein ruhiges Bild sagt nichts darüber, ob es dem Baby gut geht.',
    inactive: 'Bewegungsalarm nicht aktiv.',
    problems: {
      audio:
        'Der Bewegungsalarm ist nicht aktiv, weil nur Ton ankommt. Wähl unter „Bild“ eine andere Qualität.',
      picture:
        'Der Bewegungsalarm ist nicht aktiv, weil kein aktuelles Bild ankommt. Prüfe das Babygerät.',
      failed:
        'Der Bewegungsalarm ist nicht aktiv, weil dieser Browser das Bild nicht auswerten kann. Nimm einen anderen Browser.',
    },
    seconds: 'Bewegung mindestens',
  },

  floating: {
    open: 'Kleines Fenster öffnen',
    close: 'Kleines Fenster schließen',
    hint: 'Das Bild läuft im kleinen Fenster weiter. Lass diese Seite offen und das Gerät wach. Sonst kommt kein Alarm.',
    unfiltered: 'Das kleine Fenster zeigt das Bild ohne Aufhellung.',
    unturned: 'Das kleine Fenster zeigt das Bild ungedreht.',
    failed: 'Das kleine Fenster lässt sich hier nicht öffnen. Lass diese Seite im Vordergrund.',
    stuck:
      'Das kleine Fenster ist zu, weil das Bild dort stehen blieb. Lass diese Seite im Vordergrund.',
  },

  dark: {
    title: 'Dunkles Zimmer',
    off: 'Aus',
    brighten: 'Bild aufhellen',
    times: (gain: number) => `${number(gain)}×`,
    brightened: (gain: number) => `Bild ${number(gain)}× aufgehellt`,
    light: 'Rotes Nachtlicht',
    lightHint: 'Färbt den Bildschirm des Babygeräts rot.',
    lightValue: 'Rotes Nachtlicht an',
    strength: 'Stärke des Nachtlichts',
    percent: (value: number) => `${value} %`,
    lightOn: (value: number) => `Nachtlicht leuchtet mit ${value} %`,
    lightWaiting: 'Nachtlicht noch nicht aktiv oder am Babygerät weggetippt',
    brightnessHint:
      'Eine Webseite kann die Bildschirmhelligkeit nicht ändern. Stell sie am Babygerät selbst ein.',
    viewFailed:
      'Dieses Gerät kann das Bild nicht aufhellen. Nimm einen anderen Browser oder mach etwas Licht.',
  },

  night: {
    intro:
      'Testmodi für dunkle Räume. Du kannst sie frei kombinieren. Notiere deine Ergebnisse, damit wir sie vergleichen können.',
    enable: 'Einschalten',
    titles: {
      camera: 'N1 Belichtung der Kamera',
      rate: 'N2 Weniger Bilder pro Sekunde',
      view: 'N3 Feinabstimmung beim Aufhellen',
      filter: 'N4 Bild am Babygerät aufhellen',
    },
    hints: {
      camera: 'Zeigt nur an, was die Kamera des Babygeräts anbietet.',
      rate: 'Zu testen: Belichtet die Kamera bei weniger Bildern pro Sekunde länger und wird dadurch heller?',
      view: 'Gilt für „Bild aufhellen“ unter „Dunkles Zimmer“. Das Babygerät wird nicht belastet.',
      filter:
        'Hellt das Bild vor der Übertragung auf. So gehen in dunklen Bereichen weniger Details verloren.',
    },
    heat: 'Braucht am Babygerät mehr Akku und erzeugt Wärme. Schließ das Ladegerät an und stell das Gerät offen auf.',
    controls: {
      exposureMode: 'Belichtungsmodus',
      exposureCompensation: 'Belichtungskorrektur',
      exposureTime: 'Belichtungszeit',
      iso: 'ISO',
      brightness: 'Helligkeit',
      contrast: 'Kontrast',
      whiteBalanceMode: 'Weißabgleich',
    },
    modes: {
      none: 'Fest',
      manual: 'Manuell',
      'single-shot': 'Einmalig',
      continuous: 'Automatisch',
    } as Record<string, string>,
    unsupported: 'kann diese Kamera nicht',
    waitingForCaps: 'Warte auf Angaben des Babygeräts …',
    nothingReported: 'Die Kamera meldet keine Werte.',
    resetCamera: 'Kamera zurücksetzen',
    rateLabel: 'Bilder pro Sekunde',
    rate: (rate: number) => (rate === 0 ? 'Wie Bildqualität' : `${rate} Bilder/s`),
    cameraRate: (rate: number) => `Kamera liefert ${rate} Bilder/s`,
    split: 'Vergleich: links Original, rechts aufgehellt',
    filter: {
      gain: 'Verstärkung',
      gamma: 'Gamma',
      contrast: 'Kontrast',
      average: 'Mittelung',
      grayscale: 'Graustufen',
    },
    filterValue: {
      gain: (value: number) => `${number(value)}×`,
      gamma: number,
      contrast: number,
      average: (value: number) => (value === 1 ? 'Aus' : `${value} Bilder`),
    },
    describeFilter: ({ gain, gamma, contrast, average, grayscale }: Filter) =>
      [
        `Verstärkung ${number(gain)}×`,
        `Gamma ${number(gamma)}`,
        `Kontrast ${number(contrast)}`,
        average === 1 ? 'Mittelung aus' : `Mittelung ${average}`,
        grayscale && 'Graustufen',
      ]
        .filter(Boolean)
        .join(' · '),
    path: {
      off: () => 'noch nicht aktiv',
      worker: (fps: number) => `Babygerät verarbeitet ${fps} Bilder/s (Worker)`,
      canvas: (fps: number) => `Babygerät verarbeitet ${fps} Bilder/s (Canvas)`,
      failed: () => 'auf dem Babygerät nicht möglich, es sendet das Original',
    },
    lightOn: (value: number) => `Rotlicht ${value} %`,
    received: (width: number, height: number, rate: number) =>
      `Empfangen: ${width}×${height}, ${rate} Bilder/s`,
  },

  alarm: {
    loss: 'Kein Signal',
    lossHint: 'Sieh nach dem Baby und prüfe das Babygerät.',
    noise: 'Es ist laut',
    noiseHint: (level: number, limit: number) => `Lautstärke ${level}, deine Grenze ist ${limit}.`,
    motion: 'Bewegung',
    motionHint: (share: number, limit: number) =>
      `Auf ${percent(share)} % des Bildes, deine Grenze ist ${percent(limit)} %.`,
    test: 'Testalarm',
    testHint: 'So klingt der Alarm. Ist er laut genug?',
    ack: 'Alarm ausschalten',
    since: (time: string) => `Seit ${time} Uhr`,
    recovered: 'Die Verbindung ist wieder da.',
  },
}

const en: typeof de = {
  locale: 'en',
  appName: 'Baby monitor',

  places: { baby: 'With the baby', parent: 'With you' },

  home: {
    otherLanguage: 'Deutsch',
    title: 'Where is this device?',
    intro: 'Picture and sound go directly from device to device. Nothing is stored.',
    babyHint: 'Films and listens.',
    parentHint: 'Shows the picture and raises the alarm.',
    paired: 'Paired',
    connections: (count) => (count === 1 ? '1 connection' : `${count} connections`),
    manage: 'Pairing and safety note',
    manageValue: (paired) => `${paired ? 'Paired' : 'Not paired'}. Not a certified safety device.`,
    resetHint:
      'Deletes the pairing and all connections on this device. An old link stops working once you reset the device with the baby too. Then pair the devices again.',
    reset: 'Delete pairing',
    resetDone: (connections) =>
      `${
        connections === 0
          ? 'Pairing deleted.'
          : connections === 1
            ? 'Pairing and 1 connection deleted.'
            : `Pairing and all ${connections} connections deleted.`
      } Pair the devices again now.`,
    disclaimer: 'Experimental project, not a certified medical or safety device.',
  },

  tailscale: {
    title: 'Tailscale',
    value: (on) => (on ? 'On' : 'Off'),
    text: 'Only needed if you use the Tailscale app. The devices then find each other without the same Wi-Fi. Turn it on on every iPhone, iPad and Mac with Safari.',
    use: 'Connect over Tailscale',
    hint: 'Safari only reveals the address if you allow the camera, also on the device with you. Nothing is recorded.',
    searching: 'Looking for Tailscale …',
    found: (address) => `Found. The address of this device is ${address}.`,
    missing:
      'Tailscale is not reachable on this device. Turn it on in the Tailscale app and allow the camera here.',
  },

  common: {
    back: 'Back',
    stop: 'Stop',
    change: 'Change',
    done: 'Done',
    show: 'View',
    hide: 'Close',
    foreground: 'Keep the screen on and this page open. Otherwise monitoring stops.',
    noWakeLock: 'The screen does not stay on by itself here. Turn off auto-lock.',
    noIdentity:
      'This browser does not remember the pairing. Open the page in a normal window, or you will have to pair again after a reload.',
    slow: 'This is taking longer than usual. Check that the other device is running and has only one tab open. It works best when both devices are on the same Wi-Fi.',
    noPicture: 'No current picture',
    noPictureYet: 'No picture yet',
    audioOnly: 'Sound only',
  },

  linkErrors: {
    'peer-connect-failed':
      'No direct connection possible. Connect both devices to the same Wi-Fi. If you use Tailscale on an iPhone, iPad or Mac, also turn it on on the start page of this app.',
    'relay-failed':
      'The public servers that introduce the devices are not reachable. Check the internet connection. The app keeps trying.',
    'decrypt-failed': 'The key does not match. Pair the devices again.',
    'room-full': 'Another device is already connected. Stop it there first.',
  },

  baby: {
    readyTitle: 'Ready to start',
    ready: 'Place the device near the baby and connect the charger.',
    start: 'Start',
    stopLong: 'Stop sending',
    starting: 'Starting …',
    startingDetail: 'Turning on camera and microphone.',
    waiting: 'Waiting',
    notPaired: 'No parent device paired yet.',
    notConnected: 'The parent device is not connected.',
    connected: 'Connected',
    sending: 'The parent device receives picture and sound.',
    sendingAudio: 'The parent device receives sound only.',
    interrupted: 'Interrupted',
    captureLost: 'The camera or microphone delivers nothing. Trying again.',
    preview: 'Own preview',
    dim: 'Dim the screen',
    wake: 'Tap to wake',
    switchCamera: 'Switch camera',
    showPairing: 'Show QR code',
    hidePairing: 'Hide QR code',
  },

  pairing: {
    title: 'Get the second device',
    how: 'Scan the code there with the camera app.',
    warning: 'Anyone who has this code can watch until a parent device is paired.',
    alreadyPinned:
      'A parent device is already paired. To use another one, delete the pairing on the start page first.',
    qrAlt: 'QR code with the pairing link',
    copy: 'Copy link',
    copied: 'Link copied',
    copyFailed: 'The link cannot be copied here. Scan the QR code.',
    share: 'Share link',
  },

  captureErrors: {
    NotAllowedError: 'No access to camera and microphone. Allow both in the browser and try again.',
    NotFoundError: 'No camera or no microphone found. Connect both and try again.',
    NotReadableError: 'Another app is using the camera or microphone. Close it and try again.',
    OverconstrainedError:
      'This camera does not support the requested setting. Choose another picture on the parent device.',
    SecurityError: 'Camera and microphone need a secure connection. Open the page with https.',
    default: 'The camera or microphone did not start. Try again.',
  },

  connections: {
    pair: 'Pair a new baby device',
    newOne: 'New baby device',
    never: 'Not connected yet',
    unnamed: 'Baby device',
    since: (day) => `Baby device from ${day}`,
    today: (time) => `Last connected today at ${time}`,
    yesterday: (time) => `Last connected yesterday at ${time}`,
    before: (day, time) => `Last connected on ${day} at ${time}`,
    earlier: 'Connected earlier',
    edit: 'Edit',
    editTitle: 'Edit connection',
    editText: 'The name helps you tell several baby devices apart. It stays on this device.',
    name: 'Name',
    save: 'Save',
    remove: 'Remove connection',
    removeNew: 'Remove',
    deleted: 'If the pairing was deleted on the baby device, scan its new QR code.',
  },

  parent: {
    linkTitle: 'Not paired yet',
    needLink:
      'Open this page on the device with the baby and tap “With the baby” there. Then scan the QR code with the camera app, or paste the link here.',
    linkLabel: 'Pairing link',
    linkPlaceholder: 'Paste the link from the baby device',
    linkSave: 'Pair devices',
    linkInvalid: 'This is not a valid pairing link. Copy it again on the baby device.',
    readyTitle: 'Ready to connect',
    ready: 'After that, picture, sound and alarm are running.',
    testAlarm: 'Test alarm',
    connect: 'Connect',
    stopLong: 'Stop monitoring',

    settings: (hints) =>
      hints === 0 ? 'Settings' : `Settings, ${hints} ${hints === 1 ? 'notice' : 'notices'}`,
    noMic: 'The microphone of the baby device delivers no sound. Check the baby device.',
    paused: (which, seconds) =>
      `${
        { noise: 'Noise alarm', motion: 'Motion alarm', both: 'Noise and motion alarm' }[which]
      } paused for another ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`,
    enableSound: 'Turn on sound',
    lastPicture: (time) => `Last picture at ${time}`,
    retry: 'Reconnect now',
    noCamera: 'The camera of the baby device delivers no picture. Check the baby device.',

    video: 'Live picture from the baby device',
    closeUp: (zoom) => `Close-up ${number(zoom)}×`,
    wholePicture: 'Whole picture',
    turn: 'Rotate by 90°',
    turned: (degrees) => `rotated by ${degrees}°`,
    sounds: 'Sounds',
    soundNow: (level) => `Now ${level}`,

    noiseTitle: 'Noise alarm',
    noiseValue: (limit) => `On, from loudness ${limit}`,
    lossTitle: 'Alarm without a signal',
    lossValue: (seconds) => `After ${seconds} seconds`,
    noiseAlarm: 'Alarm on noise',
    noiseHint: 'It is best to drag the limit while the room is quiet.',
    noiseSeconds: 'Loud for at least',
    lossSeconds: 'Alarm without a signal after',
    seconds: (seconds) => `${number(seconds)} ${seconds === 1 ? 'second' : 'seconds'}`,
    pauseHint:
      'After you turn an alarm off, it pauses for one minute. A noise alarm also pauses the motion alarm.',

    picture: 'Picture',
    quality: 'Quality',
    qualities: {
      audio: { label: 'Sound only', frameRate: 0 },
      low: { label: 'Low', frameRate: 10 },
      medium: { label: 'Medium', frameRate: 15 },
      high: { label: 'High', frameRate: 24 },
    },
    frameRate: (rate) => `${rate} fps`,
    pictureValue: (label, rate) => (rate === 0 ? label : `${label}, ${rate} frames per second`),
    applyError: (error) =>
      `The baby device does not accept the setting (${error}). Choose another one.`,

    display: 'Display',
    theme: 'Colors',
    themes: { night: 'Night', day: 'Day', red: 'Red' },
    themeHint:
      'Red spares eyes that are used to the dark. The picture turns red as well, except in the small window.',

    tech: 'Technical details',
    techValue: (quality, modes) =>
      [
        quality === null
          ? 'Not connected'
          : { good: 'Good connection', fair: 'Fair connection', poor: 'Poor connection' }[quality],
        modes && `${modes} on`,
      ]
        .filter(Boolean)
        .join(', '),
    link: (rtt, loss) =>
      [rtt !== null && `Delay ${rtt} ms`, `Loss ${loss}%`].filter(Boolean).join(' · '),
    applied: (width, height, frameRate, kbps) =>
      `Baby device sends: ${width}×${height}, ${frameRate} fps${kbps ? `, max. ${kbps} kbit/s` : ''}`,
    appliedAudio: 'Baby device sends: sound only',
  },

  live: {
    live: 'Live',
    late: 'Delayed',
    connecting: 'Connecting …',
    soundOnly: 'Sound only',
    muted: 'Sound is off',
    lost: 'No signal',
    noSound: 'No sound',
    seconds: (seconds) => `${seconds} s`,
  },

  strip: {
    limit: 'Limit',
    from: (seconds) => `${timeSpan(seconds, EN_UNITS)} ago`,
    to: 'now',
    verdict: (alarms, seconds) =>
      `With this limit: ${alarms === 0 ? 'no alarm' : alarms === 1 ? '1 alarm' : `${alarms} alarms`} in ${timeSpan(seconds, EN_UNITS)}.`,
    empty: 'Not measured yet.',
  },

  facts: {
    loud: {
      label: 'Sound',
      none: 'No sound',
    },
    motion: {
      label: 'Movement',
      none: 'No movement',
    },
    since: (time) => `since ${time}`,
    now: 'now',
    unmeasured: 'cannot be measured',
    ago: (seconds) => `${timeSpan(seconds, EN_UNITS)} ago`,
  },

  motion: {
    title: 'Motion alarm',
    strip: 'Movement in the picture',
    share: (share) => `${percent(share)}%`,
    now: (share) => `Now ${percent(share)}%`,
    trayValue: (share, active) =>
      `On, from ${percent(share)}% of the picture${active ? '' : ', but not active'}`,
    alarm: 'Alarm on motion',
    hint: 'This device compares the picture for it. With “Sound only” or without a picture the alarm is not active.',
    warning:
      'Shadows, fans and pets can trigger it as well. A still picture says nothing about whether the baby is well.',
    inactive: 'Motion alarm not active.',
    problems: {
      audio:
        'The motion alarm is not active because only sound arrives. Choose another quality under “Picture”.',
      picture:
        'The motion alarm is not active because no current picture arrives. Check the baby device.',
      failed:
        'The motion alarm is not active because this browser cannot examine the picture. Use another browser.',
    },
    seconds: 'Motion for at least',
  },

  floating: {
    open: 'Open small window',
    close: 'Close small window',
    hint: 'The picture continues in the small window. Keep this page open and the device awake. Otherwise there is no alarm.',
    unfiltered: 'The small window shows the picture without brightening.',
    unturned: 'The small window shows the picture without rotation.',
    failed: 'The small window cannot be opened here. Keep this page in the foreground.',
    stuck:
      'The small window was closed because its picture stood still. Keep this page in the foreground.',
  },

  dark: {
    title: 'Dark room',
    off: 'Off',
    brighten: 'Brighten the picture',
    times: (gain) => `${number(gain)}×`,
    brightened: (gain) => `Picture brightened ${number(gain)}×`,
    light: 'Red night light',
    lightHint: 'Turns the screen of the baby device red.',
    lightValue: 'Red night light on',
    strength: 'Strength of the night light',
    percent: (value) => `${value}%`,
    lightOn: (value) => `Night light is showing at ${value}%`,
    lightWaiting: 'Night light not active yet, or dismissed on the baby device',
    brightnessHint:
      'A web page cannot change the screen brightness. Set it on the baby device yourself.',
    viewFailed:
      'This device cannot brighten the picture. Use another browser or turn on a little light.',
  },

  night: {
    intro:
      'Test modes for dark rooms. All of them can be combined. Write down your results so they can be compared.',
    enable: 'Turn on',
    titles: {
      camera: 'N1 Camera exposure',
      rate: 'N2 Fewer frames per second',
      view: 'N3 Fine-tuning for brightening',
      filter: 'N4 Brighten the picture on the baby device',
    },
    hints: {
      camera: 'Shows only what the camera of the baby device offers.',
      rate: 'To be tested: does the camera expose longer with fewer frames per second, and does the picture get brighter?',
      view: 'Applies to “Brighten the picture” under “Dark room”. No extra load for the baby device.',
      filter:
        'Brightens the picture before it is sent, so fewer details get lost in the dark areas.',
    },
    heat: 'Uses more battery on the baby device and creates heat. Use it only with a charger and in an open place.',
    controls: {
      exposureMode: 'Exposure mode',
      exposureCompensation: 'Exposure compensation',
      exposureTime: 'Exposure time',
      iso: 'ISO',
      brightness: 'Brightness',
      contrast: 'Contrast',
      whiteBalanceMode: 'White balance',
    },
    modes: {
      none: 'Fixed',
      manual: 'Manual',
      'single-shot': 'Once',
      continuous: 'Automatic',
    },
    unsupported: 'not offered by this camera',
    waitingForCaps: 'Waiting for details from the baby device …',
    nothingReported: 'The camera reports no values.',
    resetCamera: 'Reset camera',
    rateLabel: 'Frames per second',
    rate: (rate) => (rate === 0 ? 'Same as picture quality' : `${rate} fps`),
    cameraRate: (rate) => `Camera delivers ${rate} fps`,
    split: 'Compare: original on the left, brightened on the right',
    filter: {
      gain: 'Gain',
      gamma: 'Gamma',
      contrast: 'Contrast',
      average: 'Averaging',
      grayscale: 'Grayscale',
    },
    filterValue: {
      gain: (value) => `${number(value)}×`,
      gamma: number,
      contrast: number,
      average: (value) => (value === 1 ? 'Off' : `${value} frames`),
    },
    describeFilter: ({ gain, gamma, contrast, average, grayscale }) =>
      [
        `Gain ${number(gain)}×`,
        `Gamma ${number(gamma)}`,
        `Contrast ${number(contrast)}`,
        average === 1 ? 'Averaging off' : `Averaging ${average}`,
        grayscale && 'Grayscale',
      ]
        .filter(Boolean)
        .join(' · '),
    path: {
      off: () => 'not active yet',
      worker: (fps) => `Baby device processes ${fps} fps (worker)`,
      canvas: (fps) => `Baby device processes ${fps} fps (canvas)`,
      failed: () => 'not possible on the baby device, it sends the original',
    },
    lightOn: (value) => `Red light ${value}%`,
    received: (width, height, rate) => `Received: ${width}×${height}, ${rate} fps`,
  },

  alarm: {
    loss: 'No signal',
    lossHint: 'Look after the baby and check the baby device.',
    noise: 'It is loud',
    noiseHint: (level, limit) => `Loudness ${level}, your limit is ${limit}.`,
    motion: 'Motion',
    motionHint: (share, limit) =>
      `In ${percent(share)}% of the picture, your limit is ${percent(limit)}%.`,
    test: 'Test alarm',
    testHint: 'This is what the alarm sounds like. Is it loud enough?',
    ack: 'Turn off alarm',
    since: (time) => `Since ${time}`,
    recovered: 'The connection is back.',
  },
}

const languages = { de, en }
export type Language = keyof typeof languages

export const isLanguage = (value: unknown): value is Language => value === 'de' || value === 'en'

/** The strings of the current language. */
export let t = de

export const setLanguage = (language: Language): void => {
  t = languages[language]
  document.documentElement.lang = language
  document.title = t.appName
}
