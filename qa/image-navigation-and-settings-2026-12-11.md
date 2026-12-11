# Generated image navigation and chat settings

The image result column formerly allowed the image's intrinsic height to crowd
out All images and the save controls. It now reserves space for navigation and
actions and gives the image the remaining canvas height. Previous/Next skips
jobs without a fetched image; it does not initiate generation or alter seeds.
The enlarged viewer uses the same selected job and navigation callbacks.

Chat settings formerly aligned its right edge to a left-hand trigger and lived
inside the composer's backdrop-filter stacking context. ComposerSettings portals
the panel to document.body, clamps its left edge to the chat workspace and visible
viewport, and recalculates on resize/scroll/visualViewport changes. It closes on
outside pointer, Escape and pane changes. Settings content and request parameters
are unchanged.

Verified 2026-12-11:
- 271 frontend tests pass (44 test files); lint completes with pre-existing warnings.
- Production TypeScript/Vite build passes.
- Real ImageGenerate and ChatView components in dev/ui-regressions.html, with an
  isolated synthetic engine, tested through the in-app browser at 1360x860 and
  390x844. Six distinct 576x1024 portrait images: all six navigable, first/last
  disabled appropriately, enlarged left-arrow and next controls update the
  current image, All images returns to six tiles, no horizontal overflow.
- Settings panel lies within visible bounds, is a body portal, passes hit-testing,
  and remains usable in glass mode at both sizes. No real files or models were
  changed by browser fixture checks.

The fixture is outside the production entry point. Platform installer build
results must be checked separately from browser verification.
