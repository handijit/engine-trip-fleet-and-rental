# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/). Nothing is published before 1.0.0.

## [Unreleased]

### Added

- The engine's frame: its entries, the settings table, the shared operations (settings, first
  start, search, transfer, sample, reports, outputs), the program shell and the host.
- The cards and accounts of domain-party; a merge of two cards moves every row that names the one
  that goes, and a test proves it over the file's own tables (`auditPartyMerge`).
- Requires @handijitcom/engine-kit ^2.2.2 and @handijitcom/app-kit ^7.2.2.
