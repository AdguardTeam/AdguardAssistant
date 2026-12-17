# AdGuard Assistant Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog], and this project adheres to [Semantic Versioning].

[Keep a Changelog]: https://keepachangelog.com/en/1.0.0/
[Semantic Versioning]: https://semver.org/spec/v2.0.0.html

## [Unreleased]

### Added

### Changed

- Redesigned the element-blocking popup with compact desktop and mobile
  layouts, clearer selection highlighting, and a Copy rule button
  (AG-62757).

### Deprecated

### Removed

### Fixed

### Security

## [4.4.18] - 2026-12-03

### Changed

- Raised the minimum Node.js version in `engines` to
  `^22.23.5 || ^24.22.1 || >=26.12.1` to require the Brotli fix
  (CVE-2026-111497). The first fixed releases are 22.23.4, 24.22.1, and
  26.12.1. The 22.x requirement uses 22.23.5, a later security release
  (AG-62653). This is a breaking change for consumers on earlier versions.
- Added the grants necessary for compatibility with newer CoreLibs versions
  (AG-63107).

## [4.4.18-beta.0] - 2026-12-03

## [4.4.17] - 2026-11-24

### Security

- Rule injection through the element picker: the dialog now runs in a closed
  shadow root when Shadow DOM is available, blocking URL rules are built from
  the parsed address, and a rule is saved only after a trusted user action
  (AG-62223).

## [4.4.16] - 2026-10-20

## [4.4.16-beta.0] - 2026-10-20

### Fixed

- Assistant breaking page functionality on usanetwork.com — the site is now
  excluded from the userscript.

## [4.4.15-beta.0] - 2026-09-04

## [4.4.15] - 2026-09-04

## [4.4.14] - 2026-09-03

## [4.4.14-beta.1] - 2026-09-02

## [4.4.14-beta.0] - 2026-08-31

### Fixed

- Preview dialog not shrinking on Safari when switching from the block
  element menu [#448].

## [4.4.13] - 2026-06-25

### Fixed

- Visual feedback breaking on repeated element blocking — corrupted CSS accumulation in the hide style (AG-55504).

[4.4.13]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.12...v4.4.13

## [4.4.12] - 2026-06-09

### Fixed

- "Block elements" on pages with hidden iframes. Placeholders covering the
  entire screen prevented element selection [#455].

[#455]: https://github.com/AdguardTeam/AdguardAssistant/issues/455

[4.4.12]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.3...v4.4.12

## [4.4.3] - 2026-02-24

### Added

- Support for changing the icon color based on the browser theme (light/dark) [#439].

### Changed

- Updated packages to latest stable versions [#275].

### Fixed

- Shadow at the bottom of the element picker is displayed as a white strip in Safari/Chrome dark mode [#442].

[#275]: https://github.com/AdguardTeam/AdguardAssistant/issues/275
[#442]: https://github.com/AdguardTeam/AdguardAssistant/issues/442
[#439]: https://github.com/AdguardTeam/AdguardAssistant/issues/439

[4.4.3]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.3.77...v4.4.3

## [4.3.77] - 2025-09-23

### Fixed

- AdGuard Assistant icon doesn't appear on YouTube and Google sites [#438].

[#438]: https://github.com/AdguardTeam/AdguardAssistant/issues/438
[4.3.77]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.3.75...v4.3.77

## [4.3.75] - 2025-07-29

### Fixed

- Fix broken settings screen [#433].

[#433]: https://github.com/AdguardTeam/AdguardAssistant/issues/433
[4.3.75]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.3.74...v4.3.75

## [4.3.74] - 2025-06-30

### Added

- Support of Bulgarian, Catalan, Macedonian and Thai locales.

### Changed

- Updated UI of element selector menu to match with other projects.

### Fixed

- Issue with slider dragging does not work properly on touch devices.

[4.3.74]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.3.70...v4.3.74

## [4.3.70] - 2023-06-01

### Added

- `self` type build [AdguardForMac#1246].

[4.3.70]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.3.68...v4.3.70
[AdguardForMac#1246]: https://github.com/AdguardTeam/AdguardForMac/issues/1246

[#448]: https://github.com/AdguardTeam/AdguardAssistant/issues/448
[Unreleased]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.18-beta.0...HEAD
[4.4.18]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.17...v4.4.18
[4.4.18-beta.0]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.18...v4.4.18-beta.0
[4.4.17]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.16...v4.4.17
[4.4.16]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.16-beta.0...v4.4.16
[4.4.16-beta.0]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.15-beta.0...v4.4.16-beta.0
[4.4.15-beta.0]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.15...v4.4.15-beta.0
[4.4.15]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.14...v4.4.15
[4.4.14]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.14-beta.1...v4.4.14
[4.4.14-beta.1]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.14-beta.0...v4.4.14-beta.1
[4.4.14-beta.0]: https://github.com/AdguardTeam/AdguardAssistant/compare/v4.4.13...v4.4.14-beta.0
