import type { Filter } from './media/night/settings'
import type { LinkQuality } from './stats'

const number = (value: number): string => value.toLocaleString(t.locale)

/** Every string the user can see. Add a language by adding an object of the same shape. */
const de = {
  /** For date and time formatting. */
  locale: 'de',
  appName: 'Babyphone',
  back: 'Zurück',

  home: {
    otherLanguage: 'English',
    intro: 'Bild und Ton gehen direkt von Gerät zu Gerät. Nichts wird gespeichert.',
    baby: 'Babygerät',
    babyHint: 'Dieses Gerät steht beim Baby und sendet Bild und Ton.',
    parent: 'Elterngerät',
    parentHint: 'Dieses Gerät zeigt das Baby und schlägt Alarm.',
    paired: 'Gekoppelt',
    waiting: 'Noch kein Partner gekoppelt',
    unpaired: 'Nicht gekoppelt',
    manage: 'Kopplung verwalten',
    resetHint:
      'Löscht die Kopplung auf diesem Gerät. Der alte Link wird ungültig, sobald du auch das Babygerät zurücksetzt. Danach müssen beide Geräte neu gekoppelt werden: am Babygerät starten und den neuen QR-Code mit dem Elterngerät öffnen.',
    reset: 'Kopplung zurücksetzen',
    resetDone: 'Kopplung gelöscht. Koppel die Geräte jetzt neu.',
    disclaimer: 'Experimentelles Projekt, kein geprüftes Medizin- oder Sicherheitsprodukt.',
  },

  common: {
    start: 'Starten',
    stop: 'Beenden',
    foreground:
      'Bildschirm anlassen und diese Seite geöffnet lassen. Bei gesperrtem Bildschirm oder in einer anderen App stoppt die Überwachung.',
    noWakeLock:
      'Der Bildschirm kann hier nicht automatisch wach gehalten werden. Schalte die automatische Sperre in den Geräteeinstellungen aus.',
    noIdentity:
      'Dieser Browser kann die Kopplung nicht dauerhaft speichern (privates Fenster?). Nach dem Neuladen musst du neu koppeln.',
    slow: 'Das dauert länger als üblich. Ist das andere Gerät gestartet? Ist dort nur ein Tab geöffnet? Am zuverlässigsten klappt es, wenn beide Geräte im selben WLAN sind.',
    level: 'Lautstärke',
  },

  linkErrors: {
    'peer-connect-failed':
      'Keine direkte Verbindung möglich. Das Netzwerk blockiert sie vermutlich. Verbinde beide Geräte mit demselben WLAN.',
    'relay-failed':
      'Die Vermittlungsserver sind nicht erreichbar. Prüfe die Internetverbindung. Neuer Versuch läuft automatisch.',
    'decrypt-failed': 'Der Schlüssel passt nicht. Koppel die Geräte neu.',
    'room-full': 'Es ist schon ein anderes Gerät verbunden.',
  } as Record<string, string>,

  baby: {
    ready: 'Stell das Gerät beim Baby auf, schließ das Ladegerät an und tippe auf „Starten“.',
    starting: 'Kamera und Mikrofon werden gestartet …',
    waiting: 'Warte auf Elterngerät …',
    connected: 'Elterngerät verbunden',
    switchCamera: 'Kamera wechseln',
    dim: 'Bildschirm abdunkeln',
    wake: 'Tippen zum Aufwecken',
    showPairing: 'QR-Code anzeigen',
    hidePairing: 'QR-Code ausblenden',
    captureLost: 'Kamera oder Mikrofon unterbrochen. Neuer Versuch …',
    preview: 'Eigene Kameravorschau',
  },

  pairing: {
    title: 'Elterngerät koppeln',
    how: 'Scanne den Code mit der Kamera-App des Elterngeräts oder öffne dort den Link.',
    warning:
      'Der Link ist der Schlüssel: Wer ihn hat, kann zusehen, bis ein Elterngerät gekoppelt ist.',
    alreadyPinned:
      'Es ist schon ein Elterngerät gekoppelt. Für ein anderes Gerät musst du die Kopplung auf der Startseite zurücksetzen.',
    qrAlt: 'QR-Code mit dem Kopplungslink',
    copy: 'Link kopieren',
    copied: 'Kopiert',
    copyFailed: 'Kopieren nicht möglich. Scanne den QR-Code.',
    share: 'Link teilen',
  },

  captureErrors: {
    NotAllowedError:
      'Kein Zugriff auf Kamera und Mikrofon. Erlaube beides in den Browser-Einstellungen und versuch es noch einmal.',
    NotFoundError: 'Keine Kamera oder kein Mikrofon gefunden.',
    NotReadableError:
      'Kamera oder Mikrofon wird gerade von einer anderen App benutzt. Schließ sie und versuch es noch einmal.',
    OverconstrainedError: 'Diese Kamera unterstützt die gewünschte Einstellung nicht.',
    SecurityError: 'Kamera und Mikrofon funktionieren nur über eine sichere Verbindung (HTTPS).',
    default: 'Kamera oder Mikrofon konnte nicht gestartet werden.',
  } as Record<string, string> & { default: string },

  parent: {
    needLink:
      'Öffne am Babygerät diese Seite, tippe auf „Babygerät“ und „Starten“. Scanne dann den QR-Code mit der Kamera-App oder füge den Link hier ein.',
    linkLabel: 'Kopplungslink',
    linkSave: 'Koppeln',
    linkInvalid: 'Das ist kein gültiger Kopplungslink.',
    ready: 'Bereit. „Verbinden“ startet Bild, Ton und Alarm.',
    connect: 'Verbinden',
    connecting: 'Verbinde … Die Überwachung ist noch nicht aktiv.',
    connected: 'Verbunden. Die Überwachung ist aktiv.',
    lost: 'Verbindung unterbrochen. Verbinde neu …',
    lostFor: (duration: string) => `Unterbrochen seit ${duration} Minuten`,
    retry: 'Jetzt neu verbinden',
    link: (quality: LinkQuality, rtt: number | null, loss: number) =>
      [
        { good: 'Verbindung gut', fair: 'Verbindung mittelmäßig', poor: 'Verbindung schlecht' }[
          quality
        ],
        rtt !== null && `Verzögerung ${rtt} ms`,
        `Verlust ${loss} %`,
      ]
        .filter(Boolean)
        .join(' · '),
    noMic: 'Das Mikrofon des Babygeräts liefert keinen Ton.',
    noCamera: 'Die Kamera des Babygeräts liefert kein Bild.',
    enableSound: 'Ton einschalten',
    video: 'Live-Bild vom Babygerät',
    settings: 'Alarm bei Verbindungsverlust',
    lossSeconds: (seconds: number) => `Alarm nach ${seconds} Sekunden ohne Signal`,
    qualitySettings: 'Bildqualität',
    quality: 'Qualität',
    qualities: {
      audio: 'Nur Ton',
      low: 'Niedrig (320×240, 10 Bilder/s)',
      medium: 'Mittel (640×480, 15 Bilder/s)',
      high: 'Hoch (1280×720, 24 Bilder/s)',
    },
    audioOnly: 'Nur Ton: Das Bild ist ausgeschaltet.',
    applied: (width: number, height: number, frameRate: number, kbps: number) =>
      `Babygerät sendet: ${width}×${height}, ${frameRate} Bilder/s${kbps ? `, max. ${kbps} kbit/s` : ''}`,
    applyError: (error: string) =>
      `Das Babygerät konnte die Einstellung nicht übernehmen (${error}).`,
    noiseSettings: 'Geräuschalarm',
    noiseAlarm: 'Alarm bei Geräuschen',
    noiseLevel: (level: number) => `Ab Lautstärke ${level}`,
    noiseSeconds: (seconds: number) => `Mindestens ${number(seconds)} Sekunden lang laut`,
    noiseHint:
      'Beobachte die Lautstärke-Anzeige bei ruhigem Zimmer und stell den Wert deutlich darüber ein. Nach dem Ausschalten pausiert der Geräuschalarm eine Minute.',
    testAlarm: 'Alarm testen',
  },

  night: {
    title: 'Nachtlabor',
    intro:
      'Testmodi für dunkle Räume. Alle lassen sich frei kombinieren. Notiere deine Ergebnisse, damit wir sie vergleichen können.',
    enable: 'Einschalten',
    titles: {
      camera: 'N1 Belichtung der Kamera',
      rate: 'N2 Weniger Bilder pro Sekunde',
      view: 'N3 Bild auf diesem Gerät aufhellen',
      filter: 'N4 Bild am Babygerät aufhellen',
      light: 'N5 Rotes Nachtlicht',
    },
    hints: {
      camera: 'Zeigt nur an, was die Kamera des Babygeräts anbietet.',
      rate: 'Zu testen: Belichtet die Kamera bei weniger Bildern pro Sekunde länger und wird dadurch heller?',
      view: 'Hellt das empfangene Bild auf. Das Babygerät wird nicht belastet.',
      filter:
        'Hellt das Bild vor der Übertragung auf. So gehen in dunklen Bereichen weniger Details verloren.',
      light:
        'Färbt den Bildschirm des Babygeräts rot. Eine Webseite kann die Bildschirmhelligkeit nicht ändern: Stell sie am Babygerät selbst ein, die App bestimmt nur Farbe und Stärke.',
    },
    heat: 'Braucht am Babygerät mehr Akku und erzeugt Wärme. Nur mit Ladegerät und offen aufgestellt verwenden.',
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
    unsupported: 'wird von diesem Gerät nicht unterstützt',
    waitingForCaps: 'Warte auf Angaben des Babygeräts …',
    nothingReported: 'Die Kamera meldet keine Werte.',
    resetCamera: 'Kamera zurücksetzen',
    rateLabel: 'Bilder pro Sekunde',
    rate: (rate: number) => (rate === 0 ? 'Wie Bildqualität' : `${rate} Bilder/s`),
    cameraRate: (rate: number) => `Kamera liefert ${rate} Bilder/s`,
    split: 'Vergleich: links Original, rechts aufgehellt',
    filter: {
      gain: (value: number) => `Verstärkung ${number(value)}×`,
      gamma: (value: number) => `Gamma ${number(value)}`,
      contrast: (value: number) => `Kontrast ${number(value)}`,
      average: (value: number) =>
        value === 1 ? 'Mittelung aus' : `Mittelung über ${value} Bilder`,
      grayscale: 'Graustufen',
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
    intensity: (value: number) => `Stärke ${value} %`,
    lightOn: (value: number) => `Rotlicht ${value} %`,
    lightWaiting: 'Noch nicht aktiv oder am Babygerät weggetippt',
    received: (width: number, height: number, rate: number) =>
      `Empfangen: ${width}×${height}, ${rate} Bilder/s`,
    viewFailed: 'Dieses Gerät kann das Bild nicht aufhellen (WebGL 2 fehlt).',
  },

  alarm: {
    loss: 'Verbindung verloren!',
    lossHint: 'Sieh nach dem Baby und prüfe das Babygerät.',
    noise: 'Das Baby ist laut!',
    noiseHint: 'Die eingestellte Lautstärke wurde überschritten.',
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
  back: 'Back',

  home: {
    otherLanguage: 'Deutsch',
    intro: 'Picture and sound go directly from device to device. Nothing is stored.',
    baby: 'Baby device',
    babyHint: 'This device stays with the baby and sends picture and sound.',
    parent: 'Parent device',
    parentHint: 'This device shows the baby and raises the alarm.',
    paired: 'Paired',
    waiting: 'No partner paired yet',
    unpaired: 'Not paired',
    manage: 'Manage pairing',
    resetHint:
      'Deletes the pairing on this device. The old link becomes invalid once you also reset the baby device. After that, both devices have to be paired again: start the baby device and open the new QR code with the parent device.',
    reset: 'Reset pairing',
    resetDone: 'Pairing deleted. Pair the devices again now.',
    disclaimer: 'Experimental project, not a certified medical or safety device.',
  },

  common: {
    start: 'Start',
    stop: 'Stop',
    foreground:
      'Keep the screen on and this page open. Monitoring stops when the screen is locked or another app is open.',
    noWakeLock:
      'The screen cannot be kept on automatically here. Turn off auto-lock in the device settings.',
    noIdentity:
      'This browser cannot store the pairing permanently (private window?). You will have to pair again after a reload.',
    slow: 'This is taking longer than usual. Is the other device started? Is only one tab open there? It works most reliably when both devices are on the same Wi-Fi.',
    level: 'Loudness',
  },

  linkErrors: {
    'peer-connect-failed':
      'No direct connection possible. The network is probably blocking it. Connect both devices to the same Wi-Fi.',
    'relay-failed':
      'The public servers that introduce the devices are not reachable. Check the internet connection. The app keeps trying.',
    'decrypt-failed': 'The key does not match. Pair the devices again.',
    'room-full': 'Another device is already connected.',
  },

  baby: {
    ready: 'Place the device near the baby, connect the charger and tap “Start”.',
    starting: 'Starting camera and microphone …',
    waiting: 'Waiting for parent device …',
    connected: 'Parent device connected',
    switchCamera: 'Switch camera',
    dim: 'Dim screen',
    wake: 'Tap to wake',
    showPairing: 'Show QR code',
    hidePairing: 'Hide QR code',
    captureLost: 'Camera or microphone interrupted. Trying again …',
    preview: 'Own camera preview',
  },

  pairing: {
    title: 'Pair the parent device',
    how: 'Scan the code with the camera app of the parent device, or open the link there.',
    warning: 'The link is the key: anyone who has it can watch until a parent device is paired.',
    alreadyPinned:
      'A parent device is already paired. To use another one, reset the pairing on the start page.',
    qrAlt: 'QR code with the pairing link',
    copy: 'Copy link',
    copied: 'Copied',
    copyFailed: 'Copying is not possible. Scan the QR code.',
    share: 'Share link',
  },

  captureErrors: {
    NotAllowedError:
      'No access to camera and microphone. Allow both in the browser settings and try again.',
    NotFoundError: 'No camera or no microphone found.',
    NotReadableError: 'Another app is using the camera or microphone. Close it and try again.',
    OverconstrainedError: 'This camera does not support the requested setting.',
    SecurityError: 'Camera and microphone only work over a secure connection (HTTPS).',
    default: 'The camera or microphone could not be started.',
  },

  parent: {
    needLink:
      'Open this page on the baby device, tap “Baby device” and “Start”. Then scan the QR code with the camera app, or paste the link here.',
    linkLabel: 'Pairing link',
    linkSave: 'Pair',
    linkInvalid: 'This is not a valid pairing link.',
    ready: 'Ready. “Connect” starts picture, sound and alarm.',
    connect: 'Connect',
    connecting: 'Connecting … Monitoring is not active yet.',
    connected: 'Connected. Monitoring is active.',
    lost: 'Connection lost. Reconnecting …',
    lostFor: (duration) => `Interrupted for ${duration} minutes`,
    retry: 'Reconnect now',
    link: (quality, rtt, loss) =>
      [
        { good: 'Good connection', fair: 'Fair connection', poor: 'Poor connection' }[quality],
        rtt !== null && `Delay ${rtt} ms`,
        `Loss ${loss}%`,
      ]
        .filter(Boolean)
        .join(' · '),
    noMic: 'The microphone of the baby device delivers no sound.',
    noCamera: 'The camera of the baby device delivers no picture.',
    enableSound: 'Turn on sound',
    video: 'Live picture from the baby device',
    settings: 'Connection loss alarm',
    lossSeconds: (seconds) => `Alarm after ${seconds} seconds without a signal`,
    qualitySettings: 'Picture quality',
    quality: 'Quality',
    qualities: {
      audio: 'Sound only',
      low: 'Low (320×240, 10 fps)',
      medium: 'Medium (640×480, 15 fps)',
      high: 'High (1280×720, 24 fps)',
    },
    audioOnly: 'Sound only: the picture is turned off.',
    applied: (width, height, frameRate, kbps) =>
      `Baby device sends: ${width}×${height}, ${frameRate} fps${kbps ? `, max. ${kbps} kbit/s` : ''}`,
    applyError: (error) => `The baby device could not apply the setting (${error}).`,
    noiseSettings: 'Noise alarm',
    noiseAlarm: 'Alarm on noise',
    noiseLevel: (level) => `From loudness ${level}`,
    noiseSeconds: (seconds) => `Loud for at least ${number(seconds)} seconds`,
    noiseHint:
      'Watch the loudness meter while the room is quiet, and set the value well above it. After you turn an alarm off, the noise alarm pauses for one minute.',
    testAlarm: 'Test alarm',
  },

  night: {
    title: 'Night lab',
    intro:
      'Test modes for dark rooms. All of them can be combined. Write down your results so they can be compared.',
    enable: 'Turn on',
    titles: {
      camera: 'N1 Camera exposure',
      rate: 'N2 Fewer frames per second',
      view: 'N3 Brighten the picture on this device',
      filter: 'N4 Brighten the picture on the baby device',
      light: 'N5 Red night light',
    },
    hints: {
      camera: 'Shows only what the camera of the baby device offers.',
      rate: 'To be tested: does the camera expose longer with fewer frames per second, and does the picture get brighter?',
      view: 'Brightens the received picture. No extra load for the baby device.',
      filter:
        'Brightens the picture before it is sent, so fewer details get lost in the dark areas.',
      light:
        'Turns the screen of the baby device red. A web page cannot change the screen brightness: set it on the baby device yourself, the app only controls color and strength.',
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
    unsupported: 'not supported by this device',
    waitingForCaps: 'Waiting for details from the baby device …',
    nothingReported: 'The camera reports no values.',
    resetCamera: 'Reset camera',
    rateLabel: 'Frames per second',
    rate: (rate) => (rate === 0 ? 'Same as picture quality' : `${rate} fps`),
    cameraRate: (rate) => `Camera delivers ${rate} fps`,
    split: 'Compare: original on the left, brightened on the right',
    filter: {
      gain: (value) => `Gain ${number(value)}×`,
      gamma: (value) => `Gamma ${number(value)}`,
      contrast: (value) => `Contrast ${number(value)}`,
      average: (value) => (value === 1 ? 'Averaging off' : `Averaging over ${value} frames`),
      grayscale: 'Grayscale',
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
    intensity: (value) => `Strength ${value}%`,
    lightOn: (value) => `Red light ${value}%`,
    lightWaiting: 'Not active yet, or dismissed on the baby device',
    received: (width, height, rate) => `Received: ${width}×${height}, ${rate} fps`,
    viewFailed: 'This device cannot brighten the picture (WebGL 2 is missing).',
  },

  alarm: {
    loss: 'Connection lost!',
    lossHint: 'Look after the baby and check the baby device.',
    noise: 'The baby is loud!',
    noiseHint: 'The loudness limit was exceeded.',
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
