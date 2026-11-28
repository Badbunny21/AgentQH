import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Pricing — Agent HQ',
  description: 'Agent HQ does not sell a subscription yet.',
};

export default function PricingPage() {
  return (
    <article className="container legal-page">
      <p className="eyebrow">Pricing</p>
      <h1>No subscription is for sale</h1>
      <p>
        Business pricing has not been validated. Nothing on this site is for sale, and there is no checkout.
      </p>
      <p>
        Financial intelligence inside the app reports stored work and says when cost data is missing. It does not estimate a bill.
      </p>
      <p><Link href="/#early-access">Request early access</Link> or <Link href="/login">sign in</Link>.</p>
    </article>
  );
}
