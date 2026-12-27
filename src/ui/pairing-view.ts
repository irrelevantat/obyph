import { toCanvas } from 'qrcode'
import { t } from '../i18n'
import { buildLink, type Pairing } from '../pairing'
import { button, h } from './components'

export const pairingView = (pairing: Pairing): HTMLElement => {
  const link = buildLink(location.origin + location.pathname, pairing)
  const canvas = h('canvas', { className: 'qr', role: 'img', ariaLabel: t.pairing.qrAlt })
  void toCanvas(canvas, link, { width: 280, margin: 2 }).then(() => {
    // The library sets a fixed inline size, which would beat the responsive style sheet.
    canvas.removeAttribute('style')
  })

  const copy = button(t.pairing.copy, () => {
    void navigator.clipboard.writeText(link).then(
      () => (copy.textContent = t.pairing.copied),
      () => (copy.textContent = t.pairing.copyFailed),
    )
  })
  const share = button(t.pairing.share, () => {
    // Rejects when the user closes the share sheet.
    void navigator.share({ title: t.appName, url: link }).catch(() => undefined)
  })
  share.hidden = !('share' in navigator)

  return h(
    'section',
    { className: 'card pairing' },
    h('h2', {}, t.pairing.title),
    pairing.pin
      ? h('p', { className: 'warning' }, t.pairing.alreadyPinned)
      : h('p', {}, t.pairing.how),
    canvas,
    h('div', { className: 'row' }, copy, share),
    !pairing.pin && h('p', { className: 'warning' }, t.pairing.warning),
  )
}
