import { Link } from 'react-router';
import { numberWord, organizationAnchorId, pluralize } from '../components/catalogView';
import { CollageSection } from '../components/CollageSection';
import { ArrowRightIcon } from '../components/Icons';
import { OrgMark } from '../components/OrgMark';
import { PersonCard } from '../components/PersonCard';
import { SourceLink } from '../components/SourceLink';
import { Wordmark } from '../components/Wordmark';
import { collages, getCollection, getFounders, getPeopleByCollection, organizations } from '../data/catalog';
import type { Organization } from '../types/catalog';
import './CollectionPage.css';

/** The purple-and-gold Omega Psi Phi set leads the page, per the design notes. */
const LEAD_COLLAGE_ID = 'omega-psi-phi-four-founders';

export function DivineNinePage() {
  const collection = getCollection('divine-nine');
  const d9Collages = collages.filter((c) => c.collection === 'divine-nine');
  const lead = d9Collages.find((c) => c.id === LEAD_COLLAGE_ID) ?? d9Collages[0];
  const rest = d9Collages.filter((c) => c !== lead);
  const ordered = lead ? [lead, ...rest] : rest;
  const founderCount = getPeopleByCollection('divine-nine').length;

  return (
    <div className="collection-page">
      <div className="page-intro collection-intro paper-grain">
        <div className="container">
          <p className="eyebrow">Collection</p>
          <h1>{collection.title}</h1>
          <p className="lede">{collection.description}</p>
          <p className="collection-intro__meta">
            {numberWord(d9Collages.length)} approved {d9Collages.length === 1 ? 'collage' : 'collages'} ·{' '}
            {pluralize(founderCount, 'founder')} from {numberWord(organizations.length).toLowerCase()}{' '}
            {organizations.length === 1 ? 'organization' : 'organizations'}
          </p>
          <ul className="sleeve-key" role="list" aria-label="How founder shirts are marked">
            <li>
              <span className="sleeve-key__term">Wearer’s right sleeve</span>
              <span className="sleeve-key__value">Founding year</span>
            </li>
            <li>
              <span className="sleeve-key__term">Wearer’s left sleeve</span>
              <span className="sleeve-key__value">Greek letters</span>
            </li>
            <li>
              <span className="sleeve-key__term">Inside back collar</span>
              <span className="sleeve-key__value sleeve-key__value--collar">
                <span className="visually-hidden">JUST VINTAGE over NOT FORGOTTEN, with your size below</span>
                {/* Stacked like the collar print itself, so the brand lines never break apart. */}
                <Wordmark size="sm" sizeLine="Your size" className="sleeve-key__mark" />
              </span>
            </li>
          </ul>
          <div className="button-row collection-intro__actions">
            <Link to="/design" className="btn btn-primary">
              Design your shirt
              <ArrowRightIcon />
            </Link>
            <Link to="#organizations" className="btn btn-secondary">
              Browse the nine organizations
            </Link>
          </div>
        </div>
      </div>

      {ordered.map((collage, index) => (
        <CollageSection
          key={collage.id}
          collage={collage}
          featured={index === 0}
          priority={index === 0}
          eyebrow={index === 0 ? 'Featured set' : `Founder set ${index + 1} of ${ordered.length}`}
        />
      ))}

      <section id="organizations" className="orgs" aria-labelledby="orgs-title">
        <div className="container">
          <div className="section-head">
            <p className="eyebrow">The nine organizations</p>
            <h2 id="orgs-title">Founders by organization</h2>
            <p className="lede">
              The historically Black fraternities and sororities of the National Pan-Hellenic Council, with the founding
              year and Greek letters printed on every founder shirt.
            </p>
          </div>

          <nav className="org-jump" aria-label="Jump to an organization">
            <ul role="list">
              {organizations.map((org) => (
                <li key={org.id}>
                  <Link to={`#${organizationAnchorId(org.id)}`} className="org-jump__link">
                    <OrgMark organization={org} size="sm" />
                    <span className="org-jump__text">
                      <span className="org-jump__name">{org.name}</span>
                      <span className="org-jump__year">{org.foundingYear}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="org-list">
            {organizations.map((org) => (
              <OrganizationBlock key={org.id} organization={org} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function OrganizationBlock({ organization }: { organization: Organization }) {
  const founders = getFounders(organization.id);
  const featured = founders.filter((p) => p.mockup);
  const others = founders.filter((p) => !p.mockup);
  const anchor = organizationAnchorId(organization.id);
  const titleId = `${anchor}-title`;
  const sources = [
    { href: organization.historySourceUrl, label: 'Founding year' },
    organization.founderRosterUrl ? { href: organization.founderRosterUrl, label: 'Founder roster' } : undefined,
    organization.officialSiteUrl ? { href: organization.officialSiteUrl, label: 'Official site' } : undefined,
  ].filter((s): s is { href: string; label: string } => Boolean(s?.href));

  return (
    <section id={anchor} className="org-block" aria-labelledby={titleId}>
      <div className="org-block__head">
        <OrgMark organization={organization} size="lg" showYear />
        <div className="org-block__heading">
          <h3 id={titleId} className="org-block__title">
            {organization.name}
          </h3>
          <dl className="org-facts">
            <div>
              <dt>Greek letters</dt>
              <dd className="org-facts__letters">{organization.greekLetters}</dd>
            </div>
            <div>
              <dt>Founded</dt>
              <dd>
                {organization.foundingYear}
                {organization.foundedAt ? `, ${organization.foundedAt}` : ''}
              </dd>
            </div>
            <div>
              <dt>In this collection</dt>
              <dd>{pluralize(founders.length, 'founder')}</dd>
            </div>
            {organization.founderGroupName ? (
              <div>
                <dt>Founders known as</dt>
                <dd>{organization.founderGroupName}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>

      <div className="org-block__body">
        {featured.length > 0 ? (
          <ul
            className="person-grid org-block__featured"
            role="list"
            aria-label={`${organization.name} founders on approved designs`}
          >
            {featured.map((person) => (
              <li key={person.id}>
                <PersonCard person={person} headingLevel={4} showOrganization={false} />
              </li>
            ))}
          </ul>
        ) : null}

        {others.length > 0 ? (
          <>
            {featured.length > 0 ? <p className="org-block__subhead">More {organization.name} founders</p> : null}
            <ul
              className="person-grid person-grid--compact org-block__roster"
              role="list"
              aria-label={featured.length > 0 ? `More ${organization.name} founders` : `${organization.name} founders`}
            >
              {others.map((person) => (
                <li key={person.id}>
                  <PersonCard person={person} headingLevel={4} showOrganization={false} compact />
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {founders.length === 0 ? (
          <p className="org-block__empty">No {organization.name} founder designs yet.</p>
        ) : null}
      </div>

      {sources.length > 0 ? (
        <div className="org-block__sources">
          <p className="org-block__sources-label" id={`${anchor}-sources`}>
            Sources
          </p>
          <ul className="org-block__source-list" role="list" aria-labelledby={`${anchor}-sources`}>
            {sources.map((source) => (
              <li key={source.href + source.label}>
                <SourceLink href={source.href}>{source.label}</SourceLink>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
