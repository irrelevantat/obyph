import { AlarmSound, type AlarmKind } from '../alarm'
import { t } from '../i18n'
import { h } from './dom'
import { alarmScreen, type AlarmOptions } from './watching'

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

/** Full-screen alarm with sound. It stays until someone acknowledges it. */
export class AlarmOverlay {
  private readonly sound = new AlarmSound()
  private screen: ReturnType<typeof alarmScreen> | null = null
  private focusBefore: Element | null = null
  active: AlarmKind | 'test' | null = null
  readonly element = h('div')

  constructor(
    private readonly onAcknowledged: (kind: AlarmKind | 'test') => void = () => undefined,
  ) {}

  open(kind: AlarmKind | 'test', detail?: string): void {
    if (!this.active) this.focusBefore = document.activeElement
    this.active = kind
    const [title, hint] = TEXTS[kind]()
    const time = new Date().toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' })
    this.screen = alarmScreen({
      kind: LOOKS[kind],
      title,
      hint: detail ?? hint,
      since: t.alarm.since(time),
      ackLabel: t.alarm.ack,
      onAck: () => {
        this.close()
        this.onAcknowledged(kind)
      },
    })
    this.element.replaceChildren(this.screen.element)
    this.screen.focus()
    this.sound.start(kind === 'test' ? 'loss' : kind)
  }

  /** The alarm keeps going: an outage at night should not pass unnoticed. */
  markRecovered(): void {
    if (this.active === 'loss') this.screen?.setRecovered(t.alarm.recovered)
  }

  close(): void {
    this.active = null
    this.screen = null
    this.sound.stop()
    this.element.replaceChildren()
    if (this.focusBefore instanceof HTMLElement) this.focusBefore.focus()
    this.focusBefore = null
  }
}
