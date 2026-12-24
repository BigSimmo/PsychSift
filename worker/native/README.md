# Native security backports

The worker builds util-linux, Tesseract, ncurses and libxml2 from exact Debian source
versions, with pinned upstream security patches applied through quilt. Source
downloads retain APT's signed repository checks; a pinned DSC hash then binds
the source archives and Debian packaging. Each patch is checked before building.
Local revisions append `+psychsift1`; upstream versions are never relabelled.

Separate Docker stages run the ordinary Debian package build and its tests.
Only the declared runtime `.deb` files are copied into the runner. Their source,
version, package hashes, patch identities and test commands are retained under
`/usr/share/psychsift/native-security/`. Installed package versions and source
versions must match those receipts, including Debian's binary epochs. Existing
Python locks, model identities, legacy OCR and archive support remain unchanged.

- util-linux: upstream stable fixes for CVE-2026-76642, CVE-2026-78408 and
  CVE-2026-78410, including their required path-pinning prerequisites. Related
  loop-device and canonicalization fixes already present in Debian are preserved.
  The local openat2 fallback uses Linux's correct `0x04` no-symlinks flag;
  a compiled probe checks normal files, leaf/ancestor symlinks and escapes.
  The 2.41 source lacks CVE-2026-78409's vulnerable restricted-user path; this is
  an independently examined boundary, not a backport patch. Debian still publishes
  no fixed version, so the remaining scan finding is accepted as a time-limited
  unfixed-debian row below. Privileged exploit reproduction requires a suitably
  isolated, capable test environment.
- Tesseract: six upstream deserialization repairs, with explicit older-source
  adaptations recorded in its manifest. A local correction validates vector
  counts before publishing them to cleanup state. Adapted-template readers restore
  owned pointers before checking raw reads, reject incomplete nested records, and
  clean up reconstructed lists/configurations normally. The ordinary Debian OCR test,
  15 unchanged upstream cases, two vector cleanup cases, 19 adapted-template
  ownership controls and 11 numeric-deserializer controls remain required.
  The CLI and library are rebuilt together; general
  compatibility with arbitrary external C++ consumers is not asserted.
- ncurses: the upstream infocmp `-i` bounds repair for CVE-2025-69720. The
  full-size synthetic long-capability test and ordinary control run against the
  built executable. Optional ASan mode requires an instrumented executable;
  ordinary hardened execution is not described as sanitizer coverage.
- libxml2: five upstream bounds/option-propagation repairs are adapted to the
  actual 2.9.14 implementation, keeping its existing `.so.2` ABI. The empty-URI
  guard for CVE-2026-86139 is already present and receives no invented patch.
  The normal Debian tests and a focused, network-free XInclude options/control
  harness run against the newly built library. Multi-gigabyte overflow-trigger
  reproduction remains separate evidence; ordinary XML smoke is not proof of
  every overflow guard. The Python SAX binding also receives the exact upstream
  CVE-2026-74860 reference-count repair, with 32 enumeration ownership controls
  against the built extension. CVE-2026-6653 uses the byte-identical Ubuntu 2.9.14
  security patch (upstream 463bbeec, "Rework entity amplification checks"). It
  only appends fields to the library-allocated `xmlEntity` and
  `xmlParserInput` structs; exported symbols and the SONAME are unchanged. In
  this image libxml2's system consumer is libarchive (pulled in by Tesseract),
  which uses the reader APIs and never allocates those structs; the Python venvs' lxml wheels bundle their own copy.

The final image also runs its existing Python/OCR/clinical fixtures and runtime
validator, both venv dependency checks and a bounded offline conversion of a
synthetic raster PDF through the actual Docling/Tesseract configuration as UID 1000. No paid provider or production queue is used.

The historical detailed report attributed 60 package/CVE entries to these four
source families. That includes repeated source advisories, an unaffected
util-linux branch and two unresolved libxml2 advisories. It is not evidence of
60 independent exploitable paths, a current-image count, or 60 resolved findings.

