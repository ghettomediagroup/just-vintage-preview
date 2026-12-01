# Portrait pipeline

The shirt preview prints each portrait as one flat ink color, the way a screen print works.
It does that with a CSS mask: a `div` filled with the design's ink color (`design.ink.hex`)
and masked by a halftone image of the person. Every portrait therefore ships as two masks:

| File | Used when | What carries ink |
|---|---|---|
| `public/portraits/<personId>-light.webp` | light ink on a dark garment (`inkMode: 'light-on-dark'`) | the highlights |
| `public/portraits/<personId>-dark.webp` | dark ink on a light garment (`inkMode: 'dark-on-light'`) | the shadows |

Both are 800x960 WebP files with white RGB and the alpha channel as ink coverage. They are
halftone screened with round dots on a 45 degree screen (cell 6.36 px, about 126 lines across
the frame), framed head and shoulders with the top of the head 6% from the top and the bust
running down to about 93% of the frame, and they dissolve into the garment over the bottom
quarter and toward the sides, like the printed portraits on the approved collages. Every
portrait therefore prints at the same overall size, whatever the crop of the photo.

`scripts/process-portraits.mjs` makes the masks from public domain photos, and
`scripts/build-catalog.mjs` then attaches them to the people in the catalog.

## Add a portrait

1. **Find a photo you are allowed to use.** Only public domain or CC0 images, and no living
   people (see `research/README.md`). Prefer institutional sources: Library of Congress,
   National Archives, Smithsonian, New York Public Library, university collections. On
   Wikimedia Commons, check the file's `extmetadata` (`LicenseShortName`, `Copyrighted`) and
   the license tag on the file page, and record the holding institution. A sharp head and
   shoulders or bust portrait works best, front or three-quarter view, with the face at least
   300 px wide in the original and nothing in front of the chest (microphones, hands, props
   and lettering below the chin force a tighter crop and a larger face). Originals are
   normally at least 600x800; a smaller photo (never under 300x450) is accepted only when it
   is the only public domain photo of someone on an approved design and its proof looks good,
   with the reason written in the record's `lowResolutionReason` (the tests enforce this).

2. **Save the original untouched** as `assets-src/portraits/original/<personId>.jpg`
   (`.jpeg`, `.png`, `.tif`, `.tiff` and `.webp` also work). The `personId` is the person's
   catalog ID, for example `frederick-douglass`.

3. **Write the provenance file** `research/portraits/<personId>.json` (schema in
   `research/README.md`). Only files with `"status": "accepted"` are processed. Example:

   ```json
   {
     "personId": "frederick-douglass",
     "status": "accepted",
     "file": "assets-src/portraits/original/frederick-douglass.jpg",
     "sourcePage": "https://commons.wikimedia.org/wiki/File:Frederick_Douglass_(circa_1879).jpg",
     "originalSource": "U.S. National Archives and Records Administration, NARA ID 558770",
     "author": "George Kendall Warren",
     "date": "c. 1879",
     "license": "Public domain",
     "licenseEvidence": "Commons extmetadata LicenseShortName = Public domain, Copyrighted = False; license tag PD-old-auto-expired",
     "credit": "George Kendall Warren, c. 1879. U.S. National Archives and Records Administration",
     "notes": "Seated, three-quarter length",
     "rejectReason": null
   }
   ```

   `credit`, `sourcePage` and `license` become the credit line, source link and rights
   statement shown with the portrait.

4. **Make the masks and look at them:**

   ```sh
   node scripts/process-portraits.mjs --only frederick-douglass --proof /tmp/portrait-proofs
   ```

   Open `/tmp/portrait-proofs/frederick-douglass-proof.png`. It shows the light mask in
   Vintage Cream on Washed Black and the dark mask in Brick Red on Sand at full size, plus
   four garment and ink pairings at preview size. Check that the face is recognizable, the
   top of the head sits near the top, the shoulders dissolve with no hard edge or halo, and
   the right person was cut out, with no neighbors, props, lettering or backdrop. Then
   compare it with the rest of the collection (see "Checking the results"). If anything is
   off, see "Framing corrections" below; if it cannot be made good, reject it (set
   `"status": "rejected"` with a `rejectReason` and run with `--prune`).

