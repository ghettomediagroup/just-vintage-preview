import { Link } from 'react-router';
import { formatMoney } from '../../../lib/pricing';
import { useStoreConfig } from '../useStoreConfig';
import { PolicyLayout, PolicySection } from './PolicyLayout';

export function ShippingReturnsPage() {
  const { pricing } = useStoreConfig();
  const threshold = pricing.freeShippingThresholdCents;

  return (
    <PolicyLayout
      title="Shipping and returns"
      lede="Every shirt is printed to order and shipped within the United States."
      testId="shipping-returns-page"
    >
      <PolicySection id="shipping" title="Shipping">
        <ul className="policy-list">
          <li>We ship within the United States only.</li>
          <li data-testid="shipping-rate">
            {pricing.shippingFlatCents === 0 ? (
              'Shipping is free.'
            ) : (
              <>
                Shipping is a flat <strong>{formatMoney(pricing.shippingFlatCents)}</strong> per order.
                {threshold !== null ? (
                  <>
                    {' '}
                    Orders of <strong>{formatMoney(threshold)}</strong> or more ship free.
                  </>
                ) : null}
              </>
            )}
          </li>
          <li>When your order ships, its tracking number appears on your order page.</li>
        </ul>
      </PolicySection>

      <PolicySection id="production" title="Production time">
        <p data-testid="production-time">{pricing.productionTimeText}</p>
        <p>
          You can follow each step on your order page. Find it from the link in your confirmation, or under{' '}
          <Link to="/orders">Track your order</Link>.
        </p>
      </PolicySection>

      <PolicySection id="returns" title="Returns">
        <p>
          Each shirt is printed after you order it, with the person, quote, color and size you chose, so we cannot take returns
          for a change of mind.
        </p>
        <p>
          If your shirt arrives <strong>misprinted</strong>, <strong>damaged</strong>, or is <strong>not the item you ordered</strong>,
          tell us within <strong>30 days</strong> of delivery and include a photo. We will reprint it or refund it.
        </p>
        <p>
          To report a problem, reply to any email we sent about your order with your order number (it starts with JV-) and the
          photo.
        </p>
      </PolicySection>

      <PolicySection id="exchanges" title="Size exchanges">
        <p>
          Size exchanges are at the shop’s discretion. Please check the <Link to="/size-guide">size guide</Link> before you
          order.
        </p>
      </PolicySection>

      <PolicySection id="demo" title="Demo orders">
        <p>
          While the store is in preview mode, checkout says so, and orders placed there are demo orders: no card is charged and
          nothing is printed or shipped.
        </p>
      </PolicySection>
    </PolicyLayout>
  );
}
