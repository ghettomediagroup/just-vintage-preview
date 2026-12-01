import { Link } from 'react-router';
import { CollageImage } from '../components/CollageImage';
import { COLLAR_SIZE, numberWord, personPath, pluralize } from '../components/catalogView';
import { FallbackImage } from '../components/FallbackImage';
import { ArrowRightIcon } from '../components/Icons';
import { SourceLink } from '../components/SourceLink';
import { Wordmark } from '../components/Wordmark';
import {
  collages,
  getCollection,
  getPeopleByCollection,
  getPerson,
  getQuoteTypeLabel,
  organizations,
  quotes,
} from '../data/catalog';
import type { Collage, CollectionInfo } from '../types/catalog';
import './HomePage.css';

const HERO_COLLAGE_ID = 'heritage-six';
/** Every line on this collage is printed exactly as documented (see docs/quote-audit.md). */
const BH_CARD_COLLAGE_ID = 'arts-and-liberation';
const D9_LEAD_COLLAGE_ID = 'omega-psi-phi-four-founders';

function collagesIn(collection: CollectionInfo['id']): Collage[] {
  return collages.filter((c) => c.collection === collection);
}

/** True when no one on the collage has a mockup that prints different words from the documented quote. */
function printsDocumentedWords(collage: Collage): boolean {
  return collage.personIds.every((id) => !getPerson(id)?.mockupNote);
}

/**
 * The Black History card's collage: the chosen one, otherwise another Black History collage
 * (not the hero) whose printed lines all match the documented quotes, otherwise any other one.
 */
export function pickBlackHistoryCardCollage(bhCollages: Collage[], heroId: string | undefined): Collage | undefined {
  const others = bhCollages.filter((c) => c.id !== heroId);
  return (
    others.find((c) => c.id === BH_CARD_COLLAGE_ID) ??
    others.find(printsDocumentedWords) ??
    others[0] ??
    bhCollages[0]
  );
}

/** A documented personal quote to show as an example of how quotes are sourced. */
function pickSampleQuote() {
  for (const quote of quotes) {
    if (quote.type !== 'personal' || !quote.onApprovedDesign) continue;
    const person = getPerson(quote.personId);
    if (person) return { quote, person };
  }
  return undefined;
}

