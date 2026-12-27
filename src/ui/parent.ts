import { resumeAudio, unlockAudio, useLoudPlayback } from '../audio'
import {
  LOSS_SECONDS,
  NOISE_LEVEL,
  NOISE_PAUSE_MS,
  NOISE_SECONDS,
  SLOW_CONNECT_MS,
} from '../config'
import { t } from '../i18n'
import { FilteredView } from '../media/night/view'
import { NoiseDetector } from '../noise'
import { mergePairing, parseLink, type Pairing } from '../pairing'
import { PartnerLink } from '../room'
import { StatsReader } from '../stats'
import { loadPairing, loadSettings, savePairing, saveSettings, type Settings } from '../storage'
import { WakeLock } from '../wakelock'
import { Watchdog } from '../watchdog'
import { AlarmOverlay } from './alarm-overlay'
import {
  button,
  disclosure,
  h,
  levelMeter,
  noop,
  notice,
  select,
  slider,
  toggle,
} from './components'
import { nightLab } from './night-lab'

const CHECK_MS = 250
const STATS_MS = 1000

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
    root.replaceChildren(
      button(t.back, goHome, 'link'),
      h('h1', {}, t.home.parent),
      ...(pairing ? connectView(pairing) : [linkForm()]),
      h('p', { className: 'hint' }, t.common.foreground),
    )
  }

  const connectView = (pairing: Pairing): HTMLElement[] => [
    h('p', {}, t.parent.ready),
    button(t.parent.connect, () => (endSession = startSession(pairing)), 'primary'),
  ]

  // Needed for Home Screen apps on iOS: links always open in Safari, which has separate storage.
  const linkForm = (): HTMLElement => {
    const problem = notice('error')
    const input = h('input', { type: 'url', autocomplete: 'off', spellcheck: false })
    const save = () => {
      const pairing = parseLink(input.value)
      if (!pairing) {
        problem.set(t.parent.linkInvalid)
        return
      }
      savePairing('parent', mergePairing(loadPairing('parent'), pairing))
      showStart()
    }
    input.onkeydown = ({ key }) => {
      if (key === 'Enter') save()
    }
    return h(
      'div',
      {},
      h('p', {}, t.parent.needLink),
      h('label', { className: 'field' }, t.parent.linkLabel, input),
      problem.element,
      button(t.parent.linkSave, save, 'primary'),
    )
  }

  /** Must run inside a tap: browsers only allow sound that a tap has unlocked. */
  const startSession = (pairing: Pairing): (() => void) => {
    useLoudPlayback()
    const context = unlockAudio()
    const settings = loadSettings()
    const change = (update: Partial<Settings>) => {
      Object.assign(settings, update)
      saveSettings(update)
    }
    const watchdog = new Watchdog(settings.lossSeconds * 1000)
    const noise = new NoiseDetector(settings.noiseLevel, settings.noiseSeconds * 1000)
    const alarm = new AlarmOverlay((kind) => {
      if (kind === 'noise') noise.pause(performance.now(), NOISE_PAUSE_MS)
    })
    const status = notice('status')
    const problem = notice('error')
    const deviceProblem = notice('warning')
    const wakeNotice = notice('warning')
    const identityNotice = notice('warning')
    const level = levelMeter(t.common.level)
    level.setThreshold(settings.noiseLevel)
    let disposed = false
    let micOk = true
    let slowTimer = 0
    let lostSince: number | null = null
    let stats = new StatsReader()

    const video = h('video', {
      className: 'live stale',
      autoplay: true,
      playsInline: true,
      ariaLabel: t.parent.video,
      // Playing a silent stream inside the tap allows this element to play sound later on.
      srcObject: context.createMediaStreamDestination().stream,
    })
    const view = new FilteredView(video, () => problem.set(t.night.viewFailed))
    const lab = nightLab(settings, (update) => {
      change(update)
      if (update.view) view.set(update.view)
      if (update.night) link.send({ type: 'setNight', night: update.night })
      if (update.light) link.send({ type: 'setLight', light: update.light })
    })
    const placeholder = h('p', { className: 'placeholder', hidden: true }, t.parent.audioOnly)
    const applied = notice('muted')
    const linkQuality = notice('muted link-quality', false)
    const lostFor = notice('muted', false)
    const retry = button(t.parent.retry, () => link.reconnect())
    retry.hidden = true
    const showQuality = () => {
      const audioOnly = settings.quality === 'audio'
      placeholder.hidden = !audioOnly
      video.classList.toggle('off', audioOnly)
      if (audioOnly) view.stop()
      else view.set(settings.view)
    }
    const enableSound = button(t.parent.enableSound, () => play(), 'primary')
    enableSound.hidden = true
    const play = () => {
      resumeAudio()
      void video.play().then(
        () => (enableSound.hidden = true),
        (error: unknown) => {
          // AbortError only means that a new stream replaced the old one.
          if (error instanceof DOMException && error.name === 'NotAllowedError') {
            enableSound.hidden = false
          }
        },
      )
    }

    const showConnecting = (text: string) => {
      status.set(text)
      status.element.classList.remove('ok')
      video.classList.add('stale')
      level.set(0)
      deviceProblem.set(null)
      clearTimeout(slowTimer)
      slowTimer = window.setTimeout(() => problem.set(t.common.slow), SLOW_CONNECT_MS)
    }

    const raiseLoss = () => {
      if (link.connected && !micOk) {
        status.set(t.parent.noMic)
        status.element.classList.remove('ok')
        alarm.open('loss', t.parent.noMic)
        return
      }
      showConnecting(t.parent.lost)
      lostSince = Date.now()
      retry.hidden = false
      alarm.open('loss')
    }

    const showConnected = () => {
      clearTimeout(slowTimer)
      status.set(t.parent.connected)
      status.element.classList.add('ok')
      problem.set(null)
      lostSince = null
      lostFor.set(null)
      retry.hidden = true
      video.classList.remove('stale')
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
        if (watchdog.trip()) raiseLoss()
        else showConnecting(t.parent.lost)
      },
      onMessage: (message) => {
        if (message.type === 'caps') lab.setCaps(message.caps)
        if (message.type === 'state') {
          lab.setState(message.state)
          const { width, height, frameRate, maxBitrate, error } = message.state
          const kbps = Math.round(maxBitrate / 1000)
          if (error) applied.set(t.parent.applyError(error))
          else if (message.state.quality === 'audio') applied.set(t.parent.audioOnly)
          else applied.set(t.parent.applied(width, height, frameRate, kbps))
        }
        if (message.type !== 'hb') return
        level.set(message.level)
        micOk = message.mic
        if (!message.mic) deviceProblem.set(t.parent.noMic)
        else deviceProblem.set(message.camera ? null : t.parent.noCamera)
        // A connection without sound protects nobody, so it does not count as a sign of life.
        if (!message.mic) return
        if (!watchdog.armed) showConnected()
        watchdog.beat(performance.now())
        const loud = noise.push(message.level, performance.now())
        // A running alarm is not replaced. The loss alarm matters more.
        if (loud && settings.noiseAlarm && !alarm.active) alarm.open('noise')
      },
      onStream: (stream) => {
        video.srcObject = stream
        play()
      },
      onPinned: (pinned) => savePairing('parent', pinned),
      onTemporaryIdentity: () => identityNotice.set(t.common.noIdentity),
      onError: (code) => {
        const text = t.linkErrors[code]
        if (text && !link.connected) problem.set(text)
      },
    })

    const checker = window.setInterval(() => {
      if (watchdog.expired(performance.now())) raiseLoss()
    }, CHECK_MS)

    const statsTimer = window.setInterval(() => {
      if (lostSince) lostFor.set(t.parent.lostFor(formatDuration(Date.now() - lostSince)))
      const { connection } = link
      if (!connection) {
        stats = new StatsReader()
        lab.setReceived(null)
        linkQuality.set(null)
        return
      }
      void connection.getStats().then(
        (report) => {
          const { video: received, rtt, loss, quality } = stats.read(report.values())
          lab.setReceived(received)
          linkQuality.set(t.parent.link(quality, rtt, loss))
          linkQuality.element.dataset.quality = quality
        },
        () => undefined,
      )
    }, STATS_MS)

    const wakeLock = new WakeLock((active) => wakeNotice.set(active ? null : t.common.noWakeLock))
    wakeLock.start()

    root.replaceChildren(
      h('h1', {}, t.home.parent),
      status.element,
      lostFor.element,
      retry,
      deviceProblem.element,
      problem.element,
      wakeNotice.element,
      identityNotice.element,
      h('div', { className: 'stage' }, video, view.canvas, placeholder),
      lab.summary,
      enableSound,
      linkQuality.element,
      level.element,
      disclosure(
        t.parent.qualitySettings,
        select(t.parent.quality, t.parent.qualities, settings.quality, (quality) => {
          change({ quality })
          showQuality()
          link.send({ type: 'setQuality', quality })
        }),
        applied.element,
      ),
      lab.element,
      disclosure(
        t.parent.noiseSettings,
        toggle(t.parent.noiseAlarm, settings.noiseAlarm, (noiseAlarm) => change({ noiseAlarm })),
        slider({
          ...NOISE_LEVEL,
          value: settings.noiseLevel,
          label: t.parent.noiseLevel,
          onInput: (noiseLevel) => {
            noise.threshold = noiseLevel
            level.setThreshold(noiseLevel)
            change({ noiseLevel })
          },
        }),
        slider({
          ...NOISE_SECONDS,
          value: settings.noiseSeconds,
          label: t.parent.noiseSeconds,
          onInput: (noiseSeconds) => {
            noise.minDurationMs = noiseSeconds * 1000
            change({ noiseSeconds })
          },
        }),
        h('p', { className: 'hint' }, t.parent.noiseHint),
      ),
      disclosure(
        t.parent.settings,
        slider({
          ...LOSS_SECONDS,
          value: settings.lossSeconds,
          label: t.parent.lossSeconds,
          onInput: (lossSeconds) => {
            watchdog.timeoutMs = lossSeconds * 1000
            change({ lossSeconds })
          },
        }),
        button(t.parent.testAlarm, () => alarm.open('test')),
      ),
      h('div', { className: 'row' }, button(t.common.stop, showStart)),
      h('p', { className: 'hint' }, t.common.foreground),
      alarm.element,
    )
    showQuality()
    play()
    showConnecting(t.parent.connecting)
    link.start()

    return () => {
      disposed = true
      clearInterval(checker)
      clearInterval(statsTimer)
      view.stop()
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
