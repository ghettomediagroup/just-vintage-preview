import { useId, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { getCollection, getGarmentsForCollection, sizes } from '../../data/catalog';
import { useStoreConfig } from '../shop/useStoreConfig';
import { formatRatio } from '../../lib/contrast';
import { MIN_INK_CONTRAST, pickInk } from '../../lib/ink';
import { formatMoney, fromPriceCents, unitPriceCents } from '../../lib/pricing';
import type { ResolvedDesign, SizeId } from '../../types/catalog';
import { StepHeader } from './StepHeader';

export interface CustomizeStepProps {
  headingId: string;
  design: ResolvedDesign;
  onSelectGarment: (garmentId: string) => void;
  onSelectSize: (size: SizeId) => void;
  /** Review, summary and sharing, rendered at the end of the step. */
  children?: ReactNode;
}

export const APPROVED_COLOR_LABEL = 'Approved color';

export function CustomizeStep({ headingId, design, onSelectGarment, onSelectSize, children }: CustomizeStepProps) {
  const uid = useId();
  const { person, organization, garment: selectedGarment, ink, size } = design;
  const garments = getGarmentsForCollection(person.collection);
  const collectionName = getCollection(person.collection).name;
  const sizeHintId = `${uid}-size-hint`;
  const inkId = `${uid}-ink`;
  const { pricing, loading: pricesLoading } = useStoreConfig();
  const threshold = pricing.freeShippingThresholdCents;

  return (
    <section className="cz-step" data-testid="step-customize" aria-labelledby={headingId}>
      <StepHeader
        headingId={headingId}
        number={3}
        title="Pick a color and size"
        intro="The print ink is matched to each color automatically so the words stay easy to read."
      />

      <fieldset className="cz-group" aria-describedby={inkId}>
        <legend className="cz-group__legend">
          Shirt color <span className="cz-group__value">{selectedGarment.name}</span>
        </legend>
        <p className="cz-group__help">Colors offered for the {collectionName} collection.</p>
        <div className="cz-swatches">
          {garments.map((garment) => {
            const inputId = `${uid}-garment-${garment.id}`;
            const approved = garment.id === person.defaultGarmentId;
            return (
              <div key={garment.id} className="cz-swatch" data-testid={`garment-option-${garment.id}`}>
                <input
                  id={inputId}
                  className="cz-swatch__input"
                  type="radio"
                  name={`${uid}-garment`}
                  value={garment.id}
                  checked={garment.id === selectedGarment.id}
                  onChange={() => onSelectGarment(garment.id)}
                />
                <label htmlFor={inputId} className="cz-swatch__label">
                  <span
                    className="cz-swatch__chip"
                    style={
                      { '--swatch': garment.hex, '--swatch-ink': pickInk(garment, organization).ink.hex } as CSSProperties
                    }
                    aria-hidden="true"
                  >
                    <svg className="cz-swatch__check" viewBox="0 0 16 16" width="20" height="20" focusable="false">
                      <path
                        d="M3.5 8.5l3 3 6-7"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <span className="cz-swatch__name">{garment.name}</span>
                  {approved ? <span className="cz-swatch__badge">{APPROVED_COLOR_LABEL}</span> : null}
                </label>
              </div>
            );
          })}
        </div>
        <p className="cz-ink" id={inkId}>
          <span className="cz-ink__dot" style={{ '--ink': ink.hex } as CSSProperties} aria-hidden="true" />
          <span>
            Print ink: <strong>{ink.name}</strong>
            <span className="cz-ink__ratio">
              {' '}
              · contrast {formatRatio(ink.contrast)} (at least {formatRatio(MIN_INK_CONTRAST)})
            </span>
          </span>
        </p>
      </fieldset>

      <fieldset className="cz-group" aria-describedby={size ? undefined : sizeHintId}>
        <legend className="cz-group__legend">
          Size <span className="cz-group__value">{size ?? 'Required'}</span>
        </legend>
        {size ? null : (
          <p className="cz-group__help cz-group__help--attention" id={sizeHintId}>
            Choose a size to save your design. It also prints inside the collar.
          </p>
        )}
        <div className="cz-sizes">
          {sizes.map((option) => {
            const inputId = `${uid}-size-${option.id}`;
            const extra = pricing.sizeUpchargeCents[option.id] ?? 0;
            return (
              <div key={option.id} className="cz-size" data-testid={`size-option-${option.id}`}>
                <input
                  id={inputId}
                  className="cz-size__input"
                  type="radio"
                  name={`${uid}-size`}
                  value={option.id}
                  checked={option.id === size}
                  onChange={() => onSelectSize(option.id)}
                  required
                />
                <label htmlFor={inputId} className="cz-size__label">
                  <span className="cz-size__id">{option.id}</span>
                  <span className="visually-hidden">,</span>{' '}
                  <span className="cz-size__name">{option.label}</span>
                  {extra > 0 ? (
                    <span className="cz-size__extra" data-testid={`size-upcharge-${option.id}`}>
                      <span aria-hidden="true">+{formatMoney(extra)}</span>
                      <span className="visually-hidden">, {formatMoney(extra)} more</span>
                    </span>
                  ) : null}
                </label>
              </div>
            );
          })}
        </div>
        <p className="cz-size-foot">
          <Link to="/size-guide" className="cz-size-foot__link" data-testid="size-guide-link">
            Size guide
          </Link>
          <span className="cz-size-foot__text">Chest width and body length for each size.</span>
        </p>
      </fieldset>

      <div className="cz-price" data-testid="unit-price" aria-busy={pricesLoading || undefined}>
        <p className="cz-price__line">
          <span className="cz-price__label">{size ? 'Price' : 'From'}</span>{' '}
          <strong className="cz-price__amount">{formatMoney(size ? unitPriceCents(size, pricing) : fromPriceCents(pricing))}</strong>{' '}
          <span className="cz-price__per">{size ? `per shirt in ${size}` : 'per shirt'}</span>
        </p>
        <p className="cz-price__note">
          {pricing.productionTimeText}
          {threshold !== null ? ` Free shipping on orders of ${formatMoney(threshold)} or more.` : ''}
        </p>
      </div>

      {children}
    </section>
  );
}
