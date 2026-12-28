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
import { t } from '../i18n'
import { LoudnessHistory } from '../loudness'
import { FilteredView } from '../media/night/view'
import type { Quality } from '../media/quality'
import { NoiseDetector } from '../noise'
import { mergePairing, parseLink, type Pairing } from '../pairing'
import type { BabyState } from '../protocol'
import { PartnerLink } from '../room'
import { StatsReader, type LinkQuality } from '../stats'
import { loadPairing, loadSettings, savePairing, saveSettings, type Settings } from '../storage'
import { THEMES } from '../theme'
import { WakeLock } from '../wakelock'
import { Watchdog } from '../watchdog'
import { AlarmOverlay } from './alarm-overlay'
import {
  button,
  choice,
  field,
  linkButton,
  note,
  notice,
  screenName,
  slider,
  toggle,
  topBar,
  tray,
} from './components'
import { darkRoom, limitBrightening } from './dark-room'
import { h, noop } from './dom'
import { floatingPicture, keepPlaying } from './floating'
import { motionWatch } from './motion-watch'
import { nightLab, type NightChange } from './night-lab'
import { readyScreen } from './ready'
import { useTheme } from './theme'
import { soundStrip, stage, stateBlock, type StageMode, type StateView } from './watching'
import { zoomable } from './zoom'

const CHECK_MS = 250
const STATS_MS = 1000

const QUALITIES: readonly Quality[] = ['audio', 'low', 'medium', 'high']

