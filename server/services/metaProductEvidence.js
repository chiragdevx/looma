const graphBase = 'https://graph.facebook.com/v23.0/';
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const rateLimitCodes = new Set([4, 17, 32, 613, 80004]);
const adFields = 'id,account_id,created_time,updated_time,creative{link_url,object_story_spec,asset_feed_spec,product_set_id}';

function productDestination(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
    const path = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:collections\/[^/]+\/)?products\/([a-z0-9-]+)\/?$/i);
    if (!path) return null;
    return { key: `${url.hostname.replace(/^www\./, '')}/${path[1]}`, variant: url.searchParams.get('variant') };
  } catch {
    return null;
  }
}

export function verifiedCreativeProduct(creative, productsByDestination) {
  if (!creative || creative.product_set_id) return null;
  const story = creative.object_story_spec ?? {};
  const allLinks = [
    creative.link_url, story.link_data?.link, story.link_data?.call_to_action?.value?.link,
    story.video_data?.call_to_action?.value?.link,
    ...(story.link_data?.child_attachments ?? []).map(child => child.link),
    ...(creative.asset_feed_spec?.link_urls ?? []).map(link => link.website_url)
  ].filter(Boolean);
  if (!allLinks.length) return null;
  const destinations = allLinks.map(productDestination);
  if (destinations.some(destination => !destination || destination.key !== destinations[0].key)) return null;
  const candidates = productsByDestination.get(destinations[0].key) ?? [];
  if (!candidates.length || new Set(candidates.map(p => p.shopify_product_id)).size !== 1) return null;
  const variant = new Set(destinations.map(destination => destination.variant).filter(Boolean));
  if (variant.size > 1) return null;
  const [variantId] = variant;
  if (variantId) {
    const matching = candidates.filter(p => String(p.shopify_variant_id ?? p.variant_id) === variantId);
    return matching.length === 1 ? matching[0].id : null;
  }
  return candidates.length === 1 ? candidates[0].id : null;
}

async function readGraph(path, parameters, token, signal) {
  const url = new URL(path, graphBase);
  for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error) {
    const code = Number(data?.error?.code);
    const detail = String(data?.error?.message ?? '');
    const unknownField = detail.match(/nonexisting field \(([a-z_]+)\)/i)?.[1];
    const unsupportedObject = /Unsupported get request/i.test(detail);
    const reason = unknownField ? ` field ${unknownField}` : unsupportedObject ? ' object unavailable' : '';
    const error = new Error(`Meta product evidence HTTP ${response.status}${code ? ` code ${code}` : ''}${reason}`);
    error.rateLimited = response.status === 429 || rateLimitCodes.has(code);
    if (error.rateLimited) {
      try {
        const usage = JSON.parse(response.headers.get('x-business-use-case-usage') || '{}');
        const minutes = Object.values(usage).flat()
          .map(item => item?.estimated_time_to_regain_access).filter(Number.isFinite);
        error.retryAfterMinutes = minutes.length ? Math.max(...minutes) : null;
      } catch {
        error.retryAfterMinutes = null;
      }
    }
    throw error;
  }
  return data;
}

const nonCreativeActions = new Set([
  'create_ad', 'add_ad', 'update_ad_name', 'update_ad_run_status', 'update_ad_status',
  'update_ad_effective_status', 'ad_delivered', 'first_delivery', 'ad_review',
  'update_ad_review', 'update_ad_status_after_review',
  'update_ad_friendly_name', 'ad_review_approved', 'ad_review_declined',
  'update_ad_run_status_to_be_set_after_review', 'first_delivery_event'
]);

async function readActivityHistory(account, earliest, read) {
  // Include the start of this reporting date in every supported Meta account timezone.
  const since = Math.floor(Date.parse(earliest + 'T00:00:00Z') / 1000) - 86400;
  const latestEvents = new Map();
  const changeEvents = new Map();
  const cursors = new Set();
  let after;
  for (let page = 0; page < 12; page++) {
    const data = await read(`${account}/activities`, {
      fields: 'object_id,event_type,event_time', since, limit: 100, ...(after ? { after } : {})
    });
    if (!Array.isArray(data.data)) return null;
    for (const event of data.data) {
      const at = Date.parse(event.event_time);
      if (!event.object_id || !event.event_type || !Number.isFinite(at)) return null;
      const id = String(event.object_id);
      latestEvents.set(id, Math.max(latestEvents.get(id) ?? 0, at));
      if (!nonCreativeActions.has(event.event_type)) {
        changeEvents.set(id, Math.max(changeEvents.get(id) ?? 0, at));
      }
    }
    if (!data.paging?.next) return { latestEvents, changeEvents };
    after = data.paging?.cursors?.after;
    if (!after || cursors.has(after)) return null;
    cursors.add(after);
  }
  return null;
}