5. **Run the catalog build step**, which merges `research/portraits/manifest.json` into
   `src/data/catalog/people.json` as each person's `portrait` field:

   ```sh
   node scripts/build-catalog.mjs --dry-run   # report only
   node scripts/build-catalog.mjs
   ```

6. **Run the portrait tests:**

   ```sh
   npx vitest run tests/unit/portrait-masks.test.ts tests/unit/portrait-halftone.test.ts
   ```

Running `node scripts/process-portraits.mjs` with no options processes every accepted
portrait. Portraits whose inputs have not changed are skipped, so it is quick to rerun.

## What the script does

For each accepted provenance file (optionally only the `--only` IDs):

1. **Lift the subject.** `scripts/lift-subject.swift` runs Apple Vision subject lifting
   (`VNGenerateForegroundInstanceMaskRequest`, macOS 14 or later) and face detection on the
   original. When there are several foreground instances, it keeps the one under the
   largest face. The cutout is cached as `assets-src/portraits/cutout/<personId>.png`
   (stored at most 2400 px on the long side) with the detection details in
   `<personId>.json` beside it. A cached cutout is reused while it is newer than the
   original.
2. **Fall back when lifting fails.** If Vision finds no subject (or the machine cannot run
   it), the whole photo is used inside an oval vignette. The run log says so. A
   "no subject" result is remembered until you pass `--relift`.
3. **Frame head and shoulders.** The face box sets the size (face width 33% of the frame),
   the head is centered between the face and the hair outline, and the top of the head goes
   6% from the top. Without a face, the head is measured from the top of the silhouette. A
   `scale` correction applies next. Then the bust has to reach 93% of the frame: if the
   subject, the photo or an `endAt` cut line (above hands, props or lettering) ends higher,
   the frame zooms in, with the top of the head kept in place, up to 1.45x. A full bust
   matters more on the shirt than an identical face size (a short bust leaves an empty band
   above the hem and looks smaller than its neighbors), so faces range from the standard 33%
   up to about 48% of the frame width; the approved mockups print faces at about that size.
   With an early `fadeBottom` correction, the subject only has to reach the end of that fade.
   Corrections from `scripts/portrait-framing.json` (offsets, scale, `erase` and `keep`
   regions) are applied here, so removed objects cannot pull the framing. The run log notes
   each zoom, and warns when the cap left a bust short of the fade.
4. **Clean up and normalize.** Grayscale, then the cutout edge is cleaned: pixels within a
   few pixels of the outline carry background color, so they take the tone of the subject
   next to them instead, which prevents light or dark halos. `fill` regions then take the
   tone of the subject around them, which paints out thin objects in front of the body. The
   subject's tones are stretched to the full range (levels), local contrast is lifted with
   CLAHE, and the image is lightly sharpened.
5. **Make ink coverage.** Light mask: highlights print, deep shadows drop out. Dark mask:
   shadows print, highlights drop out. Both are multiplied by the cutout matte and by the
   fade (bottom quarter, sides, rounded shoulders, and any edge of the photo that falls
   inside the frame; the run log notes where that happens). With an `endAt` correction the
   bottom fade ends exactly at the cut line. Per-person `tone` and `contrast` corrections
   adjust the curves and the local contrast first.
6. **Screen and write.** The coverage is screened into round 45 degree halftone dots
   (tone calibrated, so a 30% gray prints 30% ink) and written as lossless WebP.
