# Security

## Reporting a problem

Please use **Security → Report a vulnerability** in this GitHub repository (private vulnerability
reporting). If that is not available, open an issue that says you found a security problem, without
details. This is a hobby project without guaranteed response times.

## What third parties can see

| Party                             | Sees                                                            | Never sees                                                |
| --------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| GitHub (Pages)                    | Page requests, IP address, browser type                         | Room ID, key, media: secrets are only in the URL fragment |
| Nostr relays (volunteers)         | IP address, timing, a hashed topic, encrypted connection offers | Key, plain-text offers, media                             |
| STUN servers (Google, Cloudflare) | Public IP address and timing                                    | Everything else                                           |
| Your network operator             | That the devices exchange encrypted WebRTC traffic              | The content                                               |

Media and control messages use WebRTC's mandatory DTLS/SRTP encryption, directly between the two
devices. No TURN server is configured, so media cannot take a detour.

If the devices connect over Tailscale, Tailscale sees what it always sees, and without a direct path it
passes the data through its own relay servers. They see only encrypted data. With "Tailscale" turned
on in Safari, the app also opens a connection to `100.100.100.100`. Tailscale answers it on the device itself.
If Tailscale is off, the attempt goes to the router or network operator and reveals nothing about the baby.

## What the devices store

The parent device keeps up to eight past connections in `localStorage`: room ID, key, the identity of
the baby device, a name and two times. Together with the device's own identity key in IndexedDB, **an
entry gives access to the baby's room** without another QR code. The entries are not encrypted.

- An entry works only on this device and in this browser, because the baby device has pinned that
  identity. The app offers no way to copy it.
- Before you give the device away, use "Kopplung löschen" on the start page, or remove single
  connections with "Bearbeiten".
- If a parent device is lost, use "Kopplung löschen" on the **baby device**. It then has a new room and a
  new key, and all old entries for it are useless.

## Threat model

**Protected against**

- Relay operators and network observers reading or manipulating the connection setup: offers are
  encrypted with the pairing key (AES-GCM).
- Someone who gets the pairing link **after** both devices are paired: each device pins the
  cryptographic identity of the other and ignores everyone else.
- Injected third-party scripts: strict CSP, no runtime CDN, lockfile with pinned versions.

**Not protected against**

- **The link is the key.** Anyone who has it can watch until a device is pinned. Show the QR code
  only to your own device. If in doubt, reset the pairing.
- A person who holds the link can still disturb the connection attempts of the paired devices
  (denial of service), for example by opening very many connections. They cannot watch. Resetting the pairing locks them out.
- Someone with access to an unlocked paired device (every connection in its list opens with one tap), or malware and browser extensions on it.
- A compromised GitHub account or npm dependency that changes the app itself. Host your own fork if
  that matters to you.
- Clickjacking: `frame-ancestors` does not work in a `<meta>` CSP and GitHub Pages cannot set headers.
- Availability. This is not a safety device: networks, browsers and batteries fail.