export function HomePage() {
  const blackHistory = getCollection('black-history');
  const divineNine = getCollection('divine-nine');
  const bhCollages = collagesIn('black-history');
  const d9Collages = collagesIn('divine-nine');
  const hero = collages.find((c) => c.id === HERO_COLLAGE_ID) ?? bhCollages[0];
  const bhCardCollage = pickBlackHistoryCardCollage(bhCollages, hero?.id);
  const d9CardCollage = d9Collages.find((c) => c.id === D9_LEAD_COLLAGE_ID) ?? d9Collages[0];
  const sample = pickSampleQuote();
  const bhPeople = getPeopleByCollection('black-history').length;
  const d9People = getPeopleByCollection('divine-nine').length;

  return (
    <>
      <section className="home-hero paper-grain" data-testid="home-hero" aria-labelledby="home-title">
        <div className="container home-hero__grid">
          <div className="home-hero__copy">
            <p className="home-hero__brand">
              <span className="visually-hidden">Just Vintage, Not Forgotten</span>
              <Wordmark size="lg" />
            </p>
            <h1 id="home-title" className="home-hero__title">
              Their words still speak.
            </h1>
            <p className="home-hero__lede">
              Vintage tees printed with the documented words of Black historical figures and Divine Nine founders.
              {/* On phones the buttons say this, and the collage moves up into the first screen. */}
              <span className="home-hero__lede-more">
                {' '}
                Explore the collections, or start your own design: choose a person, choose their words, make it yours.
              </span>
            </p>
            <div className="button-row home-hero__actions">
              <Link to="/design" className="btn btn-primary btn-large">
                Design your shirt
                <ArrowRightIcon />
              </Link>
              <Link to="#collections" className="btn btn-secondary btn-large">
                Explore the collections
              </Link>
            </div>
            <p className="home-hero__note">
              <span className="home-hero__note-mark" aria-hidden="true" />
              Every quote links to a source you can check.
            </p>
          </div>

          {hero ? (
            <figure className="home-hero__art">
              <div className="home-hero__frame">
                <CollageImage
                  collage={hero}
                  priority
                  sizes="(min-width: 68em) 34rem, (min-width: 48em) 46vw, calc(100vw - 32px)"
                />
              </div>
              <figcaption className="home-hero__caption">
                <span>{hero.title}</span> · concept mockups
              </figcaption>
            </figure>
          ) : null}
        </div>
      </section>

      <section id="collections" className="section home-collections" aria-labelledby="collections-title">
        <div className="container">
          <div className="section-head">
            <p className="eyebrow">The collections</p>
            <h2 id="collections-title">Two collections to start from</h2>
            <p className="lede">
              Each approved design pairs one person with their own words, a washed cotton color and the brand mark inside
              the collar.
            </p>
          </div>
          <div className="collection-cards">
            <CollectionCard
              collection={blackHistory}
              collage={bhCardCollage}
              crop="two-rows"
              testId="collection-card-black-history"
              stats={[pluralize(bhCollages.length, 'approved collage'), pluralize(bhPeople, 'person', 'people')]}
            />
            <CollectionCard
              collection={divineNine}
              collage={d9CardCollage}
              testId="collection-card-divine-nine"
              stats={[pluralize(organizations.length, 'organization'), pluralize(d9People, 'founder design')]}
            />
          </div>
        </div>
      </section>

      <section className="section home-steps" aria-labelledby="steps-title">
        <div className="container">
          <div className="section-head">
            <p className="eyebrow">How it works</p>
            <h2 id="steps-title">Make it yours in three steps</h2>
          </div>
          <ol className="steps" role="list">
            <li className="steps__item">
              <span className="steps__number" aria-hidden="true">
                1
              </span>
              <h3 className="steps__title">Choose a person</h3>
              <p>Search Black historical figures and Divine Nine founders, or narrow the founders by organization.</p>
            </li>
            <li className="steps__item">
              <span className="steps__number" aria-hidden="true">
                2
              </span>
              <h3 className="steps__title">Choose their words</h3>
              <p>
                Pick one of that person’s documented quotes. Organization slogans are always labeled as slogans, never as
                someone’s personal words.
              </p>
            </li>
            <li className="steps__item">
              <span className="steps__number" aria-hidden="true">
                3
              </span>
              <h3 className="steps__title">Make it yours</h3>
              <p>
                Pick a washed cotton color and your size, check the front, the sleeves and the inside collar, then save the
                design.
              </p>
            </li>
          </ol>
          <Link to="/design" className="btn btn-primary">
            Start designing
            <ArrowRightIcon />
          </Link>
        </div>
      </section>

      <section className="section home-sourced" aria-labelledby="sourced-title">
        <div className="container home-sourced__grid">
          <div className="home-sourced__copy">
            <p className="eyebrow">Documented, not invented</p>
            <h2 id="sourced-title" className="section-title">
              Every quote comes with a source you can check
            </h2>
            <p className="lede">
              Quotes come from documented sources such as speeches, letters, books, archives and museum collections. Each
              one links to where it was published, so you can read it in its full context.
            </p>
            <p className="home-sourced__more">
              <Link to="/about#quotes" className="text-link">
                How quotes are chosen
              </Link>
            </p>
          </div>

          {sample ? (
            <figure className="sample-quote">
              <span className="sample-quote__mark" aria-hidden="true">
                “
              </span>
              <blockquote className="sample-quote__text">
                <p>{sample.quote.text}</p>
              </blockquote>
              <figcaption className="sample-quote__caption">
                <Link to={personPath(sample.person.id)} className="sample-quote__name">
                  {sample.person.displayName}
                </Link>
                <span className="sample-quote__meta">
                  <span className="type-label">{getQuoteTypeLabel(sample.quote)}</span>
                  <span className="sample-quote__source">
                    Source: <SourceLink href={sample.quote.sourceUrl}>{sample.quote.sourceTitle}</SourceLink>
                  </span>
                </span>
              </figcaption>
            </figure>
          ) : null}
        </div>
      </section>

      {hero?.collarImage ? (
        <section className="section home-collar" aria-labelledby="collar-title">
          <div className="container home-collar__grid">
            <div className="home-collar__copy">
              <p className="eyebrow">Inside the collar</p>
              <h2 id="collar-title" className="section-title">
                The mark sits where the label would be
              </h2>
              <p className="lede">
                Inside the back collar, every shirt is printed with the brand in two lines,{' '}
                <span className="nowrap">JUST VINTAGE</span> over <span className="nowrap">NOT FORGOTTEN</span>, with your
                size below. You can preview it in the customizer before you save.
              </p>
            </div>
            <figure className="home-collar__figure">
              <FallbackImage
                src={hero.collarImage}
                alt="Inside the back collar of a sand tee, printed in brick red: JUST VINTAGE over NOT FORGOTTEN, with the size XL below."
                width={COLLAR_SIZE.width}
                height={COLLAR_SIZE.height}
                fallbackLabel="Inside collar print"
                className="home-collar__image"
              />
            </figure>
          </div>
        </section>
      ) : null}

      <section className="home-final" aria-labelledby="final-title">
        <div className="container home-final__inner">
          <h2 id="final-title" className="home-final__title">
            {numberWord(bhCollages.length + d9Collages.length)} approved collages. One shirt that is yours.
          </h2>
          <Link to="/design" className="btn btn-primary btn-large">
            Design your shirt
            <ArrowRightIcon />
          </Link>
        </div>
      </section>
    </>
  );
}

interface CollectionCardProps {
  collection: CollectionInfo;
  collage: Collage | undefined;
  /** "two-rows" frames the first two rows of shirts on a three-row collage, cut between rows. */
  crop?: 'two-rows';
  testId: string;
  stats: string[];
}

function CollectionCard({ collection, collage, crop, testId, stats }: CollectionCardProps) {
  const titleId = `collection-${collection.id}-title`;
  return (
    <article className="collection-card" data-testid={testId} aria-labelledby={titleId}>
      <div className={crop ? `collection-card__media collection-card__media--${crop}` : 'collection-card__media'}>
        {collage ? (
          <CollageImage
            collage={collage}
            alt=""
            sizes="(min-width: 75em) 35rem, (min-width: 48em) 46vw, calc(100vw - 32px)"
            className="collection-card__image"
          />
        ) : null}
      </div>
      <div className="collection-card__body">
        <p className="eyebrow">Collection</p>
        <h3 id={titleId} className="collection-card__title">
          <Link to={collection.path} className="collection-card__link">
            {collection.name}
          </Link>
        </h3>
        <p className="collection-card__text">{collection.description}</p>
        <p className="collection-card__stats">{stats.join(' · ')}</p>
        <span className="collection-card__cta" aria-hidden="true">
          Explore the collection
          <ArrowRightIcon />
        </span>
      </div>
    </article>
  );
}
