# Changelog

Release history reconstructed from the local project versions. No publication dates or GitHub tags are implied.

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
