# Glass material verification

The shared `design/glass.css` and `design/material.ts` are byte-identical in
Uncloud and Studio. Both ship CSS for desktop and paired browser clients.
Uncloud retains its monochrome palette and custom colours; Studio retains its
own accent. The material is local presentation data, never model context.

Liquid glass is the default surface material. Appearance offers Solid as a
persistent alternative. Browsers without backdrop-filter support retain opaque
surfaces. Reduced transparency and forced colours disable the material blur.
Generated images, video, charts, PDF canvases and code receive no global filter,
opacity, or recolouring.

## Checks

- Production frontend builds pass for both products.
- Uncloud: 268 UI tests pass, including migration of saved custom palettes and
  switching between glass and solid without overwriting colours.
- Studio: 83 UI tests pass.
- Isolated Chromium tests use real application shells, settings and synthetic
  engine data. Dark, light, glass, solid, reload persistence, phone-width
  navigation and horizontal overflow checks pass. Uncloud additionally checks
  notification popover blur, reduced-transparency and forced-colours media.
- Shared material has no animation loop, mouse tracker or full-screen blur.
  Blur is limited to navigation, composers and floating panels; ordinary cards
  use a translucent tint, edge and shadow.

Browser fixtures verify presentation, not inference performance or native
Windows/Linux integration. The theme uses no new native window API or model
prompt. Existing window opacity and security permissions are unchanged.
