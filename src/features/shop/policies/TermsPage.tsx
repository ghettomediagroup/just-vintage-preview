import { Link } from 'react-router';
import { PolicyLayout, PolicySection } from './PolicyLayout';

export function TermsPage() {
  return (
    <PolicyLayout title="Terms of sale" lede="The short version of how buying a shirt here works." testId="terms-page">
      <PolicySection id="prices" title="Prices">
        <p>
          Prices are in US dollars. Shipping, and sales tax where it applies, are shown before you place your order, and the
          total you confirm at checkout is what you pay.
        </p>
      </PolicySection>

      <PolicySection id="printed-to-order" title="Printed to order">
        <p>
          Each shirt is printed after you order it, with the person, quote, color and size you chose. Returns are covered in{' '}
          <Link to="/shipping-returns">shipping and returns</Link>. If we have to cancel an order after it is paid, you get a full
          refund.
        </p>
        <p>Shirt images on this site are concept mockups and previews. The printed shirt can differ slightly in color.</p>
      </PolicySection>

      <PolicySection id="quotes" title="The words on the shirts">
        <p>
          Every quote is documented, and each product page shows its source. Excerpts from longer passages are marked as
          excerpts.
        </p>
        <p>
          Organization slogans and mottos are labeled as organization lines, for example “Sigma Gamma Rho slogan”, and are never
          presented as a person’s own words. On those shirts the founder is honored by name, not quoted.
        </p>
      </PolicySection>

      <PolicySection id="independent" title="An independent shop">
        <p data-testid="terms-independence">
          Just Vintage, Not Forgotten is an independent shop. It is not affiliated with or endorsed by any Divine Nine
          organization, the National Pan-Hellenic Council, or the estates or families of the people featured.
        </p>
      </PolicySection>

      <PolicySection id="demo" title="Demo orders">
        <p>While the store is in preview mode, orders are demo orders. No card is charged and nothing is printed or shipped.</p>
      </PolicySection>

      <PolicySection id="changes" title="Changes">
        <p>These terms may be updated. The version on this page when you place an order applies to that order.</p>
      </PolicySection>
    </PolicyLayout>
  );
}