Keep the complete image scan. A Debian advisory with no published fixed version
can continue to flag an honestly labelled local backport, so the CVEs these
backports patch are listed in `scripts/trivy-suppressions.json` by exact image,
package, installed version and CVE. Any rebuild, version bump or Debian update
resurfaces them. CVE-2026-86139 is fixed in the pinned Debian libxml2 and is no
longer reported. The 46 accepted HIGH and CRITICAL worker-image findings are suppressed until 1 February 2027
as exact-match, time-limited `unfixed-debian` rows: Debian trixie has no fixed package. The
owner first accepted 30 of them until 3 January 2027 and on 24 December 2026 renewed
those and accepted 16 more, all to 1 February 2027. Those rows expire
on 2027-02-01T00:00:00Z and already stop applying if Trivy reports a non-empty
fixed version or the installed package version changes. They are listed below.
Suppressed and remaining per-CVE diagnostics go to stderr in the CI log, the
retained report stays unfiltered, and stdout keeps the strict aggregate scan
records (with a `SUPPRESSED=` count).

## Accepted unfixed Debian advisories

Re-checked 4 December 2026 against main Docker image build `46935653031`
(2 December 2026, `clinical-kb-worker:ci`, `HIGH=33 CRITICAL=1 SUPPRESSED=49`)
and the Debian security tracker plus `sources.debian.org` on that date. Worker
image inputs (`Dockerfile.worker`, Python locks, `scripts/trivy-suppressions.json`)
were unchanged on `main` between that scan and this recording. Every remaining
finding still has an empty Trivy fixed version, and Debian `trixie` /
`trixie-security` still publish no fixed package. Two earlier HIGH findings are
not listed here: CVE-2026-86139 is fixed in the pinned Debian libxml2, and
CVE-2026-36849 no longer appears in the HIGH/CRITICAL worker report (Debian
marks it `ignored` for trixie). CVE-2026-137992 on libexpat1 `2.9.0-1~deb13u1` appeared on the #3951 container rescan (4 December 2026) with an empty Trivy fixed version and was added to the same accepted list. libx11-xcb1 (CVE-2026-88806) left the image with libgl1 and the Mesa stack after the worker switched to opencv-python-headless, so that suppression row was removed. libx11-6, libx11-data, and libxrender1 remain because tesseract-ocr depends on libcairo2, which depends on libx11-6 and libxrender1. On 5 December 2026 Debian published OpenSSL `3.5.10-1~deb13u1`, which fixes CVE-2026-107494 and CVE-2026-124709; both images now pin that version, and the six worker plus two app suppression rows for those CVEs on libssl3t64, openssl, and openssl-provider-legacy were removed rather than renewed.

CVE-2026-91094 on dpkg `1.22.22` appeared after the glibc upgrade in #3992 (15 December 2026) with an empty Trivy fixed version. Debian marks it `no-dsa` (minor) for trixie and fixes it only in dpkg `1.23.12` (forky and sid). The flaw is in unpacking 3.0 (quilt) source packages, which `dpkg-source` does through `libdpkg-perl`. The worker installs only the `dpkg` binary package, and `Dockerfile.worker` fails the build if `dpkg-dev`, `libdpkg-perl` or `dpkg-source` is present, so the row's reasoning stays checked. CVE-2026-119586 on libsqlite3-0 `3.46.1-7+deb13u2` appeared on the same rescan (16 December 2026). It is command injection through the `sqlite3` shell's `.recover` output, not a library flaw. Debian marks it `no-dsa` (minor) for trixie and fixes it only in `3.55.0-1` (sid). The worker has no `sqlite3` shell, and the same build step fails if the `sqlite3` package or command appears.

Each row is an exact image, package, installed version and CVE match in
`scripts/trivy-suppressions.json`. Each row's reason is in that file. Expiry:
`2027-02-01T00:00:00Z`.

Re-checked for the renewal: installed versions and empty fixed versions against
main Docker image run `51401921778` (23 December 2026), and on 22 December against
the Debian security tracker: no row has a fixed package in
`trixie` or `trixie-security`. Most are fixed in Debian unstable only;
CVE-2026-137992 is open everywhere. Two cases differ:

- libxml2 (CVE-2026-6653): `trixie-backports` does have a fix, 2.15.4. It ships
  as `libxml2-16` (`libxml2.so.16`), so it is not a drop-in for the
  `libxml2.so.2` this image uses. Our `+psychsift1` build already carries the
  patch (see above; pinned in `components/libxml2.json`), and the row remains
  because Trivy still flags the version from the open `trixie` entry.
- The two libcurl4t64 rows: the installed 8.23.0 (from `trixie-backports`) is
  outside curl's published affected range, and Trivy flags it only because the
  `trixie` entry is open.

