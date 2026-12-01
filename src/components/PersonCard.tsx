import { Link } from 'react-router';
import { getQuoteTypeLabel } from '../data/catalog';
import type { Person } from '../types/catalog';
import { getFeaturedQuote, getPersonOrganization, lifeYears, MOCKUP_SIZE, personPath, quoted } from './catalogView';
import { FallbackImage } from './FallbackImage';
import { OrgMark } from './OrgMark';
import './PersonCard.css';

export interface PersonCardProps {
  person: Person;
  headingLevel?: 3 | 4;
  /** Show the organization name for Divine Nine founders (off inside an organization's own list). */
  showOrganization?: boolean;
  /**
   * Compact cards are text only (name and short context, no thumbnail or quote), for long
   * founder rosters inside an organization block that already shows the organization's mark.
   */
  compact?: boolean;
}

/**
 * A person as a linked card: approved mockup thumbnail when there is one
 * (otherwise a tidy type-only badge), name, short context and the featured quote.
 */
export function PersonCard({ person, headingLevel = 3, showOrganization = true, compact = false }: PersonCardProps) {
  const Heading = headingLevel === 4 ? 'h4' : 'h3';
  const organization = getPersonOrganization(person);
  const quote = compact ? undefined : getFeaturedQuote(person);
  const years = lifeYears(person);
  const context = [showOrganization && organization ? organization.name : undefined, person.role].filter(
    (part): part is string => Boolean(part),
  );

  return (
    <article className={`person-card${person.mockup ? '' : ' person-card--type'}${compact ? ' person-card--compact' : ''}`}>
      {compact ? null : (
        <div className="person-card__media" aria-hidden="true">
          {person.mockup ? (
            <FallbackImage
              src={person.mockup.image}
              alt=""
              width={MOCKUP_SIZE.width}
              height={MOCKUP_SIZE.height}
              className="person-card__image"
            />
          ) : organization ? (
            <OrgMark organization={organization} size="md" className="person-card__badge" />
          ) : (
            <span className="person-card__badge person-card__initials">{initials(person.displayName)}</span>
          )}
        </div>
      )}
      <div className="person-card__body">
        <Heading className="person-card__name">
          <Link to={personPath(person.id)} className="person-card__link">
            {person.displayName}
          </Link>
        </Heading>
        {context.length > 0 || years ? (
          <p className="person-card__meta">
            {context.join(' · ')}
            {years ? (
              <>
                {context.length > 0 ? ' · ' : null}
                <span className="person-card__years">{years}</span>
              </>
            ) : null}
          </p>
        ) : null}
        {quote ? (
          <p className="person-card__quote">
            <span className="person-card__quote-text">{quoted(quote.text)}</span>
            {quote.type === 'organization-slogan' ? (
              <span className="person-card__label">{getQuoteTypeLabel(quote)}</span>
            ) : null}
          </p>
        ) : null}
      </div>
    </article>
  );
}

function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]![0] : '';
  return `${first}${last}`.toUpperCase();
}
