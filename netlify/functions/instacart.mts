import type { Config } from "@netlify/functions";

// Instacart Developer Platform: "Create shopping list page".
// https://docs.instacart.com/developer_platform_api/api/products/create_shopping_list_page
const BASES = {
  production: "https://connect.instacart.com",
  development: "https://connect.dev.instacart.tools",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Turns the grocery list into an Instacart shopping list page, so the key
 * stays server-side.
 *   POST /api/instacart  { title, items: [{ name, display_text? }], linkback? }  → { url }
 * The shopper picks the store on Instacart; the API can't choose it for them.
 */
export default async (req: Request) => {
  const apiKey = Netlify.env.get("INSTACART_API_KEY");
  if (!apiKey) return json({ error: "not_configured" }, 503);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }

  const lineItems = (Array.isArray(body?.items) ? body.items : [])
    .slice(0, 200)
    // deno-lint-ignore no-explicit-any
    .map((it: any) => {
      const name = clean(it?.name, 120);
      const display = clean(it?.display_text, 200);
      return name ? (display ? { name, display_text: display } : { name }) : null;
    })
    .filter(Boolean);
  if (lineItems.length === 0) return json({ error: "empty_list" }, 400);

  const payload: Record<string, unknown> = {
    title: clean(body?.title, 120) || "Grocery list",
    link_type: "shopping_list",
    expires_in: 30,
    line_items: lineItems,
  };
  const linkback = clean(body?.linkback, 300);
  if (/^https:\/\//.test(linkback)) payload.landing_page_configuration = { partner_linkback_url: linkback };

  const env = Netlify.env.get("INSTACART_ENV") === "development" ? "development" : "production";
  const res = await fetch(`${BASES[env]}/idp/v1/products/products_link`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (res.status === 401 || res.status === 403) return json({ error: "bad_key" }, 502);
  if (res.status === 429) return json({ error: "rate_limited" }, 429);
  if (!res.ok) return json({ error: "upstream_error", status: res.status }, 502);

  const data = await res.json().catch(() => ({}));
  if (!data?.products_link_url) return json({ error: "upstream_error" }, 502);
  return json({ url: data.products_link_url });
};

export const config: Config = {
  path: "/api/instacart",
};
