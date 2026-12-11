Uncloud v0.4.41 improves generated-image browsing and chat settings on macOS Apple Silicon, Windows x64 and Linux x64.

- Generated image batches retain visible All images, Previous and Next controls with a position counter. Portrait images fit the canvas without hiding the controls or save actions.
- Enlarged batch images support Previous/Next and left/right arrow keys. All images returns directly to the batch grid. Switching images updates download and enhancement targets and resets zoom.
- Chat settings open above the application instead of beneath the navigation rail. The panel follows its trigger, stays inside the visible workspace, scrolls on smaller screens and closes on Escape or outside interaction.
- The previously local glass theme is now included, with a persistent Solid alternative and reduced-transparency fallback. Existing colours are preserved.
- Includes the conversational Chisel improvements already on main: native conversation and tool-result history without requiring a task plan for ordinary conversation.

Verification: all 271 frontend tests pass; production frontend build passes. Isolated browser checks cover a six-image portrait batch, enlarged navigation and return to grid, plus chat-settings positioning on desktop and phone-width layouts. These presentation changes do not alter model prompts, tools, generation settings or inference engines. Physical Windows and Linux UI testing was not performed locally; their installers are built and checked by GitHub Actions.
