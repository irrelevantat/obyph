export const noop = (): void => undefined

type Child = Node | string | null | false

/** Creates an element with properties and children. */
export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] => {
  const element = Object.assign(document.createElement(tag), props)
  element.append(...children.filter((child) => child !== null && child !== false))
  return element
}

export const button = (
  label: string,
  onclick: () => void,
  className = 'secondary',
): HTMLButtonElement => h('button', { type: 'button', className, onclick }, label)

/**
 * A text line that hides itself while empty. Screen readers announce changes, unless `live` is off
 * for values that change all the time.
 */
export const notice = (
  className: string,
  live = true,
): { element: HTMLElement; set: (text: string | null) => void } => {
  const element = h('p', { className, hidden: true, role: live ? 'status' : null })
  return {
    element,
    set: (text) => {
      // Rewriting equal text would make screen readers repeat it.
      if (element.textContent !== (text ?? '')) element.textContent = text ?? ''
      element.hidden = !text
    },
  }
}

export const levelMeter = (
  label: string,
): {
  element: HTMLElement
  set: (level: number) => void
  setThreshold: (level: number) => void
} => {
  const meter = h('meter', { min: 0, max: 100, value: 0, ariaLabel: label })
  return {
    element: h('div', { className: 'level' }, h('span', {}, label), meter),
    set: (level) => {
      meter.value = level
    },
    // With the optimum at 0, browsers color every value above `low` and `high` as a warning.
    setThreshold: (level) => Object.assign(meter, { low: level, high: level, optimum: 0 }),
  }
}

export interface SliderOptions {
  min: number
  max: number
  step?: number
  value: number
  label: (value: number) => string
  onInput: (value: number) => void
}

export const slider = ({ min, max, step, value, label, onInput }: SliderOptions): HTMLElement => {
  const text = h('span', {}, label(value))
  const input = h('input', { type: 'range' })
  // The range has to be set before the value, or the browser clamps it to 0–100.
  Object.assign(input, { min: String(min), max: String(max), step: String(step ?? 1) })
  input.value = String(value)
  input.oninput = () => {
    text.textContent = label(input.valueAsNumber)
    onInput(input.valueAsNumber)
  }
  return h('label', { className: 'slider' }, text, input)
}

export const toggle = (
  label: string,
  checked: boolean,
  onChange: (checked: boolean) => void,
): HTMLElement => {
  const input = h('input', { type: 'checkbox', checked })
  input.onchange = () => onChange(input.checked)
  return h('label', { className: 'toggle' }, input, label)
}

export const select = <T extends string>(
  label: string,
  options: Record<T, string>,
  value: T,
  onChange: (value: T) => void,
): HTMLElement => {
  const input = h(
    'select',
    // Without this, screen readers would add all options to the name.
    { ariaLabel: label },
    ...Object.entries<string>(options).map(([key, text]) => h('option', { value: key }, text)),
  )
  input.value = value
  input.onchange = () => onChange(input.value as T)
  return h('label', { className: 'field' }, label, input)
}

export const disclosure = (summary: string, ...children: Child[]): HTMLDetailsElement =>
  h('details', {}, h('summary', {}, summary), ...children)
