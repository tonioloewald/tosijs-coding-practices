# Licensing — the defaults, with no gotchas

The owner's defaults for everything published, so the question doesn't recur and nobody
adopting our work has to wonder what the catch is. A project's own `CLAUDE.md` may diverge
only where the owner has said so.

## The defaults

| What | Licence | SPDX |
| --- | --- | --- |
| **Code:** source, build scripts, tools, templates, shipped JS | Apache License 2.0 | `Apache-2.0` |
| **Content:** docs and other prose, icons and images other than logos, 3D models, textures, sounds, sample data, and the code samples in docs and demos | CC0 1.0 Universal (public-domain dedication) | `CC0-1.0` |
| **Logos:** our projects' logos and their source files | Creative Commons Attribution 4.0 (credit required) | `CC-BY-4.0` |
| **What people make with our tools:** exports, generated files, saves | Theirs. We claim nothing in it | — |

- **Apache for code because of patents.** Every contributor grants a patent licence, and anyone
  who sues claiming the code infringes their patent loses it. The owner opposes software
  patents; MIT and BSD say nothing about them. **It applies whether or not anything in the
  code is patent-worthy** (owner): the point is the grant and one licence across the
  ecosystem, so nobody has to check which licence a repo uses, not the novelty of the code.
- **CC0 for content because it asks nothing.** No attribution, no notice to carry, no
  share-alike: an icon or a paragraph goes into anything, commercial or not.
- **CC BY for logos because credit is the floor** (owner, 2026-12-02: "retain acknowledgement
  for logos at minimum"). A logo still goes into anything, commercial or not, with a credit
  line. CC0 can't be withdrawn, so a logo dedicated by mistake stays dedicated: decide a logo's
  licence before it is pushed.
- **Code samples in docs are content.** Pasting a snippet from a docs page carries no Apache
  notice obligation. The published docs site counts as content even where its pages are
  generated from comments in code.
- **Contributions come in on the same terms:** code under Apache-2.0 (its §5 says so), content
  under CC0. Say so in `CONTRIBUTING.md` where a repo has one.

## What the defaults don't cover

- **Third-party material keeps its own licence.** A CC0 repo can still carry a CC BY asset or
  an MIT dependency; review lens 10 ([`review.md`](review.md) "Rights") keeps each one
  recorded, allowed and on the acknowledgements page.
- **Names and marks.** CC BY 4.0 (§2(b)(2)), CC0 (§4a) and Apache (§6) all leave trademarks
  alone: the files are usable, passing something off as ours isn't. Say it plainly where a
  logo ships, so it doesn't read as a catch.
- **A starter template hands over nothing of ours.** A scaffold that clones a repo gives the
  new project our code, not our identity: replace our logos with a placeholder, drop our
  `author`, `license` and package fields, write the project its own README, and keep our
  `LICENSE` with the code it covers under its own name (`LICENSE-<repo>`), so `LICENSE` is free
  for their choice. Test it against the repo's `LICENSE-LOGOS`, so a new logo can't slip
  through.
- **Private and commercial repos** have no default until the owner publishes them; then these
  apply unless the owner says otherwise.
- **Creative works** (books, stories, blog posts) are not project content. The owner licenses
  each one.
- **A repo on MIT or BSD moves to Apache-2.0 at its next release** (owner). You don't need to
  ask. Versions already published keep the licence they shipped with, so say so in the
  CHANGELOG: "Licence: Apache-2.0 from this version; earlier versions remain MIT." Replace
  `LICENSE` with [`templates/LICENSE`](../templates/LICENSE), set `"license": "Apache-2.0"`,
  and add `LICENSE-CONTENT` and the README section below if they're missing.
- **Outside contributors don't stop the switch; they keep their notice.** Code someone else
  wrote came in under the old licence, and only they can relicense it. Check
  `git shortlog -sne`. If anyone other than the owner and the agents appears, switch anyway:
  MIT and BSD let their code sit inside an Apache-2.0 project as long as its notice is kept.
  Keep the old licence text as `LICENSE-MIT.md` or `LICENSE-BSD.md`, covering the code as of
  the last release under it, and point to it from `NOTICE` and the README. Apache's patent
  grant won't cover those earlier contributions; getting the contributors' agreement is the
  only way to make the whole codebase Apache-only. — seen in: bindinator.js (BSD-3, two
  outside contributors)

## Stating it in a repo

- **`LICENSE`**: the Apache 2.0 text ([`templates/LICENSE`](../templates/LICENSE)), and
  `"license": "Apache-2.0"` in `package.json`.
- **`LICENSE-CONTENT`**: the CC0 legal code ([`templates/LICENSE-CONTENT`](../templates/LICENSE-CONTENT)).
  Every repo with docs has content, so nearly every repo has both files.
- **`LICENSE-LOGOS`** in a repo with a logo of ours: a short notice, not the legal code. It
  names CC BY 4.0 and links its legal code, gives the credit line ("<name> logo by <holder>,
  CC BY 4.0"), lists each logo file, names any marks in the repo that aren't ours, and says no
  licence there covers names or marks.
- **A "Licence" section in the README**, worded like this:

  > Code is [Apache-2.0](LICENSE). Documentation, images, icons, models and other content,
  > including the code samples in the docs, are [CC0 1.0](LICENSE-CONTENT): public domain,
  > no attribution needed. The exception is the logos: they are [CC BY 4.0](LICENSE-LOGOS),
  > so use them freely, but credit them. Third-party material keeps its own licence (see the
  > acknowledgements). What you make with it is yours.

- **List `LICENSE-CONTENT` in `files`** when the package ships content (icons, images, docs).
  npm packs `LICENSE` without being asked but drops `LICENSE-CONTENT` unless `files` names it.
  The same goes for `LICENSE-LOGOS` when the package ships a logo or its README links the file.
- **A repo with no `LICENSE` is all rights reserved,** whatever its README implies. A public
  repo without one is a finding.

— asked by: Tonio (owner) · seen in: dramatis3d (asset licences carried into exports),
tosijs-coding-practices and tosijs-native (public with no LICENSE), tosijs-platform (logos
under CC0 for a day before the owner said no; its starter template handed new projects our
logos, author and licence: 5bd9c8e..b0576cc)
