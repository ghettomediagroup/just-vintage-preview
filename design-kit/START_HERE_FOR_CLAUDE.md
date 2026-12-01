# Just Vintage, Not Forgotten
## Website build brief for Claude

Build a responsive storefront prototype with a working T-shirt customizer. The main experience is choosing a Black historical figure or Divine Nine founder, selecting one of that person's documented quotes, and seeing the design update on a shirt preview.

### Start here

1. Read this brief and `Website_Design_Notes.txt` at the root of the extracted folder.
2. Use `01_Black_History_Collection/` and `02_Divine_Nine_Founders/` for collection gallery images and design references. The current layouts center the quote, attribution, and portrait on the front. The collection wordmark is inside the back collar.
3. Treat `03_Design_Exploration/` as an archive of earlier concepts. Use the approved collection folders for the default site visuals.
4. Implement the site and test the customizer end to end. If no project exists, use a small React and TypeScript project with a static catalog and local persistence. Include instructions to run it.

### Shopper journey

- Homepage. Show the brand, the headline “Their words still speak,” and two collection cards, **Black History** and **Divine Nine Founders**. The primary button is **Design your shirt**.
- Step 1, choose a person. Show a searchable catalog. D9 shoppers can filter by organization, but each design features exactly one founder.
- Step 2, choose a quote. Show selectable quotes from the selected person only. Display the exact quote, its attribution, and a source link when available. Changing people clears incompatible quote selections. Catalog records can support multiple quotes per person. Some people will initially have one documented selection.
- Step 3, customize. Let shoppers choose from existing garment colors and sizes. Keep the approved artwork layout and make sure quote ink has enough contrast with the garment. Use a phone-friendly stacked preview and a desktop side-by-side preview.
- Preview. Support Front, Sleeves, and Inside Collar views. Front shows the selected quote, attribution, and portrait when a standalone portrait asset is available. Lower the quote from the collar and center the whole design. Keep short quotes within one or two lines where possible. The D9 right sleeve shows the organization's founding year and the left sleeve shows its exact Greek letters, always from the wearer's perspective. Facing the shirt, the year is on screen left. Inside the back collar, stack **JUST VINTAGE** and **NOT FORGOTTEN**, with the selected size below.
- Save. Let shoppers save a design locally and reopen it with their selections preserved. Provide a shareable or copyable design summary with collection, person, quote, color, size, and sleeve details. Live payments and fulfillment can follow once the owner provides a commerce platform, pricing, and production details.

### Catalog and assets

Keep data separate from the UI. Give each person and quote stable IDs. Use these fields or their equivalent.

- Organization: ID, name, founding year, Greek letters, palette.
- Person: ID, display name, collection, optional organization ID, optional standalone portrait file, short biography, founder source URL when applicable.
- Quote: ID, exact text, person ID when personally attributable, source URL, and type (personal quote, excerpt, or organization slogan). Store excerpts as shown on the approved designs, with a source that provides the full context.
- Design selection: person ID, quote ID, garment color, and size.

The PNGs in this kit are collage mockups with the artwork already baked into the photographed shirts. Use them in the gallery. Design the interactive preview as separate layers for the garment, quote, portrait, sleeve marks, and collar print. If a standalone portrait is missing, show a clean type-only preview and offer the relevant collage as the style reference. Add real portrait assets through the catalog as they are supplied. If a person has no supported quote, leave the quote picker empty with a short explanation, or offer an explicitly labeled organization slogan where suitable. Do not attribute an organization slogan to an individual.

### Starter records

Use these examples to prove the design flow. Expand the catalog from documented source material.

| Person | Collection | Selectable line | Source |
|---|---|---|---|
| Mamie Till-Mobley | Black History | Let the people see what I’ve seen. | https://home.nps.gov/till/learn/historyculture/index.htm |
| Nikki Giovanni | Black History | If now isn’t a good time for the truth I don’t see when we’ll get to it. | https://legacyprojectchicago.org/person/nikki-giovanni |
| Bessie Coleman | Black History | The air is the only place free from prejudices. | https://www.si.edu/newsdesk/releases/smithsonian-traveling-exhibition-tells-story-african-american-pioneers-flight |
| Edgar Amos Love | Omega Psi Phi | I want Omega to be a shining light among all the fraternities among us. | https://stoppf7dorgmedia.blob.core.windows.net/media/documents/56f5e04783ba02c9bf21965aa09334eb.pdf |
| Oscar James Cooper | Omega Psi Phi | We felt that Manhood was primarily the quality to be first sought | https://assimediafinal.s3.amazonaws.com/site3793/reseller3323/company37748/user82771/1538514078_TheOracleSpring2009.pdf |
| Frank Coleman | Omega Psi Phi | The light we saw shined from beyond time itself. | https://d2r6h7ytneza1l.cloudfront.net/title/756ce43c-b104-4078-a7c5-553727dc6f95/20241202T154230Z_Jeffries-Vol1-Excerpt.pdf |
| Ernest Everett Just | Omega Psi Phi | Life is the harmonious organization of events, the resultant of a communion of structures and reactions. | https://www.sciencebuff.org/wp-content/uploads/2021/03/BlackHistoryMonthExhibit_Web-1.pdf |

For an organizational slogan example, pair Mary Lou Allison Gardner Little’s founder design with “Greater Service, Greater Progress,” clearly labeled **Sigma Gamma Rho slogan**. Source: https://sgrho1922.org/

### Divine Nine sleeve values

| Organization | Founding year | Greek letters |
|---|---|---|
| Alpha Phi Alpha | 1906 | ΑΦΑ |
| Alpha Kappa Alpha | 1908 | ΑΚΑ |
| Kappa Alpha Psi | 1911 | ΚΑΨ |
| Omega Psi Phi | 1911 | ΩΨΦ |
| Delta Sigma Theta | 1913 | ΔΣΘ |
| Phi Beta Sigma | 1914 | ΦΒΣ |
| Zeta Phi Beta | 1920 | ΖΦΒ |
| Sigma Gamma Rho | 1922 | ΣΓΡ |
| Iota Phi Theta | 1963 | ΙΦΘ |

Years: https://www.nphchq.com/our-history/
Omega founder roster: https://oppf.org/about-omega/

### Acceptance checks

- Choosing a different person updates the available quotes with no stale selection.
- Choosing an Omega founder displays 1911 on the wearer's right and ΩΨΦ on the left in the sleeve preview. Choosing a Black History design clears the D9 sleeve details.
- A long quote wraps without clipping at mobile widths or covering the portrait.
- Changing the size updates the inside-collar preview. Refreshing restores a saved design.
- The site is usable by keyboard and the portraits and controls have meaningful accessible labels.
