import { toCanvas } from 'qrcode'
import { t } from '../i18n'
import { buildLink, type Pairing } from '../pairing'
import { button, notice } from './components'
import { h } from './dom'

export const pairingCard = (pairing: Pairing): HTMLElement => {
  const link = buildLink(location.origin + location.pathname, pairing)
  const canvas = h('canvas', { role: 'img', ariaLabel: t.pairing.qrAlt })
  // The paper around the canvas is the quiet zone.
  void toCanvas(canvas, link, { width: 416, margin: 1 }).then(() => {
    // The library sets a fixed inline size, which would beat the responsive style sheet.
    canvas.removeAttribute('style')
  })

  const problem = notice('wait')
  const copy = button({
    label: t.pairing.copy,
    onClick: () => {
      void navigator.clipboard.writeText(link).then(
        () => (copy.textContent = t.pairing.copied),
        () => problem.set(t.pairing.copyFailed),
      )
    },
  })
  const share = button({
    label: t.pairing.share,
    onClick: () => {
      // Rejects when the user closes the share sheet.
      void navigator.share({ title: t.appName, url: link }).catch(() => undefined)
    },
  })
  share.hidden = !('share' in navigator)

  return h(
    'section',
    { className: 'ob-block ob-pairing' },
    h('div', { className: 'ob-code' }, canvas),
    h(
      'div',
      { className: 'ob-pairing-text' },
      h('h2', { className: 'block-title' }, t.pairing.title),
      h('p', { className: 'body' }, t.pairing.how),
      notice('wait', pairing.pin ? t.pairing.alreadyPinned : t.pairing.warning).element,
      h('div', { className: 'ob-actions' }, copy, share),
      problem.element,
    ),
  )
}
