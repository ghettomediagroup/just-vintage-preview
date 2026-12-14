# Owner notes: decisions before launch

The storefront prototype only offers documented quotes, so it is safe to demo as is. The items
below need a decision or clearance before shirts are produced and sold. Full quote-by-quote
findings are in `docs/quote-audit.md`; research files are in `research/`.

## 1. Approved artwork that needs changes

These concept mockups print a line that is not documented, belongs to someone else, or differs
from the documented wording. The site already prints the documented wording and shows a short
note beside each mockup.

| Design | What the mockup prints | What to do |
|---|---|---|
| Henry Arthur Callis | "this experiment in brotherly cooperation and comradeship" | These are fellow founder Charles Henry Chapman's words (1931). Use a documented Callis line. |
| A. Langston Taylor | "Culture for Service, Service for Humanity" | This is the Phi Beta Sigma motto. Label it "Phi Beta Sigma motto" on the art, or use a different line. |
| Mary Lou Allison Gardner Little | label "SORORITY MOTTO" | The brief asks for "Sigma Gamma Rho slogan", which is also the sorority's own term. |
| Arthur Ashe | "Start where you are. Use what you have. Do what you can." | No Ashe source exists; the saying predates him. Pick a documented line. |
| Medgar Evers | "You can kill a man, but you can't kill an idea." | Attributions conflict (often credited to Myrlie Evers, 1963). Pick a documented line. |
| Elder Watson Diggs | "what a vitalizing influence it has exerted upon all of its members" | No source found. Supply the original document or pick another line. |
| Arizona Cleaver Stemons | "Let's establish a new sisterhood" | Only found on unreliable pages. Supply a Zeta Phi Beta publication or use the labeled Zeta Phi Beta ideals. |
| Fred Hampton | "You can kill a revolutionary, but you can't kill the revolution!" | Documented: "You can jail a revolutionary, but you can't jail the revolution." |
| Toni Morrison | "...the very serious function of racism is distraction." | Documented: "...the very serious function of racism, which is distraction." |
| Muhammad Ali | "I ain't got no quarrel with them Viet Cong." | Documented eyewitness wording (Robert Lipsyte): "I got no quarrel with them Vietcong." |
| Gordon Parks | "I chose my camera as a weapon." | Documented: "I saw that the camera could be a weapon against poverty, against racism, against all sorts of social wrongs." |
| Desmond Tutu | "...in situations of injustice..." | Documented: "If you are neutral in a situation of injustice, you have chosen the side of the oppressor." |
| Nelson Mandela | "...which you can use..." | Documented: "Education is the most powerful weapon we can use to change the world" |

Small punctuation differences (Rustin, Du Bois, Marshall, Garvey, Ethel Hedgeman Lyle) are listed
in the audit; the site prints the documented punctuation.

## 2. Judgment calls

- **James Baldwin.** "I can't believe what you say, because I see what you do." is in his book
  The Devil Finds Work (1976), but he introduces it as a line from a song. The site keeps it as
  the featured quote, typed as an excerpt with that context. Alternative: feature his own
  Harper's Magazine line (1953), already in the catalog.
- **Alpha Kappa Alpha motto.** The archived official Quick Facts page gives "By Culture and By
  Merit" (used here). Some current official pages say "By Merit and By Culture." Confirm with the
  sorority.
- **Ethel Hedgeman Lyle.** Alpha Kappa Alpha's current website spells her name "Hedgemon"; the
  approved mockup, older official pages and most references use "Hedgeman" (used here).
- **Zeta Phi Beta.** The sorority publishes no official motto. Its founders can print the line
  "Scholarship, Service, Sisterhood, and Finer Womanhood", labeled "Zeta Phi Beta ideals", from its
  official home page. Confirm with Zeta headquarters before production.

## 3. Licensing for Divine Nine merchandise (most important)

Every Divine Nine organization requires a licensed vendor to sell goods with its name, Greek
letters or marks. Research found specific rules that affect these designs:

- Omega Psi Phi prohibits goods bearing its founders' names or likenesses without separate written
  permission.
