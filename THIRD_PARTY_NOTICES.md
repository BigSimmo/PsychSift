# Third-party notices and ownership boundary

_Last reviewed: 2026-12-02 — verified against current repository state._

The root [`LICENSE`](LICENSE) reserves rights only in material owned by or
validly assigned to the Repository Owner. It does not claim ownership of the
third-party material described below.

This inventory is a provenance aid, not a complete licence report or legal
opinion. An adjacent or upstream copyright notice or licence controls the
material to which it applies. Nothing in the root `LICENSE` withdraws rights
granted by a third-party licence, and the Repository Owner cannot grant rights
in material it does not own or control.

## Embedded licensed material

- `src/fonts/` includes the Geist font files. They are distributed under the
  SIL Open Font License 1.1 in [`src/fonts/OFL.txt`](src/fonts/OFL.txt), including
  its reserved-font-name conditions.
- `.claude/cloud-profile/skills/discernment-nudge/`,
  `.claude/cloud-profile/skills/security-best-practices/`, and
  `.claude/cloud-profile/skills/security-threat-model/` include material
  distributed under the Apache License 2.0. Their adjacent `LICENSE.txt` files
  contain the controlling notices.
- `.claude/cloud-profile/skills/security-review/` includes material derived
  from the OWASP Cheat Sheet Series and distributed under the Creative Commons
  Attribution-ShareAlike 4.0 International licence. Its adjacent `LICENSE`
  contains the controlling notice and attribution.

## Official forms, publications, and source material

- `public/forms-pdf/` contains official Western Australian Mental Health Act
  forms.
- `data/forms-page-snapshot.json`, `data/mha-2014-sections.source.json`, and
  related source datasets contain or describe text and metadata derived from
  official publications.

Copyright and other rights in an official form, publication, excerpt, logo, or
source record remain with the State, the Chief Psychiatrist of Western
Australia, or another identified publisher or rightsholder as applicable.
Repository-owned annotations, software, and any protectable original selection
or arrangement are separate from the underlying source material.

No statement in this repository represents that government material is free of
copyright, that a statutory licence or exception applies to every use, or that
the Repository Owner can authorise reuse of that material.

## Dependencies and service identifiers

- `package.json` and `package-lock.json` identify third-party packages under
  licences including MIT, Apache-2.0, BSD, ISC, MPL-2.0, LGPL, Creative Commons,
  and other terms. Each package's own licence and notice control. The lockfile
  is not a substitute for preserving required notices in a distribution.
- Python and worker dependencies identified by the repository's requirements
  and lock material remain under their respective upstream terms.
- Names, logos, icons, and marks used to identify GitHub, OpenAI, Anthropic,
  Supabase, Vercel, Google, Microsoft, and other products or services remain the
  property of their respective owners. Their presence does not imply
  sponsorship or transfer trade-mark rights to the Repository Owner.

## Distribution responsibility

Anyone lawfully distributing a build or permitted copy must independently
identify the material actually included, preserve all required copyright and
licence notices, provide corresponding source or relinking rights where a
licence requires them, and satisfy attribution, share-alike, patent,
trade-mark, and other applicable conditions.

Report a missing or inaccurate notice privately using [`SECURITY.md`](SECURITY.md).
