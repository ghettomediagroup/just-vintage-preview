import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  approvedDesignFlag,
  COLLAR_SIZE,
  collagePath,
  getFeaturedQuote,
  getMockupCollage,
  hostnameOf,
  lifeYears,
  MOCKUP_SIZE,
} from '../components/catalogView';
import { CollageImage } from '../components/CollageImage';
import { FallbackImage } from '../components/FallbackImage';
import { ArrowRightIcon } from '../components/Icons';
import { LinkifiedText } from '../components/LinkifiedText';
import { OrgMark } from '../components/OrgMark';
import { PersonCard } from '../components/PersonCard';
import { SourceLink } from '../components/SourceLink';
import {
  getCollagesForPerson,
  getCollection,
  getGarment,
  getOrganization,
  getPerson,
  getQuoteOptions,
  getQuoteTypeLabel,
} from '../data/catalog';
import { useStoreConfig } from '../features/shop/useStoreConfig';
import { buildDesignPath } from '../lib/designUrl';
import { formatMoney, fromPriceCents } from '../lib/pricing';
import { resolveDesign } from '../lib/resolveDesign';
import { PreviewPanel, ShirtPreview } from '../preview';
import type { Organization, Person, PreviewView, Quote } from '../types/catalog';
import './PersonPage.css';
import './StatusPage.css';

const DEFAULT_NO_QUOTE_NOTE =
  'We have not found a documented quote for this person yet, so there is nothing to choose for now. We only print words that can be checked against a source.';

export function PersonPage() {
  const { personId } = useParams();
  const person = getPerson(personId);
  if (!person) return <PersonNotFound />;
  // Keyed so view state resets when moving from one person to another.
  return <PersonDetail key={person.id} person={person} />;
}

