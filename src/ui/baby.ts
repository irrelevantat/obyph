import { HEARTBEAT_MS, SLOW_CONNECT_MS } from '../config'
import { t } from '../i18n'
import { Capture } from '../media/capture'
import { LevelMeter } from '../media/level'
import { DEFAULT_QUALITY, limitSender, PRESETS } from '../media/quality'
import { createPairing, type Pairing } from '../pairing'
import type { BabyState } from '../protocol'
import { PartnerLink } from '../room'
import { loadPairing, savePairing } from '../storage'
import { WakeLock } from '../wakelock'
import { button, h, levelMeter, noop, notice } from './components'
import { pairingView } from './pairing-view'

const REACQUIRE_MS = 5000

const captureError = (error: unknown): string =>
  t.captureErrors[error instanceof DOMException ? error.name : ''] ?? t.captureErrors.default

const ensurePairing = (): Pairing => {
  const existing = loadPairing('baby')
  if (existing) return existing
  const created = createPairing()
  savePairing('baby', created)
  return created
}

export const babyScreen = (root: HTMLElement, goHome: () => void): (() => void) => {
  let endSession: () => void = noop

  const showStart = (error: string | null) => {
    endSession()
    endSession = noop
    const problem = notice('error')
    problem.set(error)
    const start = button(t.common.start, () => (endSession = startSession()), 'primary')
    root.replaceChildren(
      button(t.back, goHome, 'link'),
      h('h1', {}, t.home.baby),
      h('p', {}, t.baby.ready),
      problem.element,
      start,
      h('p', { className: 'hint' }, t.common.foreground),
    )
  }

  /** Must run inside a tap, because it asks for camera access. */
  const startSession = (): (() => void) => {
    let pairing = ensurePairing()
    let disposed = false
    let meter: LevelMeter | null = null
    let pairingVisible = !pairing.pin
    let lastAcquire = 0
    let slowTimer = 0
    let quality = DEFAULT_QUALITY
    let applyError = ''
    let maxBitrate = 0
    let limited: { sender: RTCRtpSender; quality: string } | null = null
    let sentState = ''
    let queue = Promise.resolve()

    const capture = new Capture()
    const status = notice('status')
    const problem = notice('error')
    const captureProblem = notice('error')
    const wakeNotice = notice('warning')
    const identityNotice = notice('warning')
    const level = levelMeter(t.common.level)
    const preview = h('video', {
      className: 'preview',
      muted: true,
      autoplay: true,
      playsInline: true,
      ariaLabel: t.baby.preview,
      srcObject: capture.stream,
    })
    const pairingSlot = h('div')
    const pairingToggle = button('', () => {
      pairingVisible = !pairingVisible
      renderPairing()
    })
    const renderPairing = () => {
      pairingSlot.replaceChildren(...(pairingVisible ? [pairingView(pairing)] : []))
      pairingToggle.textContent = pairingVisible ? t.baby.hidePairing : t.baby.showPairing
    }

    const dimOverlay = h('button', {
      type: 'button',
      className: 'dim',
      ariaLabel: t.baby.wake,
      hidden: true,
      onclick: () => (dimOverlay.hidden = true),
    })

    const waitForPartner = () => {
      status.set(t.baby.waiting)
      status.element.classList.remove('ok')
      clearTimeout(slowTimer)
      // Waiting for a first parent device is normal, so only a paired device explains the delay.
      if (pairing.pin)
        slowTimer = window.setTimeout(() => problem.set(t.common.slow), SLOW_CONNECT_MS)
    }

    /** Runs changes one after another. Parallel applyConstraints calls cancel each other. */
    const enqueue = (change: () => Promise<void>) => {
      queue = queue.then(change).then(
        () => {
          applyError = ''
        },
        (error: unknown) => {
          applyError = error instanceof Error ? error.name : 'Error'
        },
      )
      void queue.then(syncState)
    }

    const readState = (): BabyState => {
      const { width = 0, height = 0, frameRate = 0 } = capture.videoTrack?.getSettings() ?? {}
      return {
        quality,
        width,
        height,
        frameRate: Math.round(frameRate),
        maxBitrate: quality === 'audio' ? 0 : maxBitrate,
        error: applyError,
      }
    }

    /** Tells the parent device what is in effect, whenever that has changed. */
    const syncState = () => {
      if (!link.connected) return
      const state = readState()
      const text = JSON.stringify(state)
      if (text === sentState) return
      sentState = text
      link.send({ type: 'state', state })
    }

    // Every connection has a new sender, which only accepts limits once it is negotiated. Checking
    // with each heartbeat covers both.
    const syncEncoder = async (): Promise<void> => {
      const sender = link.connection
        ?.getSenders()
        .find(({ track }) => track !== null && track === capture.videoTrack)
      if (!sender || (limited?.sender === sender && limited.quality === quality)) return
      const wanted = quality
      const preset = PRESETS[wanted]
      try {
        await limitSender(sender, preset)
        limited = { sender, quality: wanted }
        maxBitrate = preset?.maxBitrate ?? 0
        syncState()
      } catch {
        limited = null
      }
    }

    const link = new PartnerLink('baby', pairing, {
      onConnected: () => {
        clearTimeout(slowTimer)
        status.set(t.baby.connected)
        status.element.classList.add('ok')
        problem.set(null)
        sentState = ''
        syncState()
      },
      onDisconnected: () => {
        if (!disposed) waitForPartner()
      },
      onMessage: (message) => {
        if (message.type !== 'setQuality') return
        quality = message.quality
        enqueue(() => capture.setPreset(PRESETS[message.quality]))
        void syncEncoder()
      },
      onPinned: (pinned) => {
        pairing = pinned
        savePairing('baby', pinned)
        pairingVisible = false
        renderPairing()
      },
      onTemporaryIdentity: () => identityNotice.set(t.common.noIdentity),
      onError: (code) => {
        const text = t.linkErrors[code]
        if (text && !link.connected) problem.set(text)
      },
    })

    capture.onTrack = (track, old) => {
      if (old) void link.replaceTrack(old, track).catch(() => undefined)
      if (track.kind === 'audio') {
        meter?.stop()
        meter = new LevelMeter(track, level.set)
      }
    }

    const acquire = async (): Promise<void> => {
      lastAcquire = Date.now()
      try {
        await capture.acquire()
        captureProblem.set(null)
      } catch (error) {
        captureProblem.set(captureError(error))
      }
      if (disposed) capture.stop()
    }

    const heartbeat = window.setInterval(() => {
      const mic = capture.micLive && meter?.running === true
      link.send({ type: 'hb', level: meter?.takePeak() ?? 0, mic, camera: capture.cameraLive })
      void syncEncoder()
      syncState()
      if (mic && capture.cameraLive) return
      // Calls, Siri or another app can take the camera or microphone away.
      meter?.resume()
      const due = Date.now() - lastAcquire > REACQUIRE_MS
      if (lastAcquire && due && document.visibilityState === 'visible') {
        captureProblem.set(t.baby.captureLost)
        void acquire()
      }
    }, HEARTBEAT_MS)

    const switchCamera = button(t.baby.switchCamera, () => {
      switchCamera.disabled = true
      void capture
        .switchCamera()
        .then(
          () => captureProblem.set(null),
          (error: unknown) => captureProblem.set(captureError(error)),
        )
        .finally(() => {
          switchCamera.disabled = false
          if (disposed) capture.stop()
        })
    })

    const wakeLock = new WakeLock((active) => wakeNotice.set(active ? null : t.common.noWakeLock))
    wakeLock.start()

    root.replaceChildren(
      h('h1', {}, t.home.baby),
      status.element,
      captureProblem.element,
      problem.element,
      wakeNotice.element,
      identityNotice.element,
      preview,
      level.element,
      h(
        'div',
        { className: 'row' },
        button(t.baby.dim, () => (dimOverlay.hidden = false), 'primary'),
        switchCamera,
        pairingToggle,
        button(t.common.stop, () => showStart(null)),
      ),
      pairingSlot,
      h('p', { className: 'hint' }, t.common.foreground),
      dimOverlay,
    )
    renderPairing()
    status.set(t.baby.starting)

    void capture.acquire().then(
      () => {
        if (disposed) {
          capture.stop()
          return
        }
        lastAcquire = Date.now()
        waitForPartner()
        link.setStream(capture.stream)
        link.start()
      },
      (error: unknown) => {
        if (!disposed) showStart(captureError(error))
      },
    )

    return () => {
      disposed = true
      clearInterval(heartbeat)
      clearTimeout(slowTimer)
      link.stop()
      meter?.stop()
      capture.stop()
      wakeLock.stop()
    }
  }

  showStart(null)
  return () => endSession()
}