async function readAccountAds(account, ids, read, ads) {
  const bareAccount = account.replace(/^act_/, '');
  const cursors = new Set();
  let after;
  for (let page = 0; page < 10 && ids.some(id => !ads.has(id)); page++) {
    const data = await read(`${account}/ads`, { fields: adFields, limit: 100, ...(after ? { after } : {}) });
    if (!Array.isArray(data.data)) return;
    for (const ad of data.data) {
      if (/^\d+$/.test(String(ad?.id)) && String(ad.account_id).replace(/^act_/, '') === bareAccount) {
        ads.set(String(ad.id), ad);
      }
    }
    if (!data.paging?.next) return;
    after = data.paging?.cursors?.after;
    if (!after || cursors.has(after)) return;
    cursors.add(after);
  }
}

export async function readMetaProductEvidence({ account, token, products, insights, cache }) {
  const verified = new Map();
  const productsByDestination = new Map();
  for (const product of products) {
    const destination = productDestination(product.shopify_product_url);
    if (!destination || !product.shopify_product_id) continue;
    if (!productsByDestination.has(destination.key)) productsByDestination.set(destination.key, []);
    productsByDestination.get(destination.key).push(product);
  }
  const paid = insights.filter(row => Number(row.spend) > 0 && /^\d+$/.test(row.ad_id ?? '') && isoDate.test(row.date_start ?? ''));
  if (!productsByDestination.size || !paid.length || cache.rateLimited) return verified;
  const signal = AbortSignal.timeout(20000);
  const earliest = paid.reduce((first, row) => row.date_start < first ? row.date_start : first, paid[0].date_start);
  const read = async (path, fields) => {
    if (cache.rateLimited) throw new Error('Meta paused further evidence requests for this sync.');
    try {
      return await readGraph(path, fields, token, signal);
    } catch (error) {
      if (error.rateLimited) cache.rateLimited = { retryAfterMinutes: error.retryAfterMinutes ?? null };
      throw error;
    }
  };
  cache.timezone ??= read(account, { fields: 'timezone_name' }).then(accountInfo => accountInfo.timezone_name).catch(error => {
    cache.accountEvidenceError = error.message;
    return null;
  });
  const timezone = await cache.timezone;
  if (!timezone) return verified;
  const ids = [...new Set(paid.map(row => String(row.ad_id)))].filter(id => !cache.ads.has(id));
  const recordAd = (id, ad) => {
    if (String(ad?.id) === id && String(ad.account_id).replace(/^act_/, '') === account.replace(/^act_/, '')) cache.ads.set(id, ad);
  };
  if (!cache.activities || earliest < cache.activities.earliest) {
    cache.activities = {
      earliest, read: readActivityHistory(account, earliest, read).catch(error => {
        cache.activityError = error.message;
        return null;
      })
    };
  }
  if (ids.length > 1) {
    await readAccountAds(account, ids, read, cache.ads).catch(error => { cache.adListError = error.message; });
  }
  const missing = ids.filter(id => !cache.ads.has(id));
  for (let start = 0; start < missing.length && !signal.aborted && !cache.rateLimited; start += 4) {
    await Promise.all(missing.slice(start, start + 4).map(id => read(id, { fields: adFields })
      .then(ad => recordAd(id, ad))
      .catch(error => { cache.adObjectError = error.message; })));
  }
  let dateFormatter;
  try {
    dateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return verified;
  }
  const history = await cache.activities.read;
  for (const row of paid) {
    const id = String(row.ad_id);
    const ad = cache.ads.get(id);
    if (!ad) continue;
    const created = Date.parse(ad.created_time);
    const updated = Date.parse(ad.updated_time);
    if (!Number.isFinite(created) || !Number.isFinite(updated) || updated < created) continue;
    if (dateFormatter.format(created) > row.date_start) continue;
    if (updated !== created) {
      // If activity does not account for the most recent ad update, keep the
      // conservative boundary provided by the ad object.
      const latestEvent = history?.latestEvents.get(id) ?? 0;
      const lastChange = latestEvent >= updated ? history.changeEvents.get(id) : updated;
      if (lastChange && dateFormatter.format(lastChange) >= row.date_start) continue;
    }
    const productId = verifiedCreativeProduct(ad.creative, productsByDestination);
    if (productId) verified.set(`${id}:${row.date_start}`, productId);
  }
  return verified;
}
