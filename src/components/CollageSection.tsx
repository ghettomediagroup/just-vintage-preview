import { getPerson } from '../data/catalog';
import type { Collage, Person } from '../types/catalog';
import { collageAnchorId } from './catalogView';
import { CollageImage } from './CollageImage';
import { ExternalIcon } from './Icons';
import { PersonCard } from './PersonCard';
import './CollageSection.css';

export interface CollageSectionProps {
  collage: Collage;
  /** e.g. "Collage 2 of 8" */
  eyebrow?: string;
  /** The lead collage of a page loads eagerly and gets a larger image. */
  featured?: boolean;
  priority?: boolean;
}

/** The largest file in a srcset, for the "View full size" link. */
export function largestSource(collage: Collage): string {
  let best = { url: collage.image.src, width: 0 };
  for (const candidate of collage.image.srcSet.split(',')) {
    const [url, descriptor] = candidate.trim().split(/\s+/);
    const width = Number.parseInt(descriptor ?? '', 10);
    if (url && Number.isFinite(width) && width > best.width) best = { url, width };
  }
  return best.url;
}

/** "A", "A and B", "A, B and C". */
function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * A note for a collage whose mockups print a line or label that differs from the documented
 * version (people with a mockupNote), or null when every line matches.
 */
export function collageMockupNote(people: Person[]): string | null {
  const names = people.filter((p) => p.mockupNote).map((p) => p.displayName);
  if (names.length === 0) return null;
  return names.length === 1
    ? `The line for ${names[0]} on this collage differs from the documented version. The product page explains the difference.`
    : `The lines for ${listNames(names)} on this collage differ from the documented versions. Each product page explains the difference.`;
}

/** One approved collage: the image, its title and description, and the people on it as linked cards. */
export function CollageSection({ collage, eyebrow, featured = false, priority = false }: CollageSectionProps) {
  const people = collage.personIds.map((id) => getPerson(id)).filter((p): p is Person => Boolean(p));
  const anchor = collageAnchorId(collage.id);
  const titleId = `${anchor}-title`;
  const mockupNote = collageMockupNote(people);

  return (
    <section
      id={anchor}
      className={featured ? 'collage-section collage-section--featured' : 'collage-section'}
      aria-labelledby={titleId}
    >
      <div className="container collage-section__grid">
        <div className="collage-section__header">
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h2 id={titleId} className="collage-section__title">
            {collage.title}
          </h2>
          <p className="collage-section__description">{collage.description}</p>
        </div>

        <figure className="collage-section__figure">
          <div className="collage-section__frame">
            <CollageImage
              collage={collage}
              priority={priority}
              sizes={
                featured
                  ? '(min-width: 75em) 36rem, (min-width: 60em) 46vw, calc(100vw - 32px)'
                  : '(min-width: 75em) 31rem, (min-width: 60em) 40vw, calc(100vw - 32px)'
              }
            />
          </div>
          <figcaption className="collage-section__caption">
            <p>
              Approved concept mockups ·{' '}
              <a href={largestSource(collage)} target="_blank" rel="noopener noreferrer">
                View full size
                <ExternalIcon className="source-link__icon" />
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </p>
            {mockupNote ? (
              <p className="collage-section__note" data-testid="collage-mockup-note">
                {mockupNote}
              </p>
            ) : null}
          </figcaption>
        </figure>

        {people.length > 0 ? (
          <div className="collage-section__people">
            <h3 className="collage-section__people-title">On this collage</h3>
            <ul className="person-grid" role="list">
              {people.map((person) => (
                <li key={person.id}>
                  <PersonCard person={person} headingLevel={4} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