7. **Write the manifest.** `research/portraits/manifest.json` lists every accepted portrait
   whose masks exist, sorted by ID:

   ```json
   {
     "personId": "frederick-douglass",
     "light": "/portraits/frederick-douglass-light.webp",
     "dark": "/portraits/frederick-douglass-dark.webp",
     "alt": "Halftone portrait of Frederick Douglass",
     "credit": "U.S. National Archives and Records Administration",
     "sourceUrl": "https://commons.wikimedia.org/wiki/File:Frederick_Douglass_(circa_1879).jpg",
     "license": "Public domain"
   }
   ```

   The alt text uses the display name from the catalog. Long dashes in credits are replaced
   with commas, since visible text never uses them.

## Options

| Option | Effect |
|---|---|
| `--only <id>` | Process only these people. Repeat it or separate IDs with commas. |
| `--force` | Rebuild masks even when nothing changed. |
| `--relift` | Run subject lifting again even when a cutout is cached. |
| `--proof <dir>` | Also write a proof sheet per portrait to `<dir>`. |
| `--out <dir>` | Write masks to `<dir>` instead of `public/portraits/` and leave the manifest alone. Use it to try settings without touching the site. Each person also gets `<personId>.framing.json` there, the transform from photo to frame (photo x = (mask x / scale + left) / width), for tracing a spot in a mask back to the photo. |
| `--framing <file>` | Read corrections from `<file>` instead of `scripts/portrait-framing.json`. Only allowed with `--out`, so trial corrections never reach the site. |
| `--screen grain` | Use a stochastic grain screen instead of dots (see "Look settings"). |
| `--prune` | Delete masks in `public/portraits/` that no longer have an accepted provenance file. Without it the script only warns. |
| `--help` | Show the usage text. |

The script exits with status 1 if any portrait failed (missing original, unreadable photo,
provenance without a license or source link), after processing the rest.

## Framing corrections

Automatic framing handles most photos. For the rest, add an entry to
`scripts/portrait-framing.json`, keyed by personId. The pipeline checks every entry and
stops with a list of problems if one is malformed. Real examples from the file:

```json
{
  "fannie-lou-hamer": {
    "note": "Three-quarter view toward screen right put the face well right of center.",
    "offsetX": -44
  },
  "nina-simone": {
    "note": "Remove a large plant leaf behind her shoulder and a white chair rail at the right.",
    "erase": [[0.74, 0.38, 1.01, 0.38, 1.01, 1.01, 0.805, 1.01, 0.795, 0.86, 0.8, 0.76, 0.815, 0.7, 0.815, 0.64, 0.8, 0.6, 0.77, 0.575, 0.74, 0.565]]
  },
  "jackie-robinson": {
    "note": "End the print above the team script lettering on the jersey.",
    "endAt": 0.505
  },
  "ernest-everett-just": {
    "note": "End the print above the laboratory apparatus and wires in front of him, and paint over the two upright rods that rise above them.",
    "endAt": 0.52,
    "fill": [[0.388, 0.478, 0.404, 0.478, 0.404, 0.58, 0.388, 0.58], [0.673, 0.474, 0.693, 0.474, 0.693, 0.58, 0.673, 0.58]]
  },
  "james-baldwin": {
    "note": "A dark face beside a bright white shirt: lift the face midtones in both masks, lay a light tint under the figure in the dark mask so the white shirt and shoulders print on light garments, and end the print above the shadows under his sleeves and his forearms.",
    "endAt": 0.575,
    "contrast": 1,
    "tone": { "light": { "black": 0.04, "white": 1, "gamma": 0.6 }, "dark": { "black": 0, "white": 1, "gamma": 1.7, "tint": 0.16 } }
  }
}
```