The 16 rows accepted on 24 December 2026 cover glibc (CVE-2026-146838), krb5
(CVE-2026-137717, CVE-2026-144713, CVE-2026-144715) and sqlite3 (CVE-2026-154739,
CVE-2026-154740). Main Docker image run `51401921778` reported all 16 with an empty
fixed version, and the Debian security tracker listed no fixed `trixie` or
`trixie-security` package on 24 December 2026.

| Package          | Installed version                               | CVE             | Severity |
| ---------------- | ----------------------------------------------- | --------------- | -------- |
| bsdutils         | 1:2.41.5-0+deb13u1+psychsift1                   | CVE-2026-78409  | HIGH     |
| libacl1          | 2.3.2-2+b1                                      | CVE-2026-54369  | HIGH     |
| libblkid1        | 2.41.5-0+deb13u1+psychsift1                     | CVE-2026-78409  | HIGH     |
| libcurl4t64      | 8.23.0-2~bpo13+1                                | CVE-2026-12064  | HIGH     |
| libcurl4t64      | 8.23.0-2~bpo13+1                                | CVE-2026-8458   | HIGH     |
| libexpat1        | 2.9.0-1~deb13u1                                 | CVE-2026-113351 | HIGH     |
| libexpat1        | 2.9.0-1~deb13u1                                 | CVE-2026-115506 | HIGH     |
| libexpat1        | 2.9.0-1~deb13u1                                 | CVE-2026-117610 | HIGH     |
| libexpat1        | 2.9.0-1~deb13u1                                 | CVE-2026-118370 | HIGH     |
| libexpat1        | 2.9.0-1~deb13u1                                 | CVE-2026-137992 | HIGH     |
| liblastlog2-2    | 2.41.5-0+deb13u1+psychsift1                     | CVE-2026-78409  | HIGH     |
| libmount1        | 2.41.5-0+deb13u1+psychsift1                     | CVE-2026-78409  | HIGH     |
| libsmartcols1    | 2.41.5-0+deb13u1+psychsift1                     | CVE-2026-78409  | HIGH     |
| libsqlite3-0     | 3.46.1-7+deb13u2                                | CVE-2026-119373 | HIGH     |
| libsqlite3-0     | 3.46.1-7+deb13u2                                | CVE-2026-119374 | HIGH     |
| libsqlite3-0     | 3.46.1-7+deb13u2                                | CVE-2026-119379 | HIGH     |
| libsqlite3-0     | 3.46.1-7+deb13u2                                | CVE-2026-119586 | HIGH     |
| libsystemd0      | 257.13-1~deb13u1                                | CVE-2026-16742  | HIGH     |
| libtiff6         | 4.7.0-3+deb13u3                                 | CVE-2026-52490  | HIGH     |
| libudev1         | 257.13-1~deb13u1                                | CVE-2026-16742  | HIGH     |
| libuuid1         | 2.41.5-0+deb13u1+psychsift1                     | CVE-2026-78409  | HIGH     |
| libx11-6         | 2:1.8.12-1                                      | CVE-2026-88806  | HIGH     |
| libx11-data      | 2:1.8.12-1                                      | CVE-2026-88806  | HIGH     |
| libxml2          | 2.12.7+dfsg+really2.9.14-2.1+deb13u3+psychsift1 | CVE-2026-6653   | CRITICAL |
| libxrender1      | 1:0.9.12-1                                      | CVE-2026-88807  | HIGH     |
| login            | 1:4.16.0-2+really2.41.5-0+deb13u1+psychsift1    | CVE-2026-78409  | HIGH     |
| mount            | 2.41.5-0+deb13u1+psychsift1                     | CVE-2026-78409  | HIGH     |
| dpkg             | 1.22.22                                         | CVE-2026-91094  | HIGH     |
| perl-base        | 5.40.1-6+deb13u1                                | CVE-2026-9538   | HIGH     |
| util-linux       | 2.41.5-0+deb13u1+psychsift1                     | CVE-2026-78409  | HIGH     |
| libc-bin         | 2.41-12+deb13u6                                 | CVE-2026-146838 | HIGH     |
| libc6            | 2.41-12+deb13u6                                 | CVE-2026-146838 | HIGH     |
| libgssapi-krb5-2 | 1.21.3-5+deb13u2                                | CVE-2026-137717 | HIGH     |
| libgssapi-krb5-2 | 1.21.3-5+deb13u2                                | CVE-2026-144713 | HIGH     |
| libgssapi-krb5-2 | 1.21.3-5+deb13u2                                | CVE-2026-144715 | HIGH     |
| libk5crypto3     | 1.21.3-5+deb13u2                                | CVE-2026-137717 | HIGH     |
| libk5crypto3     | 1.21.3-5+deb13u2                                | CVE-2026-144713 | HIGH     |
| libk5crypto3     | 1.21.3-5+deb13u2                                | CVE-2026-144715 | HIGH     |
| libkrb5-3        | 1.21.3-5+deb13u2                                | CVE-2026-137717 | HIGH     |
| libkrb5-3        | 1.21.3-5+deb13u2                                | CVE-2026-144713 | HIGH     |
| libkrb5-3        | 1.21.3-5+deb13u2                                | CVE-2026-144715 | HIGH     |
| libkrb5support0  | 1.21.3-5+deb13u2                                | CVE-2026-137717 | HIGH     |
| libkrb5support0  | 1.21.3-5+deb13u2                                | CVE-2026-144713 | HIGH     |
| libkrb5support0  | 1.21.3-5+deb13u2                                | CVE-2026-144715 | HIGH     |
| libsqlite3-0     | 3.46.1-7+deb13u2                                | CVE-2026-154739 | HIGH     |
| libsqlite3-0     | 3.46.1-7+deb13u2                                | CVE-2026-154740 | HIGH     |