const formatDuration = (ms: number): string => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export const parentScreen = (root: HTMLElement, goHome: () => void): (() => void) => {
  let endSession: () => void = noop

  const showStart = () => {
    endSession()
    endSession = noop
    const pairing = loadPairing('parent')
    if (pairing) showReady(pairing)
    else showLinkForm()
  }

  const showReady = (pairing: Pairing) => {
    const alarm = new AlarmOverlay()
    endSession = () => alarm.close()
    const start = () => {
      endSession()
      endSession = startSession(pairing)
    }
    root.replaceChildren(
      readyScreen(
        {
          place: 'parent',
          title: t.parent.readyTitle,
          text: t.parent.ready,
          goHome,
          actions: [
            button({
              label: t.parent.testAlarm,
              wide: true,
              onClick: () => {
                useLoudPlayback()
                alarm.open('test')
              },
            }),
            button({ label: t.parent.connect, kind: 'go', wide: true, onClick: start }),
          ],
        },
        notice('plain', t.common.foreground).element,
      ),
      alarm.element,
    )
  }

  // Needed for Home Screen apps on iOS: links always open in Safari, which has separate storage.
  const showLinkForm = () => {
    const save = () => {
      const pairing = parseLink(link.input.value)
      if (!pairing) {
        link.setError(t.parent.linkInvalid)
        return
      }
      savePairing('parent', mergePairing(loadPairing('parent'), pairing))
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
          title: t.parent.linkTitle,
          text: t.parent.needLink,
          goHome,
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
    const history = new LoudnessHistory()
    const alarm = new AlarmOverlay((kind) => {
      const now = performance.now()
      if (kind === 'noise') noise.pause(now, ALARM_PAUSE_MS)
      // Whoever goes to a loud baby needs no second alarm for its movement.
      if (kind === 'noise' || kind === 'motion') motion.pause(now, ALARM_PAUSE_MS)
      showState()
    })
    let disposed = false
    let slowTimer = 0
    let stats = new StatsReader()
    /** Time and loudness of the last heartbeat with a working microphone. */
    let lastBeat: number | null = null
    let level = 0
    let micOk = true
    let cameraOk = true
    /** Start of the current outage. Stays null until the monitoring was active once. */
    let lostSince: number | null = null
    let soundBlocked = false

    const state = stateBlock()
    const linkProblem = notice('lost')
    const slow = notice('wait')
    const cameraProblem = notice('wait')
    const viewProblem = notice('wait')
    const wakeNotice = notice('wait')
    const identityNotice = notice('wait')

    const video = h('video', {
      autoplay: true,
      playsInline: true,
      ariaLabel: t.parent.video,
      // Playing a silent stream inside the tap allows this element to play sound later on.
      srcObject: context.createMediaStreamDestination().stream,
    })
    const view = new FilteredView(video, () => viewProblem.set(t.dark.viewFailed))
    const picture = zoomable(stage(video, view.canvas), video)
    const floating = floatingPicture(video, view.canvas)
    picture.actions.prepend(...floating.controls)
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
      visible: () => alarmTray.element.open,
      // A running alarm is not replaced. Loss and noise matter more.
      onMotion: (share) => {
        if (!alarm.active) alarm.open('motion', t.alarm.motionHint(share))
      },
    })
    const showPause = (now: number): string | null => {
      const noisePause = settings.noiseAlarm ? noise.pausedFor(now) : 0
      const watching = settings.motionAlarm && !motion.problem(now)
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

    const strip = soundStrip({
      ...NOISE_LEVEL,
      label: t.parent.sounds,
      limitLabel: t.parent.limit,
      from: t.parent.from,
      to: t.parent.to,
      limit: settings.noiseLevel,
      onLimit: (noiseLevel) => {
        noise.threshold = noiseLevel
        change({ noiseLevel })
        showAlarmValue()
        showState()
      },
    })

    const describe = (now: number): StateView => {
      if (link.connected && !micOk) {
        return { state: 'lost', word: t.parent.lost, detail: t.parent.noMic }
      }
      if (lostSince !== null) {
        const detail = t.parent.lostFor(formatDuration(Date.now() - lostSince))
        return { state: 'lost', word: t.parent.lost, detail, action: retry }
      }
      if (lastBeat === null) {
        return { state: 'wait', word: t.parent.connecting, detail: t.parent.notActive }
      }
      const age = now - lastBeat
      const lastSignal = t.parent.lastSignal(Math.max(1, Math.round(age / 1000)))
      // Not an alarm yet, but no reason to claim that all is quiet either.
      if (age > FRESH_MS) return { state: 'wait', word: t.parent.late, detail: lastSignal }
      if (soundBlocked) {
        const { muted, mutedDetail } = t.parent
        return { state: 'wait', word: muted, detail: mutedDetail, action: enableSound }
      }
      const loud = level >= noise.threshold
      const details = [
        loud ? t.parent.loudDetail(level, noise.threshold) : lastSignal,
        settings.motionAlarm && motion.problem(now) && t.motion.inactive,
        showPause(now),
      ]
      return {
        state: loud ? 'loud' : 'watch',
        word: loud ? t.parent.loud : t.parent.quiet,
        detail: details.filter(Boolean).join(' '),
      }
    }

    const showPicture = (mode: StageMode, text: string) => {
      picture.set(mode, text)
      floating.update(mode, text)
    }
    const showState = () => {
      const now = performance.now()
      state.set(describe(now))
      const fresh = link.connected && lastBeat !== null && now - lastBeat <= FRESH_MS
      const micOnly = link.connected && !micOk
      // Without a signal the strip gives way to the action that helps.
      strip.element.hidden = lastBeat === null || lostSince !== null
      if (lastBeat === null && lostSince === null && !micOnly) {
        showPicture('waiting', t.common.noPictureYet)
      } else if (!fresh && !micOnly) showPicture('stale', t.common.noPicture)
      else if (settings.quality === 'audio') showPicture('audio', t.common.audioOnly)
      else if (cameraOk) showPicture('live', t.parent.live)
      else showPicture('stale', t.common.noPicture)
    }
    const showSounds = () => strip.set(history.values(performance.now()), t.parent.soundNow(level))

    const waitForPartner = () => {
      cameraProblem.set(null)
      clearTimeout(slowTimer)
      slowTimer = window.setTimeout(() => slow.set(t.common.slow), SLOW_CONNECT_MS)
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
      linkProblem.set(null)
      slow.set(null)
      lostSince = null
      alarm.markRecovered()
    }

    const link = new PartnerLink('parent', pairing, {
      onConnected: () => {
        link.send({ type: 'setQuality', quality: settings.quality })
        link.send({ type: 'setNight', night: settings.night })
        link.send({ type: 'setLight', light: settings.light })
      },
      onDisconnected: () => {
        if (disposed) return
        micOk = true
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
        cameraProblem.set(message.mic && !message.camera ? t.parent.noCamera : null)
        // A connection without sound protects nobody, so it does not count as a sign of life.
        if (!message.mic) {
          showState()
          return
        }
        const now = performance.now()
        if (!watchdog.armed) showConnected()
        watchdog.beat(now)
        lastBeat = now
        level = message.level
        history.push(level, now)
        showSounds()
        showState()
        state.beat()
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
      onPinned: (pinned) => savePairing('parent', pinned),
      onTemporaryIdentity: () => identityNotice.set(t.common.noIdentity),
      onError: (code) => {
        const text = t.linkErrors[code]
        if (text && !link.connected) linkProblem.set(text)
      },
    })

    const changeLabels = { openLabel: t.common.change, closeLabel: t.common.done }

    const alarmTray = tray(
      { title: t.parent.alarm, ...changeLabels },
      toggle({
        label: t.parent.noiseAlarm,
        hint: t.parent.noiseHint,
        checked: settings.noiseAlarm,
        onChange: (noiseAlarm) => {
          change({ noiseAlarm })
          showAlarmValue()
        },
      }),
      slider({
        ...NOISE_SECONDS,
        label: t.parent.noiseSeconds,
        value: settings.noiseSeconds,
        format: t.parent.seconds,
        onInput: (noiseSeconds) => {
          noise.minDurationMs = noiseSeconds * 1000
          change({ noiseSeconds })
        },
      }),
      ...motion.elements,
      note(t.parent.pauseHint).element,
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
      button({ label: t.parent.testAlarm, onClick: () => alarm.open('test') }),
    )
    const showAlarmValue = () => {
      const { noiseAlarm, noiseLevel, motionAlarm, lossSeconds } = settings
      const inactive = motion.problem(performance.now()) !== null
      const motionState = !motionAlarm ? 'off' : inactive ? 'inactive' : 'on'
      const limit = noiseAlarm ? noiseLevel : null
      alarmTray.setValue(t.parent.alarmValue(limit, motionState, lossSeconds))
    }

    const applyProblem = notice('wait')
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
    )
    const showPictureValue = () => {
      const { label, frameRate } = t.parent.qualities[settings.quality]
      pictureTray.setValue(t.parent.pictureValue(label, frameRate))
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
    }, CHECK_MS)

    const statsTimer = window.setInterval(() => {
      showSounds()
      const { connection } = link
      if (!connection) {
        stats = new StatsReader()
        linkQuality = null
        lab.setReceived(null)
        motion.setReceived(null)
        linkValues.set(null)
        showTechValue()
        return
      }
      void connection.getStats().then(
        (report) => {
          const { video: received, rtt, loss, quality } = stats.read(report.values())
          linkQuality = quality
          lab.setReceived(received)
          motion.setReceived(received)
          linkValues.set(t.parent.link(rtt, loss))
          showTechValue()
        },
        () => undefined,
      )
    }, STATS_MS)

    const wakeLock = new WakeLock((active) => wakeNotice.set(active ? null : t.common.noWakeLock))
    wakeLock.start()

    root.replaceChildren(
      h(
        'div',
        { className: 'ob-screen ob-running' },
        topBar(
          screenName(t.places.parent, true),
          linkButton(t.common.stop, showStart, t.parent.stopLong),
        ),
        h(
          'div',
          { className: 'ob-pile ob-watch ob-bottom' },
          h(
            'div',
            { className: 'ob-pile ob-watch-state' },
            state.element,
            linkProblem.element,
            slow.element,
            cameraProblem.element,
            viewProblem.element,
            ...floating.notices,
            wakeNotice.element,
            identityNotice.element,
          ),
          h('div', { className: 'ob-pile ob-watch-picture' }, picture.element, strip.element),
          h(
            'div',
            { className: 'ob-pile ob-watch-rest' },
            alarmTray.element,
            pictureTray.element,
            dark.element,
            displayTray.element,
            techTray.element,
          ),
        ),
      ),
      alarm.element,
    )
    showAlarmValue()
    showPictureValue()
    showTechValue()
    showView()
    play()
    waitForPartner()
    link.start()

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