function PersonDetail({ person }: { person: Person }) {
  const organization = getOrganization(person.organizationId);
  const collection = getCollection(person.collection);
  const collage = getMockupCollage(person) ?? getCollagesForPerson(person.id)[0];
  const { personal, slogans } = getQuoteOptions(person);
  const featured = getFeaturedQuote(person);
  const garment = getGarment(person.defaultGarmentId);
  const years = lifeYears(person);
  // No color in the link: the customizer starts on this person's approved color by itself, and a
  // color in the URL would count as the shopper's own pick and follow them to the next person.
  const designPath = buildDesignPath({ personId: person.id, quoteId: featured?.id });
  const design = useMemo(() => {
    try {
      return resolveDesign({ personId: person.id, quoteId: featured?.id });
    } catch {
      // A catalog record with an unknown garment should not take the whole page down.
      return null;
    }
  }, [person.id, featured?.id]);
  const [view, setView] = useState<PreviewView>('sleeves');
  const store = useStoreConfig();
  // A product page has no quote picker, so a shirt without a documented line never says "Choose a quote".
  const previewPlaceholder = featured ? undefined : 'No documented quote yet';
  const hasQuotes = personal.length + slogans.length > 0;
  const siblings = (collage?.personIds ?? [])
    .filter((id) => id !== person.id)
    .map((id) => getPerson(id))
    .filter((p): p is Person => Boolean(p));
  const sources = collectSources(person, organization, [...personal, ...slogans]);
  const bio = (person.bio ?? '').trim();

  // When the mockup's printed line differs from the documented one (person.mockupNote), the alt
  // text does not claim to know which line it shows.
  const printed = person.mockupNote
    ? 'a line'
    : featured?.type === 'organization-slogan' && organization
      ? `the ${organization.name} slogan`
      : 'a quote';
  const mockupAlt = organization
    ? `Concept mockup of the ${person.displayName} founder shirt: ${printed} and the name ${person.displayName} above a halftone portrait, with ${organization.foundingYear} on the wearer’s right sleeve and ${organization.greekLetters} on the wearer’s left sleeve.`
    : `Concept mockup of the ${person.displayName} shirt: a quote and the name ${person.displayName} above a halftone portrait.`;

  return (
    <article className="person-page" aria-labelledby="person-title">
      <nav className="breadcrumb container" aria-label="Breadcrumb">
        <ol role="list">
          <li>
            <Link to="/">Home</Link>
          </li>
          <li>
            <Link to={collection.path}>{collection.title}</Link>
          </li>
          <li>
            <span aria-current="page">{person.displayName}</span>
          </li>
        </ol>
      </nav>

      <div className="container person-hero">
        <figure className="person-hero__figure">
          {person.mockup || collage ? (
            <div className="person-hero__frame">
              {person.mockup ? (
                <FallbackImage
                  src={person.mockup.image}
                  alt={mockupAlt}
                  width={MOCKUP_SIZE.width}
                  height={MOCKUP_SIZE.height}
                  priority
                  fallbackLabel={`${person.displayName} concept mockup`}
                  className="person-hero__image"
                />
              ) : collage ? (
                <CollageImage collage={collage} priority sizes="(min-width: 60em) 40vw, calc(100vw - 32px)" />
              ) : null}
            </div>
          ) : design ? (
            // No approved mockup for this person: the shirt itself, drawn live from the design.
            <div className="person-hero__frame person-hero__frame--live" data-testid="person-hero-preview">
              <span className="person-hero__tag" aria-hidden="true">
                Live preview
              </span>
              <div className="person-hero__stage">
                <ShirtPreview design={design} view="front" variant="full" placeholderText={previewPlaceholder} />
              </div>
            </div>
          ) : (
            <div className="person-hero__frame">
              <div className="person-hero__type" aria-hidden="true">
                {organization ? <OrgMark organization={organization} size="lg" showYear /> : null}
              </div>
            </div>
          )}
          {person.mockup || collage ? (
            <figcaption className="person-hero__caption">
              <p>
                Concept mockup
                {collage ? (
                  <>
                    {' '}
                    from the <Link to={collagePath(collage)}>{collage.title}</Link> collage
                  </>
                ) : null}
                . Product photography will be separate.
              </p>
              {person.mockupNote ? (
                <p className="person-hero__note" data-testid="mockup-note">
                  {person.mockupNote}
                </p>
              ) : null}
            </figcaption>
          ) : design ? (
            <figcaption className="person-hero__caption">
              <p>
                Live preview in {design.garment.name}, the approved color
                {design.sleeves ? ', with the founding year and Greek letters on the sleeves' : ''}. Product photography
                will be separate.
              </p>
            </figcaption>
          ) : null}
        </figure>

        <div className="person-hero__info">
          <p className="eyebrow">{organization ? `${organization.name} founder` : collection.title}</p>
          <h1 id="person-title" className="person-hero__name">
            {person.displayName}
          </h1>
          {person.role || years ? (
            <p className="person-hero__meta">
              {person.role}
              {person.role && years ? ' · ' : null}
              {years ? <span className="person-hero__years">{years}</span> : null}
            </p>
          ) : null}

          {organization ? <OrganizationFacts organization={organization} /> : null}

          <section className="person-quotes" aria-labelledby="quotes-title">
            <h2 id="quotes-title" className="person-quotes__title">
              {hasQuotes ? 'Words for this shirt' : 'No quote to choose yet'}
            </h2>
            {personal.length > 0 ? (
              <ul className="quote-list" role="list">
                {personal.map((quote) => (
                  <QuoteItem key={quote.id} quote={quote} person={person} />
                ))}
              </ul>
            ) : null}
            {slogans.length > 0 ? (
              <div className="quote-group">
                <h3 className="quote-group__title">Organization slogan (not a personal quote)</h3>
                <ul className="quote-list" role="list">
                  {slogans.map((quote) => (
                    <QuoteItem key={quote.id} quote={quote} person={person} />
                  ))}
                </ul>
              </div>
            ) : null}
            {!hasQuotes ? (
              <p className="person-quotes__empty">{person.noQuoteNote?.trim() || DEFAULT_NO_QUOTE_NOTE}</p>
            ) : null}
          </section>

          <div className="person-hero__actions">
            {hasQuotes ? (
              <p className="person-hero__price" data-testid="person-price" aria-busy={store.loading || undefined}>
                <span className="person-hero__price-from">From</span>{' '}
                <strong className="person-hero__price-amount">{formatMoney(fromPriceCents(store.pricing))}</strong>
                <span className="person-hero__price-note"> · Printed to order</span>
              </p>
            ) : null}
            <Link to={designPath} className="btn btn-primary btn-large">
              Customize this shirt
              <ArrowRightIcon />
            </Link>
            <p className="person-hero__hint">
              {garment ? (
                <>
                  Starts on <strong>{garment.name}</strong>, the approved color.{' '}
                </>
              ) : null}
              {hasQuotes
                ? 'Choose your color and size in the customizer.'
                : 'You can still look at the shirt in the customizer.'}
            </p>
          </div>
        </div>
      </div>

      {organization && design ? (
        <section className="person-section person-details" aria-labelledby="details-title">
          <div className="container person-details__grid">
            <div className="person-details__copy">
              <p className="eyebrow">Shirt details</p>
              <h2 id="details-title" className="section-title">
                Sleeves and inside collar
              </h2>
              <dl className="detail-list">
                <div>
                  <dt>Wearer’s right sleeve</dt>
                  <dd>{organization.foundingYear}, the founding year</dd>
                </div>
                <div>
                  <dt>Wearer’s left sleeve</dt>
                  <dd>
                    <span className="detail-list__letters">{organization.greekLetters}</span>, the Greek letters
                  </dd>
                </div>
                <div>
                  <dt>Inside back collar</dt>
                  <dd>
                    <span className="nowrap">JUST VINTAGE</span> over <span className="nowrap">NOT FORGOTTEN</span>, with
                    your size below
                  </dd>
                </div>
              </dl>
              <p className="muted person-details__note">
                Facing the shirt, the wearer’s right sleeve is on your left. Switch views to see the front, both sleeves and
                the inside collar.
              </p>
            </div>
            <div className="person-details__preview">
              <PreviewPanel
                design={design}
                view={view}
                onViewChange={setView}
                headingLevel={3}
                placeholderText={previewPlaceholder}
              />
            </div>
          </div>
        </section>
      ) : null}

      {!organization && collage?.collarImage ? (
        <section className="person-section person-collar" aria-labelledby="collar-title">
          <div className="container person-collar__grid">
            <div>
              <p className="eyebrow">Shirt details</p>
              <h2 id="collar-title" className="section-title">
                Plain sleeves, mark inside the collar
              </h2>
              <p className="lede">
                Black History designs have plain sleeves. Inside the back collar every shirt carries{' '}
                <span className="nowrap">JUST VINTAGE</span> over <span className="nowrap">NOT FORGOTTEN</span>, with your
                size below.
              </p>
            </div>
            <figure className="person-collar__figure">
              <FallbackImage
                src={collage.collarImage}
                alt={`Inside collar detail from the ${collage.title} collage: JUST VINTAGE over NOT FORGOTTEN, with the size below.`}
                width={COLLAR_SIZE.width}
                height={COLLAR_SIZE.height}
                fallbackLabel="Inside collar print"
              />
            </figure>
          </div>
        </section>
      ) : null}

      {bio || sources.length > 0 ? (
        <section className="person-section person-about" aria-labelledby="about-title">
          <div className={`container person-about__grid${bio ? ' person-about__grid--bio' : ''}`}>
            {bio ? (
              <div className="person-about__bio-block">
                <h2 id="about-title" className="section-title">
                  About {person.displayName}
                </h2>
                <p className="person-about__bio">{bio}</p>
              </div>
            ) : null}
            {sources.length > 0 ? (
              <div className="person-about__sources">
                {bio ? (
                  <h3 className="person-about__sources-title">Sources</h3>
                ) : (
                  <h2 id="about-title" className="section-title">
                    Sources
                  </h2>
                )}
                <ul className="source-list" role="list">
                  {sources.map((source) => (
                    <li key={source.href}>
                      <span className="source-list__label">{source.label}</span>
                      <SourceLink href={source.href}>{source.title}</SourceLink>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {collage && siblings.length > 0 ? (
        <section className="person-section person-more" aria-labelledby="more-title">
          <div className="container">
            <p className="eyebrow">Keep exploring</p>
            <h2 id="more-title" className="section-title">
              Also on the {collage.title} collage
            </h2>
            <ul className="person-grid person-more__grid" role="list">
              {siblings.map((sibling) => (
                <li key={sibling.id}>
                  <PersonCard person={sibling} />
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}
    </article>
  );
}

function OrganizationFacts({ organization }: { organization: Organization }) {
  return (
    <div className="org-summary">
      <OrgMark organization={organization} size="md" />
      <dl className="org-summary__facts">
        <div>
          <dt>Organization</dt>
          <dd>{organization.name}</dd>
        </div>
        <div>
          <dt>Greek letters</dt>
          <dd className="org-summary__letters">{organization.greekLetters}</dd>
        </div>
        <div>
          <dt>Founded</dt>
          <dd>{organization.foundingYear}</dd>
        </div>
      </dl>
    </div>
  );
}

function QuoteItem({ quote, person }: { quote: Quote; person: Person }) {
  const slogan = quote.type === 'organization-slogan';
  const flag = approvedDesignFlag(quote, person);
  return (
    <li className={`quote-item${slogan ? ' quote-item--slogan' : ''}`}>
      <div className="quote-item__labels">
        <span className={`type-label type-label--${slogan ? 'slogan' : quote.type}`}>{getQuoteTypeLabel(quote)}</span>
        {flag ? <span className="quote-item__flag">{flag}</span> : null}
      </div>
      <blockquote className="quote-item__text">
        <p>“{quote.text}”</p>
      </blockquote>
      {slogan ? (
        <p className="quote-item__attribution quote-item__attribution--slogan">
          This is the {quote.label ?? 'organization slogan'}, not a personal quote. On the shirt it appears with the line
          “Honoring founder {person.displayName}.”
        </p>
      ) : (
        <p className="quote-item__attribution">{person.displayName}</p>
      )}
      {quote.type === 'excerpt' ? (
        <p className="quote-item__note">Excerpt from a longer passage. The source has the full context.</p>
      ) : null}
      {quote.context ? (
        <p className="quote-item__context">
          <LinkifiedText text={quote.context} />
        </p>
      ) : null}
      <p className="quote-item__source">
        Source: <SourceLink href={quote.sourceUrl}>{quote.sourceTitle}</SourceLink>
      </p>
    </li>
  );
}

interface SourceEntry {
  href: string;
  label: string;
  title: string;
}

function collectSources(person: Person, organization: Organization | undefined, quotes: Quote[]): SourceEntry[] {
  const entries: SourceEntry[] = [];
  const add = (href: string | undefined, label: string, title?: string) => {
    if (!href || entries.some((e) => e.href === href)) return;
    // Without a title, show the site's name rather than a long raw URL.
    entries.push({ href, label, title: title ?? hostnameOf(href) });
  };
  add(person.bioSourceUrl, 'Biography');
  add(person.founderSourceUrl, 'Founder record');
  if (organization) {
    add(organization.founderRosterUrl, 'Founder roster', `${organization.name} founders`);
    add(organization.historySourceUrl, 'Founding year', 'National Pan-Hellenic Council history');
    add(organization.officialSiteUrl, 'Official site', organization.legalName);
  }
  for (const quote of quotes) add(quote.sourceUrl, 'Quote', quote.sourceTitle);
  return entries;
}

function PersonNotFound() {
  return (
    <section className="status-page container" aria-labelledby="person-missing-title">
      <p className="eyebrow">Not in the catalog</p>
      <h1 id="person-missing-title" className="status-page__title">
        We could not find that person.
      </h1>
      <p className="status-page__lede">
        The link may be out of date or mistyped. Browse the collections to find who you are looking for.
      </p>
      <div className="status-page__actions">
        <Link to="/collections/black-history" className="btn btn-primary">
          Black History Collection
        </Link>
        <Link to="/collections/divine-nine" className="btn btn-secondary">
          Divine Nine Founders
        </Link>
      </div>
      <div className="status-page__links">
        <h2>Or start from scratch</h2>
        <ul role="list">
          <li>
            <Link to="/design">Design your shirt</Link>
          </li>
          <li>
            <Link to="/">Back to home</Link>
          </li>
        </ul>
      </div>
    </section>
  );
}