| Setting | Effect |
|---|---|
| `note` | Why the correction exists. Required by the tests, ignored by the pipeline. |
| `scale` | Multiplies the automatic size before the fill zoom. The top of the head stays where it is, so 1.1 makes the subject 10% larger and crops more of the shoulders. Use it when Vision's face box was tight or loose (glasses, a tilted head, a profile) and the head prints at the wrong size. On a photo that needs the fill zoom anyway, the zoom decides the final size. |
| `offsetX`, `offsetY` | Move the subject in pixels of the 800x960 frame. Positive values move it right and down. Use it to center a head turned to one side. |
| `vignette` | `true` skips the cutout and uses the oval vignette. Use it for paintings, engravings or damaged photos where the cutout looks wrong. |
| `endAt` | A line across the photo, as a fraction of its height, where the print must end: put it just above hands, microphones, props or lettering below the chest. The frame zooms in (up to 1.45x) until the line reaches 93% of the frame, and the bottom fade finishes on the line, so the bust still fills the frame. Prefer it to `fadeBottom`; the two cannot be combined. |
| `fadeBottom` | `[start, end]` as fractions of the frame height (default about 0.74 to 0.985). An earlier fade ends the print higher in the frame without zooming in, so the bust prints short; use `endAt` unless the face must not grow. |
| `erase` | Polygons taken out of the subject: neighbors, props, chair parts, a sliver of a stranger's sleeve. The cut is feathered and the edge takes the subject's own tone, so nothing of the removed object rims the print. |
| `keep` | Polygons; only what they cover is printed. Use it when Vision kept part of the backdrop (an oval vignette print, a dark background touching a dark coat) or a neighbor, or to round off hair that the edge of the photo cuts flat. |
| `fill` | Polygons painted over with the tone of the subject around them, while the subject keeps printing there. Use it for thin objects in front of the body (a lab rod, a wire, a microphone stand) that would print as a bare line through a dark coat. Keep each polygon a few halftone cells wide around the object; a large object leaves a smooth smear, so end the print above it with `endAt` instead. |
| `contrast` | Local contrast (CLAHE) mix from 0 to 1 (default 0.35). Raise it for flat or low-contrast faces. |
| `tone` | Partial `light` and `dark` curves (`black`, `white`, `gamma`, `tint`) merged into the defaults. For the light mask, a lower `black` and `gamma` lift dark faces and dark suits; for the dark mask, `white` near 1 with `gamma` below 1 gives a light photo more ink, and `gamma` above 1 opens up a dark face. `tint` (0 to 0.3, default 0) is the least coverage anywhere inside the subject: a light screen under the whole figure, so white clothing still prints as a pale shape on a light garment instead of leaving a floating head. |

Polygons are flat `[x0, y0, x1, y1, ...]` lists in fractions of the photo's width and
height (0 to 1; values slightly outside are allowed to reach past an edge). They are the
same for the original and the cutout. To read the corners off, draw a grid over the photo
and its cutout:

```sh
node scripts/portrait-contact-sheet.mjs --out /tmp/portrait-qa --grid nina-simone
node scripts/portrait-contact-sheet.mjs --out /tmp/portrait-qa --grid sojourner-truth --region 0.2,0.12,0.8,0.5
```

Trace an `erase` polygon along the outside of the subject's edge (a polygon that stops
short leaves a thin sliver of the object), and put an `endAt` line above anything large in
front of the body rather than erasing it, since an erased prop in front of a coat leaves a
ghost of its shape in the dark mask. Thin objects that rise above the line can be painted
out with `fill`.

To try a correction without touching the site, put it in a scratch file and run
`node scripts/process-portraits.mjs --out /tmp/try --framing /tmp/try.json --only <id>`,
then build a contact sheet from `/tmp/try` (see "Checking the results"). Changing an entry
in the real file rebuilds only that person's masks.

## Checking the results

`scripts/portrait-contact-sheet.mjs` prints every mask on two garments, labeled with the
personId, so the collection can be judged side by side:

```sh
node scripts/portrait-contact-sheet.mjs --out /tmp/portrait-qa --measure
node scripts/portrait-contact-sheet.mjs --out /tmp/portrait-qa --mockups --per-sheet 6
node scripts/portrait-contact-sheet.mjs --out /tmp/portrait-qa --only ella-baker,james-baldwin --panel 400 --columns 2
```

