/**
 * What to print for one order item. Every printed detail comes from the order's snapshot
 * (copied when the order was placed), never from today's catalog. The shirt drawing is rebuilt
 * from the snapshot's ids; when the catalog no longer has that design, only the text is shown.
 */
import type { ResolvedDesign } from '../../types/catalog';
import type { OrderItemSnapshot } from '../../types/commerce';
import { assetUrl } from '../../lib/basePath';
import { resolveDesign } from '../../lib/resolveDesign';
import { ShirtPreview } from '../../preview';
import { money } from './format';
import { Swatch } from './ui';

export interface SnapshotDesign {
  /** The design rebuilt from today's catalog, or null when it no longer resolves. */
  design: ResolvedDesign | null;
  /** True when today's catalog draws something different from what was sold (quote text, ink or color). */
  changed: boolean;
}

const sameHex = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function designFromSnapshot(item: OrderItemSnapshot): SnapshotDesign {
  const design = resolveDesign({ personId: item.personId, quoteId: item.quoteId, garmentId: item.garmentId, size: item.size });
  if (!design || !design.quote || design.garment.id !== item.garmentId || design.size !== item.size) {
    return { design: null, changed: true };
  }
  const changed = design.quote.text !== item.quoteText || !sameHex(design.ink.hex, item.inkHex) || !sameHex(design.garment.hex, item.garmentHex);
  return { design, changed };
}

/** "Omega Psi Phi · ΩΨΦ · founded 1911" or "Black History Collection". */
export function itemCollectionLine(item: OrderItemSnapshot): string {
  if (item.collection === 'divine-nine') {
    const parts = [item.organizationName, item.greekLetters, item.foundingYear ? `founded ${item.foundingYear}` : undefined].filter(Boolean);
    return parts.length ? `Divine Nine Founders · ${parts.join(' · ')}` : 'Divine Nine Founders';
  }
  return 'Black History Collection';
}

function InkValue({ name, hex }: { name: string; hex: string }) {
  return (
    <span className="adm-ink">
      <Swatch hex={hex} />
      <span>
        {name} <span className="adm-hex">{hex.toUpperCase()}</span>
      </span>
    </span>
  );
}

export interface SpecTableProps {
  item: OrderItemSnapshot;
  /** Caption for screen readers, e.g. "Print spec, item 1 of 2". */
  caption: string;
}

