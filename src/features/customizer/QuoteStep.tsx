import { useId } from 'react';
import { getQuoteTypeLabel } from '../../data/catalog';
import { attributionFor } from '../../lib/summary';
import { getOrderedQuoteOptions } from '../../lib/useDesignState';
import { LinkifiedText } from '../../components/LinkifiedText';
import { SourceLink } from '../../components/SourceLink';
import type { Person, Quote } from '../../types/catalog';
import { StepHeader } from './StepHeader';

export interface QuoteStepProps {
  headingId: string;
  person?: Person;
  selectedQuoteId?: string;
  onSelect: (quoteId: string) => void;
  /** Goes back to the person step (used by the empty state). */
  onChangePerson: () => void;
}

export const SLOGAN_GROUP_LABEL = 'Organization slogan (not a personal quote)';

export function defaultNoQuoteNote(person: Person): string {
  return `We only print words we can trace to a reliable source, and we have not documented a quote from ${person.displayName} yet.`;
}

/** Shown above the organization line when a founder has no documented personal quote and no note of their own. */
export function defaultSloganOnlyNote(person: Person): string {
  return `We have not documented a personal quote from ${person.displayName} yet. The organization line below is labeled as such and is never presented as words spoken by ${person.displayName}.`;
}

export function QuoteStep({ headingId, person, selectedQuoteId, onSelect, onChangePerson }: QuoteStepProps) {
  const uid = useId();

  if (!person) {
    return (
      <section className="cz-step" data-testid="step-quote" aria-labelledby={headingId}>
        <StepHeader headingId={headingId} number={2} title="Choose a quote" />
        <p className="cz-note">Choose a person first. Their documented quotes will appear here.</p>
      </section>
    );
  }

  const { personal, slogans } = getOrderedQuoteOptions(person);
  const total = personal.length + slogans.length;
  const name = person.displayName;
  const sloganOnly = personal.length === 0 && slogans.length > 0;

  const renderOption = (quote: Quote) => {
    const inputId = `${uid}-quote-${quote.id}`;
    const sourceId = `${inputId}-source`;
    const checked = quote.id === selectedQuoteId;
    const isSlogan = quote.type === 'organization-slogan';
    return (
      <div
        key={quote.id}
        className={`cz-quote${checked ? ' is-checked' : ''}${isSlogan ? ' cz-quote--slogan' : ''}`}
        data-testid={`quote-option-${quote.id}`}
      >
        {/* The radio covers this whole area, so the quote itself is the target. The source link sits outside it. */}
        <div className="cz-quote__choice">
          <input
            id={inputId}
            className="cz-radio"
            type="radio"
            name={`${uid}-quote`}
            value={quote.id}
            checked={checked}
            onChange={() => onSelect(quote.id)}
            aria-describedby={sourceId}
          />
          <label htmlFor={inputId} className="cz-quote__label">
            <span className="cz-quote__tags">
              <span className={`cz-tag${isSlogan ? ' cz-tag--slogan' : ''}`}>{getQuoteTypeLabel(quote)}</span>
              {quote.onApprovedDesign ? <span className="cz-tag cz-tag--approved">On the approved design</span> : null}
            </span>
            <span className="cz-quote__text">“{quote.text}”</span>
            <span className="cz-quote__by">{attributionFor({ person, quote })}</span>
          </label>
        </div>
        <p className="cz-quote__source" id={sourceId}>
          <span className="cz-quote__source-label">Source:</span>{' '}
          <SourceLink href={quote.sourceUrl} className="cz-source">
            {quote.sourceTitle}
          </SourceLink>
          {quote.ownerSupplied ? (
            <span className="cz-quote__flag">Supplied with the original design brief; not yet independently confirmed.</span>
          ) : null}
        </p>
        {quote.context ? (
          <details className="cz-quote__context">
            <summary>Context</summary>
            {/* Web addresses in the context become named source links, as on the product page. */}
            <p>
              <LinkifiedText text={quote.context} />
            </p>
          </details>
        ) : null}
      </div>
    );
  };

  return (
    <section className="cz-step" data-testid="step-quote" aria-labelledby={headingId}>
      <StepHeader
        headingId={headingId}
        number={2}
        title="Choose a quote"
        intro={total > 0 ? <>Only documented words connected to {name} appear here, each with its source.</> : undefined}
      />

      {total === 0 ? (
        <div className="cz-empty" data-testid="quote-empty">
          <h3 className="cz-empty__title">No documented quote yet</h3>
          <p>{person.noQuoteNote ?? defaultNoQuoteNote(person)}</p>
          <p>Choose another person to keep designing.</p>
          <button type="button" className="btn btn-secondary" onClick={onChangePerson}>
            Choose another person
          </button>
        </div>
      ) : null}

      {sloganOnly ? (
        <div className="cz-note" data-testid="quote-no-personal">
          <p>{person.noQuoteNote ?? defaultSloganOnlyNote(person)}</p>
          {total === 1 ? <p>The organization line is the only option for {name}, so it is already selected.</p> : null}
        </div>
      ) : total === 1 ? (
        <p className="cz-note">This is the only documented option for {name}, so it is already selected.</p>
      ) : null}

      {person.mockupNote ? <p className="cz-note cz-note--plain">{person.mockupNote}</p> : null}

      {personal.length > 0 ? (
        <fieldset className="cz-quotes">
          <legend className="cz-label">Quotes by {name}</legend>
          <div className="cz-quotes__list">{personal.map(renderOption)}</div>
        </fieldset>
      ) : null}

      {slogans.length > 0 ? (
        <fieldset className="cz-quotes cz-quotes--slogans">
          <legend className="cz-label">{SLOGAN_GROUP_LABEL}</legend>
          <p className="cz-quotes__help">
            A slogan is never attributed to {name}. It prints with its label and “{attributionFor({ person, quote: slogans[0] })}”.
          </p>
          <div className="cz-quotes__list">{slogans.map(renderOption)}</div>
        </fieldset>
      ) : null}
    </section>
  );
}