Each tile shows the light mask in Vintage Cream on Washed Black and the dark mask in Brick
Red on Sand; `--mockups` adds the approved mockup crop for comparison and `--masks <dir>`
reads a trial `--out` folder. `--measure` blurs each finished mask until the dots read as a
photo, lets Apple Vision find the face, and prints a table (also saved as
`measurements.json`):

| Column | Expected |
|---|---|
| head top | 3% to 9.5% of the height (target 6%) |
| ink bottom | 85% to 98.5% (every bust runs into the bottom fade), or the person's `fadeBottom` range |
| face width | 28% to 55% of the width (33% at the standard size; the fill zoom enlarges tightly cropped photos up to 1.45x, and the measurement reads a few percent above the framing box) |
| face center | within 6% of the middle; a head turned to one side with a large hair silhouette can read further off while still looking centered |

Flagged rows are worth a look, not automatically wrong. `tests/unit/portrait-framing.test.ts`
also checks every generated mask: the lowest row with more than 2% mean ink must reach 85%
of the frame in either mask and 82% in each one. Finally, check the masks in the real
renderer: `npm run dev` and open `/preview-lab.html?section=real`, which prints the
first twelve people with masks in the shirt preview on two garments each.

## Fixing a bad cutout by hand

Try `erase` and `keep` regions first (see "Framing corrections"): they live in one reviewed
file and survive `--relift`. If Vision still cuts the wrong shape (an arm missing, a chair
fused to the body), you can supply your own cutout: save a PNG with a transparent
background, the same proportions as the original, at
`assets-src/portraits/cutout/<personId>.png`. As long as it is newer than the original it is
used as is. Keep the `<personId>.json` beside it if one exists, since its face box drives the
framing; without it the head is measured from the silhouette.

## Caches and reruns

- Cutouts and detection details: `assets-src/portraits/cutout/`. Keep them with the project:
  they let machines without Apple Vision (Linux, CI) rebuild the masks identically.
- Build state and the compiled lift tool: `node_modules/.cache/jvnf-portraits/`. Deleting it
  only forces a full rebuild.
- A portrait is rebuilt when its original, cutout, detection details, framing entry, the
  scripts or the look settings change. Output is deterministic: the same inputs always
  produce the same files.

## The lift tool on its own

```sh
swift scripts/lift-subject.swift <input> <output.png> [--json <meta.json>] [--all-instances]
```

It writes a PNG with a transparent background at the input's size (EXIF orientation
applied). `--json` also writes the image size, subject box, coverage and detected face boxes.
`--all-instances` keeps every foreground instance instead of only the main subject. Exit
status: 0 lifted, 2 no subject found, 64 usage error, 65 unreadable input, 70 Vision failure,
73 cannot write the output. The pipeline compiles it once with `swiftc` and caches the binary.

## Look settings

The look lives in `SETTINGS` at the top of `scripts/process-portraits.mjs` and in
`TONE_DEFAULTS` in `scripts/lib/portrait-halftone.mjs`. Changing them rebuilds every mask on
the next run.

- **Screen.** Round dots at 45 degrees with a 6.36 px cell, supersampled for clean edges. The
  dot lattice lands on whole pixels every 9 px, so every dot is drawn identically. A
  stochastic grain screen (`--screen grain`) is available, but at preview sizes the dots read
  more clearly and the grain looks noisy, so dots are the default.
- **Tone.** Light mask: `black 0.12, white 0.9, gamma 0.72` (deep shadows drop out, mid tones
  lift so faces read on dark garments). Dark mask: `black 0.06, white 0.94, gamma 0.9`.
  Coverage under 4% drops out and over 96% goes solid, like a real screen.
- **Contrast.** CLAHE with a 112 px window and slope 2, mixed in at 35%, then an unsharp mask
  (sigma 1.3, amount 0.65).
