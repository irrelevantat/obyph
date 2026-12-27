import { drawing, h, setText, shape, type Child } from './dom'

let ids = 0
const nextId = (name: string): string => `ob-${name}-${++ids}`

export interface ButtonOptions {
  label: string
  /** `go` is the one step forward on a screen. `danger` only deletes the pairing. */
  kind?: 'go' | 'quiet' | 'danger'
  wide?: boolean
  onClick: () => void
}

export const button = ({
  label,
  kind = 'quiet',
  wide,
  onClick,
}: ButtonOptions): HTMLButtonElement =>
  h(
    'button',
    {
      type: 'button',
      className: `action ob-button ob-button-${kind}${wide ? ' ob-wide' : ''}`,
      onclick: onClick,
    },
    label,
  )

export type NoticeTone = 'plain' | 'watch' | 'wait' | 'lost'

/** A message that needs a hand from the person. Hidden while it has no text. */
export const notice = (tone: NoticeTone, initial: string | null = null) => {
  const text = h('span', { className: 'body' })
  const element = h(
    'p',
    { className: `ob-notice ob-notice-${tone}`, role: 'status' },
    tone !== 'plain' && shape(tone, 's'),
    text,
  )
  const set = (next: string | null) => {
    setText(text, next ?? '')
    element.hidden = !next
  }
  set(initial)
  return { element, set }
}

/** Small text for values. Not announced, because the values change all the time. */
export const note = (initial: string | null = null) => {
  const element = h('p', { className: 'note ob-soft ob-num' })
  const set = (next: string | null) => {
    setText(element, next ?? '')
    element.hidden = !next
  }
  set(initial)
  return { element, set }
}

export interface TrayOptions {
  title: string
  openLabel: string
  closeLabel: string
}

/** A settings block that says its current value while it is closed. */
export const tray = (
  { title, openLabel, closeLabel }: TrayOptions,
  ...children: Child[]
): { element: HTMLDetailsElement; setValue: (text: string) => void } => {
  const value = h('span', { className: 'note ob-soft ob-num' })
  const verb = h(
    'span',
    { className: 'label ob-tray-verb', ariaHidden: 'true' },
    h('span', { className: 'ob-when-shut' }, openLabel),
    h('span', { className: 'ob-when-open' }, closeLabel),
  )
  const name = h('span', { className: 'block-title' }, title)
  return {
    element: h(
      'details',
      { className: 'ob-block ob-tray' },
      h('summary', {}, h('span', { className: 'ob-tray-name' }, name, value), verb),
      h('div', { className: 'ob-tray-body' }, ...children),
    ),
    setValue: (text) => setText(value, text),
  }
}

export interface FieldOptions {
  label: string
  type: string
  placeholder: string
  onEnter: () => void
}

export const field = ({ label, type, placeholder, onEnter }: FieldOptions) => {
  const id = nextId('field')
  const error = h('span', { className: 'note ob-field-error', id: `${id}-error`, role: 'status' })
  const input = h('input', {
    id,
    type,
    placeholder,
    className: 'body ob-input',
    autocomplete: 'off',
    spellcheck: false,
  })
  input.setAttribute('aria-describedby', error.id)
  input.onkeydown = ({ key }) => {
    if (key === 'Enter') onEnter()
  }
  return {
    element: h(
      'div',
      { className: 'ob-field' },
      h('label', { className: 'label', htmlFor: id }, label),
      input,
      error,
    ),
    input,
    setError: (text: string | null) => {
      error.replaceChildren(...(text ? [shape('lost', 's'), text] : []))
      if (text) input.setAttribute('aria-invalid', 'true')
      else input.removeAttribute('aria-invalid')
    },
  }
}

export interface ChoiceOptions<T extends string> {
  label: string
  /** `hint` holds the technical value. */
  options: { value: T; label: string; hint?: string }[]
  value: T
  onChange: (value: T) => void
}

