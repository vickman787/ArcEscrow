# ArcEscrow brand assets

Cinematic gradient design. The mark is an arc with three nodes: arc stroke
in p2, end dots in p1 (buyer and seller), top dot in p2. Wordmark is
"Arc" in ink plus "Escrow" in p2.

Default palette, Ocean Solitude:

| Token | Hex |
| --- | --- |
| p1 (ink) | `#EAF3F5` |
| p2 (accent) | `#78B0BE` |
| p3 (mid) | `#244A73` |
| p4 (deep base) | `#07111F` |

Nine further palettes ship in the app and re-light the whole UI; see
`src/index.css`. Display type is Cormorant Garamond 600 (italic accent
word), body/UI type is Manrope.

| File | Size | Use |
| --- | --- | --- |
| `arcescrow-mark.svg` | vector | Mark only, transparent, for dark backgrounds. |
| `../public/arcescrow-mark.svg` | vector | Favicon: mark on dark rounded gradient tile. |
| `../api/icon.js` | 180x180 PNG | Apple touch icon, served at `/api/icon`. |
| `../api/email-logo.js` | 660x160 PNG | Email logo, transparent, for white email bodies, served at `/api/email-logo`. |
| `../api/og.js` | 1200x630 PNG | Social preview, served at `/api/og`. |
| `arcescrow-x-avatar-400.png` | 400x400 | X / social profile picture. |
| `arcescrow-x-banner-1500x500.png` | 1500x500 | X profile banner. |
| `arcescrow-logo-dark-512.png` | 512x512 | Square app icon on the dark gradient tile. |
| `arcescrow-mark-transparent-512.png` | 512x512 | Mark only, transparent, for dark backgrounds. |
| `arcescrow-email-logo-660x160.png` | 660x160 | Email logo, transparent, for white email bodies. |
| `social/post-*.png` | 1600x900 | Social posts. |

PNGs are binary and cannot travel through the text-only GitHub snapshot
push. Regenerate them with `python3 scripts/generate-brand-assets.py`
(Pillow), then upload through a binary-capable route. The served icons
above avoid that entirely by embedding the PNG as base64 in `api/*.js`.

## Note on the Circle OTP email

The "Your ArcEscrow verification code" email is composed and sent by
Circle, not by this app. Its logo, sender name, and links are configured
in the Circle Developer Console. Point the logo at
`https://arcescrow.xyz/api/email-logo`, or upload
`arcescrow-logo-dark-512.png`.