- **Fades.** The bottom fade runs from about 74% to 98.5% of the height; above an `endAt`
  line it runs over 22% of the height and finishes on the line. Toward an edge of the photo
  that falls inside the frame, the print fades over 12% of the width at the sides and 14% of
  the height at the bottom, so a cut-off shoulder dissolves instead of ending in a line.
  `erase` and `keep` regions are feathered over 4 px, `fill` regions over 2 px.
- **Framing.** Face width 33% of the frame (`FACE_WIDTH_FRACTION`), top of the head at 6%
  (`HEAD_TOP_FRACTION`), bust down to 93% (`FILL_BOTTOM_FRACTION`), fill zoom capped at
  1.45x (`MAX_FILL_ZOOM`), all in `scripts/lib/portrait-halftone.mjs`.
- **Encoding.** Lossless WebP keeps the RGB exactly white and the dots crisp. Masks are about
  31 to 92 KB each (61 KB on average); a portrait with large empty areas is smaller.

The image math is unit tested in `tests/unit/portrait-halftone.test.ts`, the corrections file
and its checks in `tests/unit/portrait-framing.test.ts`, and the generated files against this
contract in `tests/unit/portrait-masks.test.ts`.

## Current portraits

`research/portraits/manifest.json` is the complete, current list: 39 portraits, one per
accepted provenance record, all checked on contact sheets and in the shirt preview. Of the
60 provenance records, 21 are rejected; each record's `rejectReason` says why (no public
domain photo, a living person, a photo too small, or not good enough to print).

Two founders on the approved Divine Nine collages print from small public domain photos,
accepted after proofing because no larger copy exists and the halftone screen hides the
softness of the enlargement: Elder Watson Diggs (319x475, Kappa Alpha Nu Journal, 1914) and
Mary Lou Allison Gardner Little (364x588, Shortridge High School Annual, 1915; the brief's
Sigma Gamma Rho slogan example). Their records explain this in `lowResolutionReason`.

Three portraits come from the full Library of Congress master of the same photograph
instead of the tighter crop first sourced, because the crop ended at the collar and left no
shoulders: Martin Luther King Jr. (LC-DIG-ppmsc-01269), Booker T. Washington
(LC-DIG-hec-16114) and Bayard Rustin (LC-DIG-ppmsc-01272). Their provenance records give the
master file, its SHA-1 and the conversion (grayscale JPEG, quality 95, full size).

John Lewis prints from frame 29 of the same Library of Congress contact sheet as the first
photo (LC-DIG-ppmsca-31571, three-quarter profile like the approved mockup), because in the
frontal frame a microphone and a water glass stood in front of his chest and the print had
to stop at the tie knot.

Two accepted photos were rejected at portrait QA because no correction could make them
print well: Arthur Ashe (a health poster with booklet lettering across the chest and a
posterized face) and Muhammad Ali (a tight bust that ends at the neck, where his white shirt
merges with the white backdrop). They keep the type-only preview with the approved mockup
as the style reference until a better public domain photo is found. Nikki Giovanni's photo,
rejected at first for the university lettering across her sweatshirt, now prints: an `endAt`
line ends the print just above the lettering and the fill zoom keeps the bust full.

Eighteen portraits carry a correction in `scripts/portrait-framing.json`, each with a note.
Eight of them end the print at an `endAt` line above hands, props or lettering, so those
busts still fill the frame.

## Troubleshooting

- **Vision runs slowly.** Subject lifting shares the Neural Engine with system services
  such as photo library analysis and Spotlight; when those are busy, a lift can take minutes
  instead of seconds. Cached cutouts are reused, so only new or changed photos pay that cost.
- **The script prints its summary but does not exit.** Both portrait scripts set
  `process.exitCode` and let Node exit on its own. Calling `process.exit()` right after heavy
  image work can deadlock in Node 24: worker threads are shut down before the heap, and a
  worker parked for a pending garbage collection never returns.
- **An archive TIFF will not open.** Photos are read with sharp's `failOn: 'error'`, so
  malformed EXIF text tags (common in archive TIFFs) only warn. A file that still fails is
  truncated or corrupt: download it again and compare its size with the server's.
