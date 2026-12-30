export const noop = (): void => undefined

export type Child = Node | string | null | false | undefined

const present = (child: Child): child is Node | string =>
  child !== null && child !== undefined && child !== false

/** Creates an element with properties and children. */
export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] => {
  const element = Object.assign(document.createElement(tag), props)
  element.append(...children.filter(present))
  return element
}

/** Writes only real changes. Rewriting equal text would make screen readers repeat it. */
export const setText = (element: Element, text: string): void => {
  if (element.textContent !== text) element.textContent = text
}

const SVG = 'http://www.w3.org/2000/svg'

export const drawing = (className: string, size: number, path: string): SVGSVGElement => {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`)
  svg.setAttribute('class', className)
  svg.setAttribute('aria-hidden', 'true')
  const shape = document.createElementNS(SVG, 'path')
  shape.setAttribute('d', path)
  shape.setAttribute('fill-rule', 'evenodd')
  svg.append(shape)
  return svg
}

/** Watching, waiting, loud, no signal. */
export type State = 'watch' | 'wait' | 'loud' | 'lost'

/** Movement is only an alarm, never the state of the monitor. */
export type Shape = State | 'motion'

export const SHAPES: Record<Shape, string> = {
  watch: 'M24 4a20 20 0 1 0 0 40 20 20 0 1 0 0-40z',
  wait: 'M2 35a22 22 0 0 1 44 0z',
  loud: 'M24 3 47 43H1z',
  lost: 'M4 4h40v40H4zM13 13v22h22V13z',
  motion: 'M3 5h12l12 19-12 19H3l12-19zM24 5h12l12 19-12 19H24l12-19z',
}

/** The shape alone has to tell the state. Never use one as decoration. */
export const shape = (state: Shape, size: 's' | 'm' | 'l' | 'xl'): SVGSVGElement =>
  drawing(`ob-shape ob-shape-${size}`, 48, SHAPES[state])
