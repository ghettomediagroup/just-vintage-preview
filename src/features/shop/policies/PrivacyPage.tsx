import { Link } from 'react-router';
import { PolicyLayout, PolicySection } from './PolicyLayout';

export function PrivacyPage() {
  return (
    <PolicyLayout
      title="Privacy"
      lede="What we collect when you order, why, and where it is kept."
      testId="privacy-page"
    >
      <PolicySection id="checkout" title="What we collect at checkout">
        <ul className="policy-list">
          <li>
            <strong>Name and email</strong>, to confirm your order and send updates about it.
          </li>
          <li>
            <strong>Phone number</strong>, only if you give one, in case we have a question about your order.
          </li>
          <li>
            <strong>Shipping address</strong>, to send your order.
          </li>
          <li>
            <strong>Order notes</strong>, if you add any.
          </li>
          <li>
            <strong>Your order</strong>: each design (person, quote, color and size), the quantities and the amounts.
          </li>
        </ul>
        <p>We use these details to make, ship and support your order, and for nothing else.</p>
      </PolicySection>

      <PolicySection id="storage" title="Where it is kept">
        <p>
          Orders are stored in the store’s database. Only the shop can see them, through an admin that requires a password.
        </p>
        <p>
          Anyone who has your order link can see that order’s status, items, your name and the city and state it ships to, so share
          the link with care.
        </p>
      </PolicySection>

      <PolicySection id="payments" title="Payments">
        <p>
          When card payment is on, payments are handled by Stripe on its own secure page. Your card details go to Stripe, not to
          us. Stripe’s{' '}
          <a href="https://stripe.com/privacy" target="_blank" rel="noopener noreferrer">
            privacy policy<span className="visually-hidden"> (opens in a new tab)</span>
          </a>{' '}
          covers what it collects.
        </p>
      </PolicySection>

      <PolicySection id="browser" title="Kept in this browser">
        <p>
          Your cart, your saved designs and the list of orders placed on this device are kept in this browser’s storage. They
          are not sent anywhere until you place an order. While you check out, what you type is kept in this browser tab so it is
          not lost if you leave the page; it is cleared when you place your order or close the tab.
        </p>
        <p>Clearing this site’s data in your browser removes all of it.</p>
      </PolicySection>

      <PolicySection id="cookies" title="Cookies and trackers">
        <p>
          The storefront sets no cookies. The shop’s admin uses one sign-in cookie for the shop owner. We use no advertising
          trackers.
        </p>
      </PolicySection>

      <PolicySection id="contact" title="Questions">
        <p>
          To ask about your information or an order, start from your order page. It shows your order number and how to reach the
          shop. You can find it under <Link to="/orders">Track your order</Link>.
        </p>
      </PolicySection>
    </PolicyLayout>
  );
}