/** A few options side by side, instead of a dropdown. */
export const choice = <T extends string>({
  label,
  options,
  value,
  onChange,
}: ChoiceOptions<T>): HTMLFieldSetElement => {
  const name = nextId('choice')
  const items = options.map((option) =>
    h(
      'label',
      { className: 'ob-choice-item' },
      h('input', {
        type: 'radio',
        name,
        value: option.value,
        checked: option.value === value,
        onchange: () => onChange(option.value),
      }),
      h(
        'span',
        {},
        h('span', { className: 'label' }, option.label),
        option.hint !== undefined && h('span', { className: 'note' }, option.hint),
      ),
    ),
  )
  return h(
    'fieldset',
    { className: 'ob-choice' },
    h('legend', { className: 'label' }, label),
    h('div', { className: 'ob-choice-row' }, ...items),
  )
}

export interface ToggleOptions {
  /** The thing that is on, not an instruction. */
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
}

export const toggle = ({ label, hint, checked, onChange }: ToggleOptions): HTMLLabelElement => {
  const input = h('input', { type: 'checkbox', role: 'switch', checked })
  input.onchange = () => onChange(input.checked)
  return h(
    'label',
    { className: 'ob-switch' },
    h(
      'span',
      { className: 'ob-switch-text' },
      h('span', { className: 'label' }, label),
      hint !== undefined && h('span', { className: 'note ob-soft' }, hint),
    ),
    input,
    h('span', { className: 'ob-switch-track', ariaHidden: 'true' }),
  )
}

export interface SliderOptions {
  label: string
  min: number
  max: number
  step?: number
  value: number
  /** The value as a phrase. Screen readers get the same one. */
  format: (value: number) => string
  onInput: (value: number) => void
}

export const slider = (options: SliderOptions): HTMLLabelElement => {
  const { label, min, max, step = 1, value, format, onInput } = options
  const text = h('span', { className: 'note ob-num' })
  const input = h('input', { type: 'range' })
  // The range has to be set before the value, or the browser clamps it to 0–100.
  Object.assign(input, { min: String(min), max: String(max), step: String(step) })
  input.value = String(value)
  const show = () => {
    const current = input.valueAsNumber
    text.textContent = format(current)
    input.ariaValueText = text.textContent
    input.style.setProperty('--fill', `${((current - min) / (max - min)) * 100}%`)
  }
  input.oninput = () => {
    show()
    onInput(input.valueAsNumber)
  }
  show()
  return h(
    'label',
    { className: 'ob-slider' },
    h('span', { className: 'ob-row-between' }, h('span', { className: 'label' }, label), text),
    input,
  )
}

export interface RoleDoorOptions {
  role: 'baby' | 'parent'
  title: string
  hint: string
  status: string
  onClick: () => void
}

/** The two halves of the obyph mark: the disc is the baby, the cradle is you. */
const DOOR_FORMS = {
  baby: 'M50 0a50 50 0 1 0 0 100 50 50 0 1 0 0-100z',
  parent: 'M0 25h100a50 50 0 0 1-100 0z',
}

export const roleDoor = ({ role, title, hint, status, onClick }: RoleDoorOptions) => {
  const tag = h('span', { className: 'label ob-door-status', hidden: !status }, status)
  return {
    element: h(
      'button',
      { type: 'button', className: `ob-door ob-door-${role}`, onclick: onClick },
      drawing('ob-door-form', 100, DOOR_FORMS[role]),
      h(
        'span',
        { className: 'ob-door-text' },
        h('strong', { className: 'title' }, title),
        h('span', { className: 'body' }, hint),
        tag,
      ),
    ),
    setStatus: (text: string) => {
      tag.textContent = text
      tag.hidden = !text
    },
  }
}

/** The bar at the top of every screen: where this device is, and the way out. */
export const topBar = (name: Node, link: Node): HTMLElement =>
  h('header', { className: 'ob-top' }, name, link)

/** `wideLabel` is used where there is room for a full phrase. */
export const linkButton = (
  label: string,
  onClick: () => void,
  wideLabel?: string,
): HTMLButtonElement =>
  h(
    'button',
    { type: 'button', className: 'label ob-link', onclick: onClick },
    ...(wideLabel === undefined
      ? [label]
      : [
          h('span', { className: 'ob-when-narrow' }, label),
          h('span', { className: 'ob-when-wide' }, wideLabel),
        ]),
  )

export const screenName = (text: string, heading = false): HTMLElement =>
  h(heading ? 'h1' : 'span', { className: 'block-title ob-top-name' }, text)
