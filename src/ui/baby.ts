import { HEARTBEAT_MS, SLOW_CONNECT_MS } from '../config'
import { t } from '../i18n'
import { BabyMedia } from '../media/baby-media'
import { LevelMeter } from '../media/level'
import { DEFAULT_LIGHT } from '../media/night/settings'
import { createPairing, type Pairing } from '../pairing'
import type { Message } from '../protocol'
import { PartnerLink } from '../room'
import { loadPairing, loadSettings, savePairing, saveSettings } from '../storage'
import { hidesTailnet, prepareTailnet } from '../tailnet'
import { WakeLock } from '../wakelock'
import { button, linkButton, notice, screenName, topBar } from './components'
import { h, noop } from './dom'
import { pairingCard } from './pairing-view'
import { readyScreen } from './ready'
import { useDeviceTheme, useTheme } from './theme'
import { sleepScreen, stage, stateBlock, type StateView } from './watching'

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

/** `chosen` means that this runs inside the tap that chose the place. */
export const babyScreen = (
  root: HTMLElement,
  goHome: () => void,
  chosen: boolean,
): (() => void) => {
  let endSession: () => void = noop

  const showStart = (error: string | null) => {
    endSession()
    endSession = noop
    root.replaceChildren(
      readyScreen(
        {
          place: 'baby',
          title: t.baby.readyTitle,
          text: t.baby.ready,
          goHome,
          actions: [
            button({
              label: t.baby.start,
              kind: 'go',
              wide: true,
              onClick: () => (endSession = startSession()),
            }),
          ],
        },
        notice('lost', error).element,
        notice('plain', t.common.foreground).element,
      ),
    )
  }

  /** Must run inside a tap, because it asks for camera access. */
  const startSession = (): (() => void) => {
    saveSettings({ place: 'baby' })
    let pairing = ensurePairing()
    let disposed = false
    let started = false
    let meter: LevelMeter | null = null
    let pairingVisible = false
    let lastAcquire = 0
    let slowTimer = 0
    let light = DEFAULT_LIGHT
    let sent: Record<string, string> = {}
    /** Why camera or microphone deliver nothing, or null while they work. */
    let captureProblem: string | null = null

    const state = stateBlock()
    const linkProblem = notice('lost')
    const slow = notice('wait')
    const cameraProblem = notice('wait')
    const wakeNotice = notice('wait')
    const identityNotice = notice('wait')
    const tailscaleNotice = notice('wait')
    const preview = h('video', {
      muted: true,
      autoplay: true,
      playsInline: true,
      ariaLabel: t.baby.preview,
    })
    const picture = stage(preview)
    const media = new BabyMedia(preview, {
      onReplace: (old, next) => void link.replaceTrack(old, next).catch(() => undefined),
      onAudio: (track) => {
        meter?.stop()
        meter = new LevelMeter(track)
      },
      onChange: () => report(),
    })
    const { capture } = media
    preview.srcObject = capture.stream

    const sleep = sleepScreen(t.baby.wake, () => {
      sleep.element.hidden = true
      report()
    })
    const showLight = () => {
      sleep.setLight(light.on ? light.intensity : 0)
      if (light.on) sleep.element.hidden = false
      report()
    }

    const describe = (): StateView => {
      if (captureProblem !== null) {
        return { state: 'lost', word: t.baby.interrupted, detail: captureProblem }
      }
      if (!started) {
        return { state: 'wait', word: t.baby.starting, detail: t.baby.startingDetail }
      }
      if (link.connected) {
        const audioOnly = media.readState().quality === 'audio'
        const detail = audioOnly ? t.baby.sendingAudio : t.baby.sending
        return { state: 'watch', word: t.baby.connected, detail }
      }
      const detail = pairing.pin ? t.baby.notConnected : t.baby.notPaired
      return { state: 'wait', word: t.baby.waiting, detail }
    }
    const showState = () => {
      state.set(describe())
      if (!started) picture.set('waiting', t.common.noPictureYet)
      else if (media.readState().quality === 'audio') picture.set('audio', t.common.audioOnly)
      else if (capture.cameraLive) picture.set('live', t.baby.preview)
      else picture.set('stale', t.common.noPicture)
    }

    const waitForPartner = () => {
      clearTimeout(slowTimer)
      // Waiting for a first parent device is normal, so only a paired device explains the delay.
      if (pairing.pin) slowTimer = window.setTimeout(() => slow.set(t.common.slow), SLOW_CONNECT_MS)
      showState()
    }

    const sendIfChanged = (message: Message) => {
      const text = JSON.stringify(message)
      if (!link.connected || sent[message.type] === text) return
      sent[message.type] = text
      link.send(message)
    }

    /** Tells the parent device what is in effect, whenever that has changed. */
    const report = () => {
      sendIfChanged({ type: 'caps', caps: media.readCaps() })
      const lightOn = light.on && !sleep.element.hidden
      sendIfChanged({ type: 'state', state: { ...media.readState(), lightOn } })
      showState()
    }

    const link = new PartnerLink('baby', pairing, {
      onConnected: () => {
        clearTimeout(slowTimer)
        linkProblem.set(null)
        slow.set(null)
        sent = {}
        report()
      },
      onDisconnected: () => {
        if (!disposed) waitForPartner()
      },
      onMessage: (message) => {
        if (message.type === 'setQuality') media.setQuality(message.quality)
        else if (message.type === 'setNight') media.setNight(message.night)
        else if (message.type === 'setLight') {
          light = message.light
          showLight()
        }
      },
      onPinned: (pinned) => {
        pairing = pinned
        savePairing('baby', pinned)
        showPhase()
      },
      onTemporaryIdentity: () => identityNotice.set(t.common.noIdentity),
      onError: (code) => {
        const text = t.linkErrors[code]
        if (text && !link.connected) linkProblem.set(text)
      },
    })

    const acquire = async (): Promise<void> => {
      lastAcquire = Date.now()
      try {
        await capture.acquire()
        captureProblem = null
      } catch (error) {
        captureProblem = captureError(error)
      }
      if (disposed) capture.stop()
      else showState()
    }

    const heartbeat = window.setInterval(() => {
      const mic = capture.micLive && meter?.running === true
      link.send({ type: 'hb', level: meter?.takePeak() ?? 0, mic, camera: capture.cameraLive })
      media.measure()
      void media.limitEncoder(link.connection)
      report()
      if (mic && capture.cameraLive) return
      // Calls, Siri or another app can take the camera or microphone away.
      meter?.resume()
      const due = Date.now() - lastAcquire > REACQUIRE_MS
      if (lastAcquire && due && document.visibilityState === 'visible') {
        captureProblem = t.baby.captureLost
        showState()
        void acquire()
      }
    }, HEARTBEAT_MS)

    const switchCamera = button({
      label: t.baby.switchCamera,
      wide: true,
      onClick: () => {
        switchCamera.disabled = true
        void media
          .switchCamera()
          .then(
            () => cameraProblem.set(null),
            (error: unknown) => cameraProblem.set(captureError(error)),
          )
          .finally(() => {
            switchCamera.disabled = false
            if (disposed) media.stop()
          })
      },
    })
    const pairingToggle = button({
      label: '',
      wide: true,
      onClick: () => {
        pairingVisible = !pairingVisible
        showPhase()
      },
    })
    const controls = h(
      'section',
      { className: 'ob-block ob-buttons' },
      button({
        label: t.baby.dim,
        kind: 'go',
        wide: true,
        onClick: () => {
          sleep.element.hidden = false
          report()
        },
      }),
      switchCamera,
      pairingToggle,
    )

    const wakeLock = new WakeLock((active) => wakeNotice.set(active ? null : t.common.noWakeLock))
    wakeLock.start()

    const leave = h('div')
    const pairingSlot = h('div', { className: 'ob-pile' })
    const foreground = notice('plain', t.common.foreground)
    const pictureColumn = h('div', { className: 'ob-pile ob-baby-picture' }, picture.element)
    const screen = h(
      'div',
      {},
      topBar(screenName(t.places.baby, true), leave),
      h(
        'div',
        { className: 'ob-pile ob-baby ob-bottom' },
        h(
          'div',
          { className: 'ob-pile ob-baby-state' },
          state.element,
          cameraProblem.element,
          linkProblem.element,
          slow.element,
          wakeNotice.element,
          identityNotice.element,
          tailscaleNotice.element,
        ),
        pictureColumn,
        h('div', { className: 'ob-pile ob-baby-rest' }, controls, pairingSlot, foreground.element),
      ),
    )
    /** Before the first pairing only the code matters. Afterwards it is there on request. */
    const showPhase = () => {
      const paired = pairing.pin !== undefined
      if (paired) useTheme('night')
      else useDeviceTheme()
      screen.className = `ob-screen ${paired ? 'ob-running' : 'ob-setup'}`
      leave.replaceChildren(
        paired
          ? linkButton(t.common.stop, () => showStart(null), t.baby.stopLong)
          : linkButton(t.common.back, goHome),
      )
      pictureColumn.hidden = !paired
      controls.hidden = !paired
      foreground.element.hidden = paired
      pairingSlot.replaceChildren(...(!paired || pairingVisible ? [pairingCard(pairing)] : []))
      pairingToggle.textContent = pairingVisible ? t.baby.hidePairing : t.baby.showPairing
      // Browsers may have paused the preview while it was hidden.
      if (paired) void preview.play().catch(() => undefined)
    }

    root.replaceChildren(screen, sleep.element)
    showPhase()
    showState()

    const startLink = async () => {
      if (loadSettings().tailscale && hidesTailnet()) {
        const address = await prepareTailnet(true)
        if (disposed) return
        tailscaleNotice.set(address ? null : t.tailscale.missing)
      }
      link.start()
    }

    void capture.acquire().then(
      () => {
        if (disposed) {
          capture.stop()
          return
        }
        lastAcquire = Date.now()
        started = true
        waitForPartner()
        link.setStream(media.outgoing)
        void startLink()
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
      media.stop()
      wakeLock.stop()
    }
  }

  if (chosen && !loadPairing('baby')?.pin) endSession = startSession()
  else showStart(null)
  return () => endSession()
}
