import { Link } from 'react-router';
import { sizes } from '../../../data/catalog';
import { formatMoney } from '../../../lib/pricing';
import { SIZE_GUIDE_NOTE, SIZE_MEASUREMENTS, toCm } from '../sizeGuide';
import { useStoreConfig } from '../useStoreConfig';
import { PolicyLayout, PolicySection } from './PolicyLayout';

export function SizeGuidePage() {
  const { pricing } = useStoreConfig();
  const upcharges = sizes
    .map((size) => ({ id: size.id, cents: pricing.sizeUpchargeCents[size.id] ?? 0 }))
    .filter((u) => u.cents > 0);
  const label = (id: string) => sizes.find((s) => s.id === id)?.label ?? id;

  return (
    <PolicyLayout
      title="Size guide"
      lede="Each shirt is printed to order, so it is worth checking your size first."
      testId="size-guide-page"
    >
      <PolicySection id="measurements" title="Measurements">
        <p className="policy-note" data-testid="size-guide-note">
          {SIZE_GUIDE_NOTE}
        </p>
        <div className="size-table__wrap" role="region" aria-labelledby="size-table-caption" tabIndex={0}>
          <table className="size-table">
            <caption id="size-table-caption">Measured flat, in inches (centimeters in brackets)</caption>
            <thead>
              <tr>
                <th scope="col">Size</th>
                <th scope="col">Chest width</th>
                <th scope="col">Body length</th>
              </tr>
            </thead>
            <tbody>
              {SIZE_MEASUREMENTS.map((row) => (
                <tr key={row.size}>
                  <th scope="row">
                    <span className="size-table__id">{row.size}</span>
                    <span className="size-table__label">{label(row.size)}</span>
                  </th>
                  <td>
                    {row.chestWidthIn} in <span className="size-table__cm">({toCm(row.chestWidthIn)} cm)</span>
                  </td>
                  <td>
                    {row.bodyLengthIn} in <span className="size-table__cm">({toCm(row.bodyLengthIn)} cm)</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {upcharges.length > 0 ? (
          <p>
            {upcharges.map((u, i) => (
              <span key={u.id}>
                {i > 0 ? (i === upcharges.length - 1 ? ' and ' : ', ') : null}
                {u.id} adds {formatMoney(u.cents)}
              </span>
            ))}{' '}
            to the price of a shirt.
          </p>
        ) : null}
      </PolicySection>

      <PolicySection id="how-to-measure" title="How to measure">
        <ol className="policy-steps">
          <li>Lay a T-shirt that fits you well flat on a table.</li>
          <li>
            <strong>Chest width:</strong> measure straight across the front, 1 inch below the armholes.
          </li>
          <li>
            <strong>Body length:</strong> measure from the highest point of the shoulder, next to the collar, down to the hem.
          </li>
          <li>Choose the size closest to your shirt’s numbers.</li>
        </ol>
      </PolicySection>

      <PolicySection id="exchanges" title="If the size is wrong">
        <p>
          Because every shirt is printed to order, size exchanges are at the shop’s discretion. See{' '}
          <Link to="/shipping-returns">shipping and returns</Link> for misprints, damage or the wrong item.
        </p>
        <p>The size you choose is also printed inside the back collar, under the brand mark.</p>
      </PolicySection>
    </PolicyLayout>
  );
}
