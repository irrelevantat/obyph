import { AlarmSound, type AlarmKind } from '../alarm'
import { t } from '../i18n'
import { button, h, notice } from './components'

const TEXTS: Record<AlarmKind | 'test', () => [title: string, hint: string]> = {
  loss: () => [t.alarm.loss, t.alarm.lossHint],
  noise: () => [t.alarm.noise, t.alarm.noiseHint],
  test: () => [t.alarm.test, t.alarm.testHint],
}

/** Full-screen alarm with sound. It stays until someone acknowledges it. */
export class AlarmOverlay {
  private readonly sound = new AlarmSound()
  private readonly title = h('h2', { id: 'alarm-title' })
  private readonly hint = h('p')
  private readonly since = h('p')
  private readonly recovered = notice('')
  private readonly ack = button(
    t.alarm.ack,
    () => {
      const { active } = this
      this.close()
      if (active) this.onAcknowledged(active)
    },
    'primary',
  )
  active: AlarmKind | 'test' | null = null
  readonly element = h(
    'div',
    { className: 'alarm', hidden: true, role: 'alertdialog' },
    this.title,
    this.hint,
    this.since,
    this.recovered.element,
    this.ack,
  )

  constructor(private readonly onAcknowledged: (kind: AlarmKind | 'test') => void) {
    this.element.setAttribute('aria-labelledby', 'alarm-title')
  }

  open(kind: AlarmKind | 'test', detail?: string): void {
    this.active = kind
    const [title, hint] = TEXTS[kind]()
    this.title.textContent = title
    this.hint.textContent = detail ?? hint
    this.since.textContent = t.alarm.since(
      new Date().toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' }),
    )
    this.recovered.set(null)
    this.element.dataset.kind = kind
    this.element.hidden = false
    this.ack.focus()
    this.sound.start(kind === 'test' ? 'loss' : kind)
  }

  /** The alarm keeps going: an outage at night should not pass unnoticed. */
  markRecovered(): void {
    this.recovered.set(t.alarm.recovered)
  }

  close(): void {
    this.active = null
    this.sound.stop()
    this.element.hidden = true
  }
}
