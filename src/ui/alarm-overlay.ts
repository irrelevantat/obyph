import { AlarmSound, type AlarmKind } from '../alarm'
import { t } from '../i18n'
import { clockTime } from './time'
import { alarmView, type AlarmOptions, type AlarmView } from './watching'

const TEXTS: Record<AlarmKind | 'test', () => [title: string, hint: string]> = {
  loss: () => [t.alarm.loss, t.alarm.lossHint],
  // The hints name the measured values, so they always come with the call.
  noise: () => [t.alarm.noise, ''],
  motion: () => [t.alarm.motion, ''],
  test: () => [t.alarm.test, t.alarm.testHint],
}

const LOOKS: Record<AlarmKind | 'test', AlarmOptions['kind']> = {
  loss: 'lost',
  noise: 'loud',
  motion: 'motion',
  test: 'lost',
}

export interface AlarmPlace {
  /** Without a picture the alarm fills the screen. */
  full: boolean
  /** Shows the alarm, or takes it away. */
  show: (alarm: AlarmView | null) => void
  /** Gets the focus when the element that had it is gone. */
  home?: () => void
}

/** An alarm with sound. It stays until someone acknowledges it. */
export class AlarmOverlay {
  private readonly sound = new AlarmSound()
  private view: AlarmView | null = null
  private focusBefore: Element | null = null
  active: AlarmKind | 'test' | null = null

  constructor(
    private readonly place: AlarmPlace,
    private readonly onAcknowledged: (kind: AlarmKind | 'test') => void = () => undefined,
  ) {}

  open(kind: AlarmKind | 'test', detail?: string): void {
    if (!this.active) this.focusBefore = document.activeElement
    this.active = kind
    const [title, hint] = TEXTS[kind]()
    this.view = alarmView({
      full: this.place.full,
      kind: LOOKS[kind],
      title,
      hint: detail ?? hint,
      since: t.alarm.since(clockTime(Date.now())),
      ackLabel: t.alarm.ack,
      onAck: () => {
        this.close()
        this.onAcknowledged(kind)
      },
    })
    this.place.show(this.view)
    this.view.focus()
    this.sound.start(kind === 'test' ? 'loss' : kind)
  }

  /** The alarm keeps going: an outage at night should not pass unnoticed. */
  markRecovered(): void {
    if (this.active === 'loss') this.view?.setRecovered(t.alarm.recovered)
  }

  close(): void {
    if (!this.active) return
    this.active = null
    this.view = null
    this.sound.stop()
    this.place.show(null)
    const before = this.focusBefore
    if (before instanceof HTMLElement && before !== document.body && before.checkVisibility()) {
      before.focus()
    } else this.place.home?.()
    this.focusBefore = null
  }
}
