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
- Every table of the engine in one first migration, and the pure rules of a rental: its days and
  steps of length, availability, extension, drivers, late return and the casco deductible.
- Customers with their identity, licence and risk; vehicles with their papers, km, expenses,
  damage sketch and maintenance plans; the price list with its seasons, draft and bulk rise.
- The gallery's stock: own, shared and consigned vehicles, their cost and days, who asked, the
  listing's text and file, the introduction card and the consignment slip.
- Requires @handijitcom/engine-kit ^2.5.0, @handijitcom/app-kit ^7.6.0, @handijitcom/data ^2.11.1 and
  @handijitcom/domain-attachment ^1.7.0: a backup is taken at close and carries every attached file.