## Pinned Debian sources

`build_security_debs.py` runs `apt-get source <source>=<source_version>` and checks
the `.dsc` hash, so each backport is pinned to one exact Debian source. Every
`+psychsift1` package and its exact-match entries in
`scripts/trivy-suppressions.json` must be retired when Debian ships the fix.

| Source     | Pinned Debian version                | Built as                                        | CVEs patched here                                                                                             | Drop when                                                                                                                                   |
| ---------- | ------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| util-linux | 2.41.5-0+deb13u1                     | 2.41.5-0+deb13u1+psychsift1                     | CVE-2026-76642, CVE-2026-78408, CVE-2026-78410                                                                | trixie-security ships a util-linux fixing all three                                                                                         |
| tesseract  | 5.5.0-1                              | 5.5.0-1+psychsift1                              | CVE-2026-73066, CVE-2026-88047, CVE-2026-88048, CVE-2026-88051, CVE-2026-88052, CVE-2026-88053                | trixie(-security) ships a tesseract fixing all six                                                                                          |
| ncurses    | 6.5+20250216-2                       | 6.5+20250216-2+psychsift1                       | CVE-2025-69720                                                                                                | trixie(-security) ships an ncurses fixing it                                                                                                |
| libxml2    | 2.12.7+dfsg+really2.9.14-2.1+deb13u3 | 2.12.7+dfsg+really2.9.14-2.1+deb13u3+psychsift1 | CVE-2026-6653, CVE-2026-74860, CVE-2026-86138, CVE-2026-86140, CVE-2026-86142, CVE-2026-86143, CVE-2026-86144 | trixie-security ships a libxml2 fixing all seven (Debian marks CVE-2026-6653 `no-dsa` for trixie, so it may only arrive in a point release) |

Version-ordering risk (checked with `dpkg --compare-versions`):

- util-linux and libxml2 already carry `+deb13uN`; Debian's next `+deb13u(N+1)`
  sorts **above** `+psychsift1`, so apt would replace our build (possibly
  without our patches) if anything upgrades it.
- tesseract and ncurses have no `+deb13uN` yet; Debian's first security update
  (`5.5.0-1+deb13u1`, `6.5+20250216-2+deb13u1`) sorts **below** `+psychsift1`,
  so apt will **not** pull Debian's security fix while our build is installed.
- Once Debian supersedes a pinned version, the live deb.debian.org indexes stop
  listing it. `Dockerfile.worker` therefore also reads source indexes from the
  immutable `snapshot.debian.org/archive/debian/20261021T000000Z` (which lists
  all four pinned versions), so `apt-get build-dep`/`apt-get source
<source>=<version>` keep resolving and the `.dsc` hash still pins the bytes.
  The build no longer breaks when Debian moves on, so the check below is what
  keeps Debian's own fixes from being missed. Move the snapshot timestamp
  forward only when rebasing a component onto a newer Debian version.

Check for newer Debian versions before each worker release, for example
`curl -s https://sources.debian.org/api/src/<source>/ | jq -r '.versions[] | .version + " " + (.suites|join(","))' | head`
or `rmadison -s trixie,trixie-security <source>`. When a row is retired, delete
the component JSON, patches, regression script, Dockerfile stage and matching
suppressions together; the suppression tests fail if they drift apart.
