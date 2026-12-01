# Research outputs and rules

Everything printed on a shirt must be documented. This folder holds the research that feeds
`src/data/catalog/*.json`. Research agents write JSON here; `scripts/build-catalog.mjs` merges
the verified files into the catalog.

```
research/quotes/<slice>.json            draft from a quote researcher
research/quotes/<slice>.verified.json   final, after an independent fact-check
research/d9/<slice>.json                draft founder roster and organization data
research/d9/<slice>.verified.json       final, after fact-check
research/portraits/<personId>.json      provenance for each downloaded portrait
research/portraits/manifest.json        processed portrait masks ready for the catalog
```

## Source rules

Acceptable sources: primary documents (speeches, letters, books, transcripts, recordings),
archives (Library of Congress, National Archives, university special collections), museums
(Smithsonian, National Museum of African American History and Culture), government sites
(National Park Service, congress.gov, NASA), universities, established publishers and reputable
news organizations, the person's own foundation or estate, and the organization's official site.

Not acceptable as the cited source: quote aggregators (BrainyQuote, Goodreads, AZQuotes,
QuoteFancy, Quotes.net and similar), Wikiquote, Pinterest, merchandise sites, unattributed blogs,
social media posts from unrelated accounts, AI-generated pages. Wikiquote and Wikipedia may be
used to locate an original citation; cite the original or a reputable reproduction of it.
Wikipedia is acceptable for a bio fact only when no institutional source is available.

## Quote rules

- `text` is the exact documented wording. Typographic apostrophes (’) and quotes are fine.
- `type`:
  - `personal`: the person's own words, verbatim, as a complete statement (it may be one
    sentence taken from a longer passage, as long as no words are changed).
  - `excerpt`: a fragment of a longer sentence, or a title or line from a published work
    (poem, song, book, speech title). Store excerpts as shown on the approved designs, with a
    source that gives the full context, and put the fuller passage in `context`.
  - `organization-slogan`: an organization's official motto or slogan. Never has a `personId`.
- The mockup line for each person is checked first:
  - `verified-exact`: same words as the source (ignoring capitalization, curly or straight quote
    marks, and final punctuation).
  - `verified-minor-variance`: same words, small punctuation or capitalization differences. Use
    the source's wording in `text`.
  - `documented-different-wording`: the documented words differ (for example "given" versus
    "granted"). The catalog uses the documented words; the printed mockup text is recorded for
    the owner.
  - `unverified`: no acceptable source found. Not cataloged.
  - `misattributed`: evidence shows someone else said it. Not cataloged.
- Up to two additional documented quotes per Black History person, short enough for a shirt
  (ideally 110 characters or fewer), verbatim and well sourced.
- Quote IDs: `<personId>-<two to five word slug>`, lowercase kebab-case ASCII.

## Quote research file schema

```json
{
  "slice": "bh-1",
  "people": [
    {
      "personId": "james-baldwin",
      "displayName": "James Baldwin",
      "born": 1924,
      "died": 1987,
      "role": "Writer and essayist",
      "bio": "One to three factual sentences. No em dashes.",
      "bioSourceUrl": "https://...",
      "mockupQuote": {
        "printedText": "Exactly as printed on the collage",
        "status": "verified-exact",
        "documentedText": "Exact wording at the source",
        "notes": "What differs, if anything"
      },
      "quotes": [
        {
          "id": "james-baldwin-see-what-you-do",
          "text": "Exact documented wording",
          "type": "personal",
          "sourceUrl": "https://...",
          "sourceTitle": "Work or speech, date",
          "context": "Where and when. For excerpts, the fuller passage.",
          "onApprovedDesign": true,
          "evidence": "Verbatim snippet copied from the source page",
          "sourceKind": "primary"
        }
      ],
      "featuredQuoteId": "james-baldwin-see-what-you-do",
      "noQuoteNote": null
    }
  ]
}
```

The verified file has the same shape plus, on each kept quote,
`"verification": { "verdict": "confirmed" | "corrected", "checkedUrl": "...", "notes": "..." }`
and a top-level `"rejected": [{ "personId", "text", "reason" }]` list.

## Divine Nine roster file schema

```json
{
  "slice": "d9-a",
  "organizations": [
    {
      "id": "alpha-phi-alpha",
      "legalName": "Alpha Phi Alpha Fraternity, Inc.",
      "foundingDate": "1906-12-04",
      "foundedAt": "Cornell University, Ithaca, New York",
      "founderGroupName": "Seven Jewels",
      "colors": [{ "name": "Black", "hex": "#1C1C1C" }, { "name": "Old Gold", "hex": "#C9A24A" }],
      "officialSiteUrl": "https://...",
      "founderRosterUrl": "https://...",
      "slogans": [
        {
          "id": "alpha-phi-alpha-motto",
          "text": "Exact official wording",
          "label": "Alpha Phi Alpha motto",
          "sourceUrl": "https://...",
          "sourceTitle": "...",
          "evidence": "Verbatim snippet"
        }
      ]
    }
  ],
  "founders": [
    {
      "personId": "eugene-kinckle-jones",
      "displayName": "Eugene Kinckle Jones",
      "organizationId": "alpha-phi-alpha",
      "born": 1885,
      "died": 1954,
      "role": "One of the Seven Jewels of Alpha Phi Alpha",
      "bio": "One to three factual sentences. No em dashes.",
      "bioSourceUrl": "https://...",
      "founderSourceUrl": "https://... (official roster)",
      "evidence": "Snippet from the roster showing the name",
      "quotes": []
    }
  ]
}
```

- Founder names follow the organization's own official spelling.
- Founders already in `src/data/catalog/people.json` keep their existing `personId`.
- New IDs: kebab-case ASCII of the display name without periods. If an ID is already taken,
  append the organization's short form (for example `-iota`).
- Slogan labels use the organization's own term ("motto" or "slogan"), except Sigma Gamma Rho,
  which the owner asked to label "Sigma Gamma Rho slogan".

## Portrait provenance schema (`research/portraits/<personId>.json`)

```json
{
  "personId": "frederick-douglass",
  "status": "accepted",
  "file": "assets-src/portraits/original/frederick-douglass.jpg",
  "sourcePage": "https://commons.wikimedia.org/wiki/File:...",
  "originalSource": "Library of Congress, Prints and Photographs Division",
  "author": "Unknown",
  "date": "c. 1879",
  "license": "Public domain",
  "licenseEvidence": "Commons extmetadata LicenseShortName = Public domain; reason: published before 1931",
  "credit": "Library of Congress, Prints and Photographs Division",
  "notes": "Head and shoulders, three-quarter view",
  "rejectReason": null
}
```

Only public domain or CC0 images are accepted. No living people. Originals are at least
600x800; a smaller one (never under 300x450) needs an extra `lowResolutionReason` field saying
why it is acceptable (see `docs/portrait-pipeline.md`).
