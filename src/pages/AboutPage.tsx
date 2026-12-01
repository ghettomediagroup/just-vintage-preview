import { Link } from 'react-router';
import { personPath } from '../components/catalogView';
import { SourceLink } from '../components/SourceLink';
import { Wordmark } from '../components/Wordmark';
import { people } from '../data/catalog';
import type { Person, PortraitAsset } from '../types/catalog';
import './AboutPage.css';

const SECTIONS = [
  { id: 'brand', label: 'The brand' },
  { id: 'quotes', label: 'How quotes are chosen' },
  { id: 'images', label: 'Image notes' },
  { id: 'checkout', label: 'Checkout and production' },
];

type CreditedPerson = Person & { portrait: PortraitAsset };

export function AboutPage() {
  const credited = people.filter((p): p is CreditedPerson => Boolean(p.portrait));

  return (
    <div className="about-page">
      <div className="page-intro about-intro paper-grain">
        <div className="container about-intro__grid">
          <div>
            <p className="eyebrow">About</p>
            <h1>Powerful words, and the people who spoke them</h1>
            <p className="lede">
              Just Vintage, Not Forgotten is a vintage streetwear line built around Black history, where every shirt pairs one
              person with documented words.
            </p>
          </div>
          <div className="about-intro__mark" aria-hidden="true">
            <Wordmark size="lg" sizeLine="XL" />
          </div>
        </div>
      </div>

      <div className="container about-layout">
        <nav className="about-toc" aria-label="On this page">
          <p className="about-toc__label" aria-hidden="true">
            On this page
          </p>
          <ul role="list">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <Link to={`#${section.id}`}>{section.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="about-content">
          <section id="brand" className="about-section" aria-labelledby="brand-title">
            <h2 id="brand-title">The brand</h2>
            <p>
              Every shirt pairs one person with their own words. The look borrows from well-worn vintage tees: washed cotton
              colors, grainy halftone portraits and bold serif type, with the quote and the name set above the portrait on
              the chest.
            </p>
            <p>
              There are two collections. The <Link to="/collections/black-history">Black History Collection</Link> brings
              together writers, organizers, artists, athletes and leaders. <Link to="/collections/divine-nine">Divine Nine
              Founders</Link> honors the founders of the nine historically Black fraternities and sororities of the National
              Pan-Hellenic Council. Founder shirts carry the organization’s founding year on the wearer’s right sleeve and its
              Greek letters on the wearer’s left sleeve.
            </p>
            <p>
              The brand mark is printed inside the back collar in two lines, <span className="nowrap">JUST VINTAGE</span>{' '}
              over <span className="nowrap">NOT FORGOTTEN</span>, with the size below it.
            </p>
          </section>

          <section id="quotes" className="about-section" aria-labelledby="quotes-title">
            <h2 id="quotes-title">How quotes are chosen</h2>
            <p>
              A shirt is only as good as the words on it, so every line has to be documented before it can be printed.
            </p>
            <ul className="about-rules" role="list">
              <li>
                <h3>Documented sources</h3>
                <p>
                  Quotes come from sources you can check, such as speeches, letters, books, interviews, archives, museums,
                  government sites and the organizations themselves. Each quote on this site links to its source. Quote
                  collection sites are not used as sources.
                </p>
              </li>
              <li>
                <h3>The documented wording</h3>
                <p>
                  Quotes are printed as they appear in the source. When an early mockup and the source disagree, the source
                  wins.
                </p>
              </li>
              <li>
                <h3>Excerpts, in their documented wording</h3>
                <p>
                  Some designs print part of a longer sentence or a line from a published work. Those are labeled Excerpt
                  and linked to a source with the full context. Where an approved mockup shows different words from the
                  source, the shirt prints the documented words, and the product page says so under the mockup.
                </p>
              </li>
              <li>
                <h3>Slogans are labeled, never attributed</h3>
                <p>
                  A founder shirt may carry the organization’s official slogan or motto instead of a personal quote. It is
                  always labeled as the organization’s slogan and is never presented as the founder’s own words. On the shirt,
                  the founder’s name appears as “Honoring founder” followed by the name.
                </p>
              </li>
              <li>
                <h3>No quote rather than a guess</h3>
                <p>
                  If no documented quote has been found for someone yet, their quote list stays empty with a short note.
                  Nothing is filled in to make a shirt possible.
                </p>
              </li>
            </ul>

            <h3 className="about-subhead">Quote labels you will see</h3>
            <dl className="about-labels">
              <div>
                <dt>
                  <span className="type-label">Personal quote</span>
                </dt>
                <dd>The person’s own words, verbatim.</dd>
              </div>
              <div>
                <dt>
                  <span className="type-label type-label--excerpt">Excerpt</span>
                </dt>
                <dd>Part of a longer passage or a line from a published work, with a source for the full context.</dd>
              </div>
              <div>
                <dt>
                  <span className="type-label type-label--slogan">Organization slogan</span>
                </dt>
                <dd>An organization’s official slogan or motto, labeled with the organization’s name.</dd>
              </div>
            </dl>
          </section>

          <section id="images" className="about-section" aria-labelledby="images-title">
            <h2 id="images-title">Image notes</h2>
            <p>
              The collage images on this site are concept mockups, made to plan the collections and this website. The
              artwork is part of the photographed shirts, so they show the intended look rather than finished products.
              Individual product photography and print artwork will be separate.
            </p>
            <p>
              The preview in the customizer is drawn in layers, the garment, the quote, the portrait, the sleeve marks and
              the collar print, so it follows every choice you make. When a standalone portrait is not available, the
              preview shows a clean type-only design and points to the approved mockup as a style reference.
            </p>
            {credited.length > 0 ? (
              <>
                <h3 className="about-subhead">Portrait photo credits</h3>
                <ul className="credit-list" role="list">
                  {credited.map((person) => (
                    <li key={person.id}>
                      <Link to={personPath(person.id)} className="credit-list__name">
                        {person.displayName}
                      </Link>
                      <span className="credit-list__detail">
                        {person.portrait.credit} · {person.portrait.license} ·{' '}
                        <SourceLink href={person.portrait.sourceUrl}>Source</SourceLink>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>

          <section id="checkout" className="about-section" aria-labelledby="checkout-title">
            <h2 id="checkout-title">Checkout and production</h2>
            <p>
              Every shirt is printed to order after you check out. Add your designs to the cart, check out, and follow
              your order from printing to delivery on its order page. Saved designs and your cart stay in this browser
              until you place an order.
            </p>
            <div className="button-row">
              <Link to="/design" className="btn btn-primary">
                Design your shirt
              </Link>
              <Link to="/shipping-returns" className="btn btn-secondary">
                Shipping and returns
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