- Kappa Alpha Psi does not allow even licensed vendors to use its founders' names, likenesses or
  images, and limits merchandise colors to white, red and cream.
- Alpha Phi Alpha requires the registration mark with its Greek letters and limits colors to its
  official colors.
- Alpha Kappa Alpha requires a signed licensing agreement before any trademarked merchandise.
- Phi Beta Sigma's letters may appear only in royal blue or white; Sigma Gamma Rho's only in royal
  blue and gold; Iota Phi Theta's never on green or white; Delta Sigma Theta restricts several
  garment colors.
- Delta claims "1913" as a trademark, Iota lists "1963" as official insignia, and Sigma Gamma Rho
  registers ΣΓΡ, "Greater Service, Greater Progress" and MCMXXII.

The prototype offers every garment color for every design. Once licensing terms are known, the
allowed colors per organization can be set in `src/data/catalog/garments.json`.

## 4. Names, likenesses and words

- **Living people:** Tommie Smith, Colin Kaepernick, Mae Jemison, Angela Davis, Ruby Bridges and
  Iota Phi Theta founder Lonnie Spruill Jr. (documented as living in 2024). Selling shirts with
  their names, words or likenesses may need their permission. No portraits of living people are
  used.
- **Estates:** many estates control publicity rights for deceased people (for example King,
  Malcolm X and Ali). Get legal advice on names and likenesses on merchandise.
- **Poetry still under copyright:** lines from Maya Angelou, Gwendolyn Brooks, Langston Hughes and
  Pauli Murray. Short excerpts on merchandise should be cleared with the rights holders.

## 5. Portrait photos

36 portraits come from public domain or CC0 photographs (mostly the Library of Congress,
Smithsonian, National Archives and U.S. government works). Credits, licenses and source links are
on the About page and in `research/portraits/`. Notes:

- The Carl Van Vechten estate asks that his photographs not be cropped or colorized (James
  Baldwin, James Weldon Johnson). The halftone print does both. CC0 alternatives are named in their
  research records.
- Rosa Parks: public domain per Commons research, but the Library of Congress record carries the
  general "Publication may be restricted" caution for her papers.
- People without a portrait show a clean type-only preview with the approved mockup as a style
  reference. Add real portraits through `docs/portrait-pipeline.md`.

## 6. The store (cart, checkout, orders)

The store is built and live in demo mode at https://just-vintage.ghettomediagroup.workers.dev, with
the admin at /admin. Decisions needed before real sales:

- **Prices (set 2026-12-12 from the production partner's costs):** $38 per shirt, +$3 for 2XL, +$5 for
  3XL, $6.95 flat shipping (until the partner quotes a flat fee), free over $100, no sales tax. The cost
  breakdown is kept in `docs/private/business-notes.md`, which is not committed. Change prices in the
  admin under Settings.
- **Production sign-in (added 2026-12-13):** the partner who prints and ships has a separate admin
  password. It sees every order, prints production sheets, marks orders printing and shipped, adds
  tracking and notes. It cannot change prices, shipping, payment mode or pause ordering. Each order's
  history shows who made each change.
- **Sales tax:** depends on where the business is registered. Set the rate in Settings, or use
  Stripe Tax once Stripe is connected.
- **Stripe:** the brand needs its own Stripe account. Then add the key as a server secret and pick
  Stripe in Settings (steps in the README).
- **Contact channel:** there is no shop email or contact form yet. Pick an address (or ask for a
  contact form that lands in the admin) so shoppers can reach the shop about an order.
- **Policy promises to confirm** (drafted on the Shipping and returns, Terms and Privacy pages):
  misprints, damage or the wrong item are reprinted or refunded when reported within 30 days with a
  photo; a paid order the shop cancels gets a full refund (cancelling in the admin does not refund
  the card automatically, refund it in Stripe); the storefront sets no cookies; checkout details are
  used only for the order.
- **Size guide numbers are samples** (labeled as such on the page) until the garment supplier is
  chosen.
- **Order emails to customers:** Stripe sends card receipts. Shipping notices by email need a sending
  domain; until then customers follow their order on its order page.
