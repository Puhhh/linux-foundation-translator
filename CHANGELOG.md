# Changelog

Release history reconstructed from the local project versions. No publication dates or GitHub tags are implied.

## [0.8.3]
- Enable update checks and downloads through Tampermonkey using the canonical GitHub Raw URL.
- Document manual update checks and migration from earlier manual installs.

## [0.8.2]
- Remove selection-only speech from the player, text collector and SCORM message protocol.
- Keep full-lesson speech, compact mode, local voices, saved position and translation settings. Rename the preparation button to clarify its purpose.

## [0.8.1]
- Automatically minimize the read-aloud player on explicit playback start; keep fragment progress and transport controls visible.
- Expand or minimize without restarting speech, hide the main translator controls while the player is open, and restore them when closing the player.
- Limit player dimensions, align checkboxes and constrain control widths to reduce interference from course styles.
- Preserve translation and speech settings, cache and frame protocol. Local mocked Chromium checks cover playback, resizing, minimize/expand and close. Live SCORM and actual audio are not retested.

## [0.8.0]
- Add on-demand read-aloud via Web Speech API, using explicitly local voices only, with Russian and English, lesson/selection modes, and speed control.
- Prepare a bounded snapshot of text from supported documents and connected SCORM workers; start audio with an explicit play click. Skip common navigation, code and hidden content.
- Add pause/resume, previous/next, fragment seek, stop, optional highlighting and scrolling, separate player preferences and last-lesson position storage.
- Keep translation settings/cache keys and manual mode unchanged. No additional polling, observer, translation model request or network endpoint for read-aloud.
- Add five automated tests and perform a local Chromium smoke test with mocked speech synthesis. Actual system audio and live cross-origin SCORM remain unverified.

## [0.7.0]
- Default to on-demand translation, with independent opt-in automatic startup and dynamic translation.
- Migrate previous settings while resetting automatic startup and dynamic mode to off; preserve the glossary, corrections, and cache.
- Add a dedicated new-content button; skip unchanged translations and hidden text.
- Avoid creating mutation observers or iframe load watchers in manual mode; release temporary root tracking after completion.
- Coordinate frame completion and release the Translator instance after queues drain, with a one-shot 30-second fallback for unresponsive frames.
- Serialize model calls with a 75 ms gap, batch persistent cache writes, and avoid repeated layout ranking.
- Remove blur and button animations. Keep original restoration and manual corrections.
- Add mode migration, queue and worker regression tests; local mocked Chromium smoke test. Real SCORM and resource measurements remain unverified.

## [0.6.1]
- Remove original-text hover tooltips, the document-wide pointer handlers and the corresponding setting from the frame protocol.
- Preserve the original-text button, bilingual mode, Alt+click corrections, panel dragging and existing storage keys. Legacy hover preferences are ignored.
- Preserve event-driven translation and the existing model idle timeout. Add regression tests for removed functionality.

## [0.6.0]
- Replace periodic full-DOM discovery with an initial scan and mutation-driven queue of new/changed text nodes.
- Ignore the translator’s own text mutations; process iframe load events and bounded initial SCORM handshakes instead of periodic heartbeats.
- Pause new translation batches while the tab is hidden; already-started operations may finish.
- Release the local Translator instance after 60 seconds without model calls; recreate it lazily on cache misses.
- Add manual page recheck and synchronize switch visuals after backup import.
- Keep existing settings, glossary, correction and cache storage identifiers.
- Browser smoke test uses a mock Translator API; real cross-origin SCORM and energy savings still require verification.

## [0.5.4]
- Wrapped conditional and loop bodies in braces (`curly`).
- Removed assignment-returning arrow handler (`no-return-assign`).
- Retained translation logic and storage keys.
- Repository packaging: bilingual documentation, proposed MIT license, isolated helper tests and CI.

## [0.5.3]
- Accessed Translator API through `window.Translator` to address editor `no-undef` warnings.

## [0.5.2]
- Redesigned settings with grouped switches, descriptions and compact actions.

## [0.5.1]
- Removed persistent statistics and diagnostics controls; retained temporary notifications and console errors.

## [0.5.0]
- Contextual translation, editable glossary, manual corrections, visible-content prioritization, JSON backup/restore, draggable panel and extended diagnostics.

## [0.4.0]
- Technical glossary, persistent IndexedDB cache, automatic translation, bilingual mode, hover tooltips, settings and experimental SVG support.

## [0.3.0]
- Cross-origin SCORM translation broker via `postMessage`.

## [0.2.0]
- Same-origin iframe and open Shadow DOM discovery; diagnostic counters.

## [0.1.0]
- Initial local English-to-Russian translation userscript with dynamic text discovery and original-text restoration.
