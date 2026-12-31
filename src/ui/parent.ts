import { unlockAlarm } from '../alarm'
import { resumeAudio, unlockAudio, useLoudPlayback } from '../audio'
import {
  ALARM_PAUSE_MS,
  FRESH_MS,
  LOSS_SECONDS,
  NOISE_LEVEL,
  NOISE_SECONDS,
  SLOW_CONNECT_MS,
} from '../config'
import { PeakHistory } from '../history'
import { isSameLink, MAX_NAME, type Connection } from '../connections'
import { t } from '../i18n'
import { liveStatus, stageMode, type PictureState, type Signals, type StageMode } from '../live'
import { factAge, LastSeen } from '../last-seen'
import { FilteredView } from '../media/night/view'
import type { Quality } from '../media/quality'
import { NoiseDetector } from '../noise'
import { parseLink, type Pairing } from '../pairing'
import { FRAMES_MS, PictureClock } from '../picture'
import type { BabyState } from '../protocol'
import { PartnerLink } from '../room'
import { decodedFrames, StatsReader, type LinkQuality } from '../stats'
import {
  changeConnection,
  forgetConnection,
  loadConnections,
  loadNewLink,
  loadSettings,
  rememberConnection,
  saveNewLink,
  saveSettings,
  type Settings,
} from '../storage'
import { hidesTailnet, prepareTailnet } from '../tailnet'
import { THEMES } from '../theme'
import { WakeLock } from '../wakelock'
import { Watchdog } from '../watchdog'
import { nextTurn, turnSize } from '../zoom'
import { AlarmOverlay } from './alarm-overlay'
import { button, choice, field, note, notice, slider, toggle, tray } from './components'
import { connectionList, nameOf } from './connection-list'
import { darkRoom, limitBrightening } from './dark-room'
import { h, noop } from './dom'
import { floatingPicture, keepPlaying } from './floating'
import { limitStrip } from './limit-strip'
import { motionWatch } from './motion-watch'
import { nightLab, type NightChange } from './night-lab'
import { readyScreen } from './ready'
import { useTheme } from './theme'
import { clockTime, duration } from './time'
import { watchScreen } from './watch-screen'
import { lastSeen, liveTag, stage, type Fact, type LiveView } from './watching'
import { zoomable } from './zoom'

const CHECK_MS = 250
/** How often the time of a running connection is stored. */
const TOUCH_MS = 60_000

const QUALITIES: readonly Quality[] = ['audio', 'low', 'medium', 'high']

