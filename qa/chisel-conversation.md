# Chisel conversational work mode — local verification, 18 November 2026

The interactive agent accepts a text reply or validated tool calls. Initial automation plans retain their strict action requirement. Native models receive conversation roles, matching tool-call/result history, and enabled tool schemas without an application identity/date/persona prompt. Legacy runtimes retain their compact structured protocol, with an optional response field.

The view retains user messages, responses, verified action outputs, failures and cancellation state. Native text deltas display during generation. Unchanged progress polls do not scroll the view or rewrite history; scrolling up pauses automatic following. Progress is expandable; approvals/questions stay inside the conversation. Model startup is checked before opening a run. A failed load does not silently select another model. Conversation state uses the existing encrypted event store and device ownership checks. Compaction changes active context while preserving the visible transcript.

Download cards come from successful authorized file operations or declared Python outputs, including verified document read-back. Downloads require the matching run owner, a recorded artifact, unchanged file metadata, a canonical non-symlink replacement path, and current filesystem policy. Images and PDFs have preview controls. Text replies are explicitly labelled as having used no tools, and do not overwrite the execution tracker or produce task-completed notifications.

## Checks

- The interactive socket delivers native reply text, no fabricated tasks, and no completion notification for a greeting.

- Full engine suite on the isolated publication snapshot: 1,366 passed, three skipped.
- Frontend suite: 266 passed, including greetings, live text, follow-up file evidence, reload, model-load failure, denied actions, confirmed/failed cancellation, and artifact cards.
- Production frontend build passes. Targeted Python lint and whitespace checks pass.
- Isolated Chromium rendered desktop (1360 × 860) and phone (390 × 844), with no page errors or horizontal overflow. The preview engine was a fixture, not live model inference.
- Existing tool tests create, edit, read, and list real temporary files and generate/read PDF, Word, and spreadsheet documents with real libraries. Model decisions in these tests are controlled fixtures.

Screenshots and the isolated Mac build source are retained locally outside this repository. The isolated build excludes the unrelated pending Terms edits. The update is installed locally. Live Qwen3.5 9B MLX checks passed for the original greeting, approved file creation/read-back, a follow-up edit, and one-page PDF generation/verification. The text file and PDF were independently inspected on disk. Qwen3.8 27B GGUF reproduced HTTP 500 on a plain greeting without tools; native logs identify Metal GPU out-of-memory. That large-model memory limitation is not claimed fixed. Windows/Linux runtime execution and a public installer release are not implied by these checks.

Live GGUF verification also passed with Qwen3.5 4B: the model read the PDF, recovered from an initial Python API error using the actual tool result, and reported the independently verified text. This is a small live workflow check, not a guarantee of every model's planning quality.

The final installed Mac build renders the real PDF page with visible `beta` text using a bundled PDF.js canvas renderer, replacing a blank native-plugin iframe. Production-dependency audit returned zero advisories. The renderer and worker are loaded only when a PDF preview is requested.
