/** Every string the user can see. Add a language by adding an object of the same shape. */
const de = {
  /** For date and time formatting. */
  locale: 'de',
  appName: 'Babyphone',
  back: 'Zurück',

  home: {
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
    noiseSeconds: (seconds: number) =>
      `Mindestens ${seconds.toLocaleString('de')} Sekunden lang laut`,
    noiseHint:
      'Beobachte die Lautstärke-Anzeige bei ruhigem Zimmer und stell den Wert deutlich darüber ein. Nach dem Ausschalten pausiert der Geräuschalarm eine Minute.',
    testAlarm: 'Alarm testen',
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

export const t = de