export const parentScreen = (root: HTMLElement, goHome: () => void): (() => void) => {
  let endSession: () => void = noop

  const showStart = () => {
    endSession()
    endSession = noop
    const newLink = loadNewLink()
    const connections = loadConnections()
    if (newLink || connections.length > 0) showReady(newLink, connections)
    else showLinkForm(null)
  }

  const showReady = (newLink: Pairing | null, connections: readonly Connection[]) => {
    const alarmSlot = h('div')
    const alarm = new AlarmOverlay({
      full: true,
      show: (view) => alarmSlot.replaceChildren(...(view ? [view.element] : [])),
    })
    endSession = () => alarm.close()
    root.replaceChildren(
      readyScreen({
        place: 'parent',
        title: t.parent.readyTitle,
        text: t.parent.ready,
        goHome,
        list: connectionList({
          newLink,
          connections,
          onConnect: (pairing) => {
            endSession()
            endSession = startSession(pairing)
          },
          onEdit: showEditForm,
          onRemove: (pairing) => {
            forgetConnection(pairing)
            showStart()
          },
        }),
        actions: [
          notice('plain', t.common.foreground).element,
          button({
            label: t.connections.pair,
            wide: true,
            onClick: () => showLinkForm(t.connections.pair),
          }),
          button({
            label: t.parent.testAlarm,
            wide: true,
            onClick: () => {
              useLoudPlayback()
              alarm.open('test')
            },
          }),
        ],
      }),
      alarmSlot,
    )
  }

  const showEditForm = (connection: Connection) => {
    const save = () => {
      changeConnection(connection, { name: name.input.value })
      showStart()
    }
    const name = field({
      label: t.connections.name,
      type: 'text',
      placeholder: nameOf({ ...connection, name: null }),
      onEnter: save,
    })
    name.input.value = connection.name ?? ''
    name.input.maxLength = MAX_NAME
    root.replaceChildren(
      readyScreen(
        {
          place: 'parent',
          title: t.connections.editTitle,
          text: t.connections.editText,
          goHome: showStart,
          actions: [
            button({
              label: t.connections.remove,
              kind: 'danger',
              wide: true,
              onClick: () => {
                forgetConnection(connection)
                showStart()
              },
            }),
            button({ label: t.connections.save, kind: 'go', wide: true, onClick: save }),
          ],
        },
        name.element,
      ),
    )
  }

  // Needed for Home Screen apps on iOS: links always open in Safari, which has separate storage.
  /** `title` is set if there are other connections to go back to. */
  const showLinkForm = (title: string | null) => {
    const save = () => {
      const pairing = parseLink(link.input.value)
      if (!pairing) {
        link.setError(t.parent.linkInvalid)
        return
      }
      saveNewLink(pairing)
      showStart()
    }
    const link = field({
      label: t.parent.linkLabel,
      type: 'url',
      placeholder: t.parent.linkPlaceholder,
      onEnter: save,
    })
    root.replaceChildren(
      readyScreen(
        {
          place: 'parent',
          title: title ?? t.parent.linkTitle,
          text: t.parent.needLink,
          goHome: title ? showStart : goHome,
          actions: [button({ label: t.parent.linkSave, kind: 'go', wide: true, onClick: save })],
        },
        link.element,
      ),
    )
  }

  /** Must run inside a tap: browsers only allow sound that a tap has unlocked. */
  const startSession = (pairing: Pairing): (() => void) => {
    useLoudPlayback()
    const context = unlockAudio()
    unlockAlarm()
    saveSettings({ place: 'parent' })
    const settings = loadSettings()
    limitBrightening(settings)
    const change = (update: Partial<Settings>) => {
      Object.assign(settings, update)
      saveSettings(update)
    }
    useTheme(settings.theme)

    const watchdog = new Watchdog(settings.lossSeconds * 1000)
    const noise = new NoiseDetector(settings.noiseLevel, settings.noiseSeconds * 1000)
    const history = new PeakHistory()
    const alarm = new AlarmOverlay(
      {
        full: false,
        show: (view) => {
          if (disposed) return
          screen.setAlarm(view)
          picture.lock(view !== null)
          showState()
        },
        home: () => {
          if (!disposed) screen.focus()
        },
      },
      (kind) => {
        const now = performance.now()
        if (kind === 'noise') noise.pause(now, ALARM_PAUSE_MS)
        // Whoever goes to a loud baby needs no second alarm for its movement.
        if (kind === 'noise' || kind === 'motion') motion.pause(now, ALARM_PAUSE_MS)
        showState()
      },
    )
    let disposed = false
    let slowTimer = 0
    let stats = new StatsReader()
    /** Time and loudness of the last heartbeat with a working microphone. */
    let lastBeat: number | null = null
    /** When the current connection came up. */
    let connectedAt = 0
    let level = 0
    let micOk = true
    let cameraOk = true
    /** Start of the current outage. Stays null until the monitoring was active once. */
    let lostSince: number | null = null
    let soundBlocked = false

    const clock = new PictureClock()
    /** Time of day of the last live picture. */
    let pictureAt: number | null = null
    /** The first heartbeat, on the clock and for measuring. Nothing was measured before. */
    let start: { clock: number; now: number } | null = null
    const lastSound = new LastSeen()
    let linkProblem: string | null = null
    let slow = false

    const live = liveTag()
    const micProblem = notice('lost')
    const facts = lastSeen()
    const viewProblem = notice('wait')
    const wakeNotice = notice('wait')
    const identityNotice = notice('wait')
    const tailscaleNotice = notice('wait')

    const video = h('video', {
      autoplay: true,
      playsInline: true,
      // Playing a silent stream inside the tap allows this element to play sound later on.
      srcObject: context.createMediaStreamDestination().stream,
    })
    const view = new FilteredView(video, () => viewProblem.set(t.dark.viewFailed))
    const picture = zoomable(stage(video, view.canvas), video)
    const floating = floatingPicture(video, view.canvas)
    let turn = loadConnections().find((entry) => isSameLink(entry, pairing))?.turn ?? 0
    const showTurn = () => {
      picture.turn(turn)
      floating.setTurned(turn !== 0)
      showRatio()
    }
    const showRatio = () => {
      const { videoWidth: width, videoHeight: height } = video
      if (width === 0) return
      const size = turnSize({ width, height }, turn)
      screen.setRatio(size.height / size.width)
    }
    const showView = () => {
      if (settings.quality === 'audio') view.stop()
      else view.set(settings.view)
      if (!settings.view.on) viewProblem.set(null)
    }

    const motion = motionWatch({
      video,
      settings,
      change: (update) => {
        change(update)
        showAlarmValue()
      },
      mode: () => picture.element.dataset.mode as StageMode,
      arriving: (now) => clock.moving(now),
      startedAt: () => start?.now ?? null,
      // A running alarm is not replaced. Loss and noise matter more.
      onMotion: (share) => {
        if (!alarm.active) alarm.open('motion', t.alarm.motionHint(share, settings.motionLevel))
      },
    })
    const showPause = (now: number): string | null => {
      const noisePause = settings.noiseAlarm ? noise.pausedFor(now) : 0
      const watching = settings.motionAlarm && !motion.problem()
      const motionPause = watching ? motion.pausedFor(now) : 0
      const seconds = Math.ceil(Math.max(noisePause, motionPause) / 1000)
      if (seconds === 0) return null
      const which = noisePause === 0 ? 'motion' : motionPause === 0 ? 'noise' : 'both'
      return t.parent.paused(which, seconds)
    }

    const retry = button({ label: t.parent.retry, onClick: () => link.reconnect() })
    const enableSound = button({ label: t.parent.enableSound, onClick: () => play() })
    const play = () => {
      resumeAudio()
      void video.play().then(
        () => {
          soundBlocked = false
          showState()
        },
        (error: unknown) => {
          // AbortError only means that a new stream replaced the old one.
          if (error instanceof DOMException && error.name === 'NotAllowedError') {
            soundBlocked = true
            showState()
          }
        },
      )
    }

    keepPlaying(video, play)

    const strip = limitStrip({
      ...NOISE_LEVEL,
      kind: 'loud',
      label: t.parent.sounds,
      limitLabel: t.strip.limit,
      top: 100,
      limit: settings.noiseLevel,
      format: String,
      read: () => {
        const now = performance.now()
        const values = history.values(start?.now ?? now, now)
        const current = values.at(-1) ?? null
        return { values, now: current === null ? t.facts.unmeasured : t.parent.soundNow(current) }
      },
      rule: () => ({
        seconds: noise.minDurationMs / 1000,
        rest: 0,
        pause: ALARM_PAUSE_MS / 1000,
      }),
      from: t.strip.from,
      to: t.strip.to,
      verdict: t.strip.verdict,
      empty: t.strip.empty,
      onLimit: (noiseLevel) => {
        noise.threshold = noiseLevel
        change({ noiseLevel })
        showAlarmValue()
        showState()
      },
    })

    const pictureState = (now: number): PictureState => {
      if (settings.quality === 'audio') return 'off'
      if (!cameraOk) return 'missing'
      if (clock.fresh(now)) return 'live'
      return now - connectedAt <= FRESH_MS ? 'pending' : 'missing'
    }
    const readSignals = (now: number): Signals => ({
      connected: link.connected,
      micOk,
      lostMs: lostSince === null ? null : Date.now() - lostSince,
      beatMs: lastBeat === null ? null : now - lastBeat,
      soundBlocked,
      picture: pictureState(now),
    })
    const describe = (signals: Signals): LiveView => {
      const status = liveStatus(signals)
      const word = t.live[status.kind]
      if (status.kind === 'live') return { state: 'watch', word }
      if (status.kind === 'noSound') return { state: 'lost', word }
      if (status.kind === 'lost') return { state: 'lost', word, detail: duration(status.ms) }
      if (status.kind !== 'late') return { state: 'wait', word }
      return { state: 'wait', word, detail: t.live.seconds(Math.round(status.ms / 1000)) }
    }

    const showPicture = (signals: Signals) => {
      const mode = stageMode(signals)
      const text = {
        live: '',
        waiting: t.common.noPictureYet,
        stale: t.common.noPicture,
        audio: t.common.audioOnly,
      }[mode]
      if (mode === 'live') pictureAt = Date.now() - clock.age(performance.now())
      const cameraFails = link.connected && !cameraOk
      picture.set(mode, text, {
        details:
          mode === 'waiting' || mode === 'stale'
            ? [
                pictureAt === null ? null : t.parent.lastPicture(clockTime(pictureAt)),
                cameraFails ? t.parent.noCamera : null,
                linkProblem,
                slow ? t.common.slow : null,
                slow ? t.connections.deleted : null,
              ]
            : [],
        // During an alarm there is only one button.
        action: mode === 'stale' && lostSince !== null && !alarm.active ? retry : null,
      })
      floating.update(mode, text)
    }
    const showState = () => {
      const now = performance.now()
      const signals = readSignals(now)
      live.set(describe(signals))
      showPicture(signals)
      const inactive = lastBeat !== null && settings.motionAlarm && motion.problem() !== null
      const paused = [inactive && t.motion.inactive, showPause(now)].filter(Boolean).join(' ')
      facts.set(readFacts(now), paused || null, soundBlocked ? enableSound : null)
      screen.setHints(hints.filter(({ hidden }) => !hidden).length)
    }
    const describeFact = (
      kind: 'loud' | 'motion',
      { measured, at, current }: { measured: boolean; at: number | null; current: boolean },
      now: number,
    ): Fact => {
      const text = t.facts[kind]
      const { label } = text
      if (measured && current) return { kind, label, value: t.facts.now, age: 'now' }
      if (at !== null) {
        return { kind, label, value: t.facts.ago((now - at) / 1000), age: factAge(now - at) }
      }
      // Something is missing here, so it must not fade.
      if (!measured) return { kind, label, value: t.facts.unmeasured, age: 'recent' }
      const since = clockTime(start?.clock ?? Date.now())
      return { kind, label: text.none, value: t.facts.since(since), age: 'none' }
    }
    const readFacts = (now: number): Fact[] => {
      if (lastBeat === null) return []
      const limit = noise.threshold
      const sound = {
        measured: link.connected && micOk && now - lastBeat <= FRESH_MS,
        at: lastSound.at(limit),
        current: lastSound.current(limit, now),
      }
      const problem = motion.problem()
      // An old movement says nothing where none can be seen any more.
      const blind = problem === 'audio' || problem === 'failed'
      const movement = {
        measured: problem === null,
        at: blind ? null : motion.lastAt(),
        current: motion.moving(now),
      }
      return [describeFact('loud', sound, now), describeFact('motion', movement, now)]
    }

    const waitForPartner = () => {
      clearTimeout(slowTimer)
      slowTimer = window.setTimeout(() => {
        slow = true
        showState()
      }, SLOW_CONNECT_MS)
      showState()
    }

    const raiseLoss = () => {
      if (link.connected && !micOk) {
        alarm.open('loss', t.parent.noMic)
        showState()
        return
      }
      lostSince ??= Date.now()
      waitForPartner()
      alarm.open('loss')
    }

    const showConnected = () => {
      clearTimeout(slowTimer)
      linkProblem = null
      slow = false
      lostSince = null
      alarm.markRecovered()
    }

    /** A connection that was removed on another page does not come back. */
    let touchedAt = 0
    const touch = () => {
      touchedAt = performance.now()
      changeConnection(pairing, { lastAt: Date.now() })
    }

    const link = new PartnerLink('parent', pairing, {
      onConnected: () => {
        connectedAt = performance.now()
        touch()
        link.send({ type: 'setQuality', quality: settings.quality })
        link.send({ type: 'setNight', night: settings.night })
        link.send({ type: 'setLight', light: settings.light })
      },
      onDisconnected: () => {
        if (disposed) return
        micOk = true
        micProblem.set(null)
        if (lastBeat !== null) lostSince ??= Date.now()
        if (watchdog.trip()) raiseLoss()
        else waitForPartner()
      },
      onMessage: (message) => {
        if (message.type === 'caps') lab.setCaps(message.caps)
        if (message.type === 'state') {
          lab.setState(message.state)
          dark.setState(message.state)
          showApplied(message.state)
        }
        if (message.type !== 'hb') return
        micOk = message.mic
        cameraOk = message.camera
        micProblem.set(message.mic ? null : t.parent.noMic)
        // A connection without sound protects nobody, so it does not count as a sign of life.
        if (!message.mic) {
          showState()
          return
        }
        const now = performance.now()
        if (!watchdog.armed) showConnected()
        watchdog.beat(now)
        lastBeat = now
        start ??= { clock: Date.now(), now }
        level = message.level
        lastSound.push(level, now)
        history.push(level, now)
        showState()
        live.beat()
        const loud = noise.push(level, now)
        // Noise matters more than motion and less than loss. Any other running alarm is not replaced.
        if (loud && settings.noiseAlarm && (!alarm.active || alarm.active === 'motion')) {
          alarm.open('noise', t.alarm.noiseHint(level, noise.threshold))
        }
      },
      onStream: (stream) => {
        video.srcObject = stream
        play()
      },
      onPinned: rememberConnection,
      onTemporaryIdentity: () => identityNotice.set(t.common.noIdentity),
      onError: (code) => {
        if (!link.connected) linkProblem = t.linkErrors[code] ?? linkProblem
      },
    })

    const changeLabels = { openLabel: t.common.change, closeLabel: t.common.done }

    const noiseTray = tray(
      { title: t.parent.noiseTitle, ...changeLabels },
      toggle({
        label: t.parent.noiseAlarm,
        hint: t.parent.noiseHint,
        checked: settings.noiseAlarm,
        onChange: (noiseAlarm) => {
          change({ noiseAlarm })
          showAlarmValue()
        },
      }),
      strip.element,
      slider({
        ...NOISE_SECONDS,
        label: t.parent.noiseSeconds,
        value: settings.noiseSeconds,
        format: t.parent.seconds,
        onInput: (noiseSeconds) => {
          noise.minDurationMs = noiseSeconds * 1000
          change({ noiseSeconds })
          strip.refresh()
        },
      }),
      note(t.parent.pauseHint).element,
    )
    const motionTray = tray({ title: t.motion.title, ...changeLabels }, ...motion.elements)
    const lossTray = tray(
      { title: t.parent.lossTitle, ...changeLabels },
      slider({
        ...LOSS_SECONDS,
        label: t.parent.lossSeconds,
        value: settings.lossSeconds,
        format: t.parent.seconds,
        onInput: (lossSeconds) => {
          watchdog.timeoutMs = lossSeconds * 1000
          change({ lossSeconds })
          showAlarmValue()
        },
      }),
    )
    const showAlarmValue = () => {
      const { noiseAlarm, noiseLevel, motionAlarm, motionLevel, lossSeconds } = settings
      noiseTray.setValue(noiseAlarm ? t.parent.noiseValue(noiseLevel) : t.dark.off)
      const active = motion.problem() === null
      motionTray.setValue(motionAlarm ? t.motion.trayValue(motionLevel, active) : t.dark.off)
      lossTray.setValue(t.parent.lossValue(lossSeconds))
    }

    const applyProblem = notice('wait')
    const turnButton = button({
      label: t.parent.turn,
      onClick: () => {
        turn = nextTurn(turn)
        changeConnection(pairing, { turn })
        showTurn()
        showPictureValue()
      },
    })
    const pictureTray = tray(
      { title: t.parent.picture, ...changeLabels },
      choice({
        label: t.parent.quality,
        options: QUALITIES.map((value) => {
          const { label, frameRate } = t.parent.qualities[value]
          return { value, label, ...(frameRate > 0 && { hint: t.parent.frameRate(frameRate) }) }
        }),
        value: settings.quality,
        onChange: (quality) => {
          change({ quality })
          showPictureValue()
          showView()
          showState()
          link.send({ type: 'setQuality', quality })
        },
      }),
      applyProblem.element,
      turnButton,
      ...floating.controls,
    )
    const showPictureValue = () => {
      const { label, frameRate } = t.parent.qualities[settings.quality]
      const audio = settings.quality === 'audio'
      const value = t.parent.pictureValue(label, frameRate)
      pictureTray.setValue(turn === 0 || audio ? value : `${value}, ${t.parent.turned(turn)}`)
      turnButton.hidden = audio
    }

    const changeNight = (update: NightChange) => {
      change(update)
      if (update.view) showView()
      if (update.night || update.light) motion.reset()
      if (update.night) link.send({ type: 'setNight', night: update.night })
      if (update.light) link.send({ type: 'setLight', light: update.light })
      dark.refresh()
      lab.refresh()
      showTechValue()
    }
    const lab = nightLab(settings, changeNight)
    const dark = darkRoom(settings, changeNight)

    const displayTray = tray(
      { title: t.parent.display, ...changeLabels },
      choice({
        label: t.parent.theme,
        options: THEMES.map((value) => ({ value, label: t.parent.themes[value] })),
        value: settings.theme,
        onChange: (theme) => {
          change({ theme })
          useTheme(theme)
          displayTray.setValue(t.parent.themes[theme])
        },
      }),
      note(t.parent.themeHint).element,
    )
    displayTray.setValue(t.parent.themes[settings.theme])

    const linkValues = note()
    const applied = note()
    let linkQuality: LinkQuality | null = null
    const techTray = tray(
      { title: t.parent.tech, openLabel: t.common.show, closeLabel: t.common.hide },
      linkValues.element,
      applied.element,
      ...lab.elements,
    )
    const showTechValue = () =>
      techTray.setValue(t.parent.techValue(linkQuality, lab.activeNames()))
    const showApplied = ({ quality, width, height, frameRate, maxBitrate, error }: BabyState) => {
      applyProblem.set(error ? t.parent.applyError(error) : null)
      applied.set(
        quality === 'audio'
          ? t.parent.appliedAudio
          : t.parent.applied(width, height, frameRate, Math.round(maxBitrate / 1000)),
      )
    }

    const checker = window.setInterval(() => {
      if (watchdog.expired(performance.now())) raiseLoss()
      else showState()
      showAlarmValue()
      if (link.connected && performance.now() - touchedAt > TOUCH_MS) touch()
    }, CHECK_MS)

    let ticks = 0
    const statsTimer = window.setInterval(() => {
      const full = ++ticks % 2 === 0
      if (full) strip.refresh()
      const { connection } = link
      if (!connection) {
        stats = new StatsReader()
        linkQuality = null
        lab.setReceived(null)
        clock.push(null, performance.now())
        linkValues.set(null)
        showTechValue()
        return
      }
      void connection.getStats().then(
        (report) => {
          clock.push(decodedFrames(report.values()), performance.now())
          if (!full) return
          const { video: received, rtt, loss, quality } = stats.read(report.values())
          linkQuality = quality
          lab.setReceived(received)
          linkValues.set(t.parent.link(rtt, loss))
          showTechValue()
        },
        () => undefined,
      )
    }, FRAMES_MS)

    const wakeLock = new WakeLock((active) => wakeNotice.set(active ? null : t.common.noWakeLock))
    wakeLock.start()

    const hints = [
      micProblem.element,
      viewProblem.element,
      ...floating.notices,
      wakeNotice.element,
      identityNotice.element,
      tailscaleNotice.element,
    ]
    const screen = watchScreen({
      stage: picture.element,
      live: live.element,
      facts: facts.element,
      settings: [
        h(
          'div',
          { className: 'ob-pile' },
          ...hints,
          noiseTray.element,
          motionTray.element,
          lossTray.element,
          pictureTray.element,
          dark.element,
          displayTray.element,
          techTray.element,
          h(
            'div',
            { className: 'ob-block ob-buttons' },
            button({ label: t.parent.testAlarm, wide: true, onClick: () => alarm.open('test') }),
            button({ label: t.parent.stopLong, wide: true, onClick: showStart }),
          ),
        ),
      ],
    })
    // The baby device was turned, or it has another camera.
    video.addEventListener('resize', showRatio)

    root.replaceChildren(h('h1', { className: 'ob-spoken' }, t.places.parent), screen.element)
    showTurn()
    showAlarmValue()
    showPictureValue()
    showTechValue()
    showView()
    play()
    waitForPartner()
    const startLink = async () => {
      if (settings.tailscale && hidesTailnet()) {
        const address = await prepareTailnet(false)
        if (disposed) return
        tailscaleNotice.set(address ? null : t.tailscale.missing)
      }
      link.start()
    }
    void startLink()

    return () => {
      disposed = true
      clearInterval(checker)
      clearInterval(statsTimer)
      floating.stop()
      view.stop()
      motion.stop()
      clearTimeout(slowTimer)
      link.stop()
      alarm.close()
      wakeLock.stop()
      video.srcObject = null
    }
  }

  showStart()
  return () => endSession()
}
