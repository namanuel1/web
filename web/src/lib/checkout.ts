const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:5001/financeresearcher/us-central1/api";

/**
 * Creates a Stripe checkout session and redirects the browser to it.
 * Returns the checkout URL on success; throws on failure.
 */
export async function redirectToCheckout(idToken: string, lookupKey: string): Promise<string> {
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  const response = await fetch(`${API_BASE}/checkout/create-checkout-session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      lookup_key: lookupKey,
      success_url: `${origin}/dashboards?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?checkout=cancelled#pricing`,
    }),
  });

  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || "Failed to create checkout session");
  }

  const data = await response.json();
  if (!data.success || !data.url) {
    throw new Error("No checkout URL received");
  }

  return data.url;
}
