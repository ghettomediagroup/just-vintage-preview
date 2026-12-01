import { Link } from 'react-router';
import { collageAnchorId, numberWord, pluralize } from '../components/catalogView';
import { CollageSection } from '../components/CollageSection';
import { ArrowRightIcon } from '../components/Icons';
import { PersonCard } from '../components/PersonCard';
import { collages, getCollection, getPeopleByCollection } from '../data/catalog';
import './CollectionPage.css';

export function BlackHistoryPage() {
  const collection = getCollection('black-history');
  const bhCollages = collages.filter((c) => c.collection === 'black-history');
  const people = getPeopleByCollection('black-history');
  const onCollages = new Set(bhCollages.flatMap((c) => c.personIds));
  const morePeople = people.filter((p) => !onCollages.has(p.id));

  return (
    <div className="collection-page">
      <div className="page-intro collection-intro paper-grain">
        <div className="container">
          <p className="eyebrow">Collection</p>
          <h1>{collection.title}</h1>
          <p className="lede">{collection.description}</p>
          <p className="collection-intro__meta">
            {numberWord(bhCollages.length)} approved {bhCollages.length === 1 ? 'collage' : 'collages'} ·{' '}
            {pluralize(people.length, 'person', 'people')} · plain sleeves, brand mark inside the collar
          </p>
          <div className="button-row collection-intro__actions">
            <Link to="/design" className="btn btn-primary">
              Design your shirt
              <ArrowRightIcon />
            </Link>
          </div>

          <nav className="jump-nav" aria-label="Collages in this collection">
            <p className="jump-nav__label" aria-hidden="true">
              Jump to a collage
            </p>
            <ul role="list">
              {bhCollages.map((collage) => (
                <li key={collage.id}>
                  <Link to={`#${collageAnchorId(collage.id)}`} className="jump-nav__link">
                    {collage.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>

      {bhCollages.map((collage, index) => (
        <CollageSection
          key={collage.id}
          collage={collage}
          eyebrow={`Collage ${index + 1} of ${bhCollages.length}`}
          priority={index === 0}
        />
      ))}

      {morePeople.length > 0 ? (
        <section className="collage-section" aria-labelledby="more-people-title">
          <div className="container">
            <h2 id="more-people-title" className="collage-section__title">
              More people in the collection
            </h2>
            <p className="collage-section__description">
              People in the collection who are not on an approved collage yet.
            </p>
            <ul className="person-grid person-grid--wide" role="list">
              {morePeople.map((person) => (
                <li key={person.id}>
                  <PersonCard person={person} />
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}
    </div>
  );
}