/** The production spec, top to bottom in the order a printer works. */
export function SpecTable({ item, caption }: SpecTableProps) {
  const portraitUsed = item.portrait?.mode === 'light-on-dark' ? 'light' : 'dark';
  return (
    <table className="adm-spec" data-testid="production-spec">
      <caption className="visually-hidden">{caption}</caption>
      <tbody>
        <tr>
          <th scope="row">Quantity</th>
          <td data-testid="spec-qty">{item.qty}</td>
        </tr>
        <tr>
          <th scope="row">Size</th>
          <td data-testid="spec-size">{item.size}</td>
        </tr>
        <tr>
          <th scope="row">Shirt color</th>
          <td data-testid="spec-garment">
            <InkValue name={item.garmentName} hex={item.garmentHex} />
          </td>
        </tr>
        <tr>
          <th scope="row">Quote, exactly as printed</th>
          <td className="adm-spec__quote" data-testid="spec-quote">
            {item.quoteText}
          </td>
        </tr>
        {item.quoteLabel && (
          <tr>
            <th scope="row">Slogan label</th>
            <td data-testid="spec-label">
              <span className="adm-spec__caps">{item.quoteLabel}</span>
              <span className="adm-spec__note">Organization slogan, not a personal quote. Printed under the slogan.</span>
            </td>
          </tr>
        )}
        <tr>
          <th scope="row">Attribution line</th>
          <td className="adm-spec__attr" data-testid="spec-attribution">
            {item.attributionLine}
          </td>
        </tr>
        <tr>
          <th scope="row">Print ink</th>
          <td data-testid="spec-ink">
            <InkValue name={item.inkName} hex={item.inkHex} />
          </td>
        </tr>
        <tr>
          <th scope="row">Portrait</th>
          <td data-testid="spec-portrait">
            {item.portrait ? (
              <>
                {item.portraitInkName && item.portraitInkHex ? (
                  <InkValue name={item.portraitInkName} hex={item.portraitInkHex} />
                ) : (
                  <InkValue name={item.inkName} hex={item.inkHex} />
                )}
                <span className="adm-spec__files">
                  <a href={assetUrl(item.portrait.light)} target="_blank" rel="noopener" className="adm-link">
                    Light ink mask{portraitUsed === 'light' ? ' (use this one)' : ''}
                    <span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                  <a href={assetUrl(item.portrait.dark)} target="_blank" rel="noopener" className="adm-link">
                    Dark ink mask{portraitUsed === 'dark' ? ' (use this one)' : ''}
                    <span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                </span>
              </>
            ) : (
              'No portrait (type only)'
            )}
          </td>
        </tr>
        {item.sleeves ? (
          <>
            <tr>
              <th scope="row">Wearer's right sleeve</th>
              <td data-testid="spec-sleeve-right">
                <span className="adm-spec__big">{item.sleeves.wearerRight}</span>
                <span className="adm-spec__note">Founding year</span>
              </td>
            </tr>
            <tr>
              <th scope="row">Wearer's left sleeve</th>
              <td data-testid="spec-sleeve-left">
                <span className="adm-spec__big" lang="el">
                  {item.sleeves.wearerLeft}
                </span>
                <span className="adm-spec__note">Greek letters</span>
              </td>
            </tr>
          </>
        ) : (
          <tr>
            <th scope="row">Sleeves</th>
            <td data-testid="spec-sleeves-plain">Plain sleeves</td>
          </tr>
        )}
        <tr>
          <th scope="row">Inside collar</th>
          <td data-testid="spec-collar">
            <span className="adm-spec__collar">
              {item.collarLines.map((line, i) => (
                <span key={i}>{line}</span>
              ))}
            </span>
          </td>
        </tr>
        <tr>
          <th scope="row">Quote source</th>
          <td>
            <a href={item.sourceUrl} target="_blank" rel="noopener" className="adm-link adm-link--url" data-testid="spec-source">
              {item.sourceUrl.replace(/^https?:\/\//, '')}
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export interface OrderItemCardProps {
  item: OrderItemSnapshot;
  index: number;
  count: number;
}

/** One item on the order page: shirt thumbnail, heading, price and the spec table. */
export function OrderItemCard({ item, index, count }: OrderItemCardProps) {
  const { design, changed } = designFromSnapshot(item);
  return (
    <article className="adm-item" data-testid={`order-item-${index}`} aria-labelledby={`adm-item-${index}-title`}>
      <div className="adm-item__media">
        {design ? (
          <ShirtPreview design={design} view="front" variant="thumb" className="adm-item__thumb" />
        ) : (
          <p className="adm-item__nopreview" data-testid="no-preview">
            No drawing: this design is no longer in the catalog. Print from the spec.
          </p>
        )}
        {design && changed && (
          <p className="adm-item__changed" data-testid="catalog-changed">
            The catalog has changed since this sale. Print from the spec, not the drawing.
          </p>
        )}
      </div>
      <div className="adm-item__body">
        <p className="adm-item__eyebrow">
          Item {index + 1} of {count} · {itemCollectionLine(item)}
        </p>
        <h3 id={`adm-item-${index}-title`} className="adm-item__title">
          {item.personName}
        </h3>
        <p className="adm-item__price">
          {item.qty} × {money(item.unitPriceCents)} = <strong>{money(item.qty * item.unitPriceCents)}</strong>
        </p>
        <SpecTable item={item} caption={`Print spec, item ${index + 1} of ${count}: ${item.personName}`} />
      </div>
    </article>
  );
}
