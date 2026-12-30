import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { apiKey, loader, page, tracker } from './gtm.mjs';

const [trackerFile, loaderFile, sdkFile] = process.argv.slice(2);
const scripts = new Map([
  [tracker, readFileSync(trackerFile, 'utf8')],
  [loader, readFileSync(loaderFile, 'utf8')],
]);

function sdkClient(window, tracking) {
  const sdk = window.eval(readFileSync(sdkFile, 'utf8') + ';DialogSDK');
  return sdk.createDialog({ apiKey, tracking });
}

function sendCommerce(window, shop) {
  const add = { items: [{ item_id: 'SKU' }] };
  const purchase = { ...add, transaction_id: 'order' };
  const client = sdkFile && sdkClient(window, { commerce: 'gtm', commerceOverrides: { purchase: 'sdk' } });
  client?.track('view_cart', add); // No matching GA4 push.
  for (const [event, ecommerce] of [['add_to_cart', add], ['add_to_cart', add], ['purchase', purchase]]) {
    shop.fire({ event, ecommerce, productId: 'B' });
    client?.track(event, ecommerce);
  }
}

async function replay(trackingOnly, send, expected = []) {
  const { window } = new JSDOM('', { url: 'https://store.example/', runScripts: 'outside-only' });
  const envelopes = [];
  Object.assign(window, { TextEncoder, TextDecoder, dialogDataLayer: [] });
  window.fetch = async (url, options) => {
    if (url.includes('/widget/dialog-config')) return Response.json({});
    assert.ok(url.includes('storefront-events/collect'), url);
    envelopes.push(...JSON.parse(options.body));
    return new Response(null, { status: 202 });
  };
  const injected = new Set();
  const shop = page(trackingOnly, true, {
    layer: window.dialogDataLayer,
    inject(url, success, failure, key) {
      if (!injected.has(key)) {
        injected.add(key);
        window.eval(scripts.get(url));
      }
      success();
    },
  });
  try {
    for (const [event, productId] of [['gtm.init', 'A'], ['gtm.historyChange', 'B']]) {
      shop.fire({ event, productId });
      await setImmediate();
      const assistant = window.document.querySelector('#dialog-shopify-ai');
      assert.equal(assistant?.dataset.productId, trackingOnly ? undefined : productId);
      assert.equal(window.document.scripts.length, trackingOnly ? 0 : 1);
    }
    send?.(window, shop);
    await setImmediate();
    await window.__dialogTracker.api.identifiers();
    window.dispatchEvent(new window.Event('pagehide'));
    const events = envelopes.map(e => e.source + '/' + e.type.split('.').at(-1));
    const commands = shop.layer.map(([type, name]) => type === 'event' ? name : type);
    console.log(trackingOnly ? 'Tracking only' : 'Full', commands.join(' '), '→', events.join(' '));
    assert.deepEqual(events, ['gtm/page_view', ...expected]);
  } finally {
    window.close();
  }
}

for (const trackingOnly of [false, true]) {
  await replay(trackingOnly);
  await replay(trackingOnly, sendCommerce, [
    'gtm/add_to_cart', 'gtm/add_to_cart', sdkFile ? 'sdk/purchase' : 'gtm/purchase',
  ]);
  if (sdkFile) {
    await replay(trackingOnly, window => {
      sdkClient(window).track('view_cart', { items: [{ item_id: 'SKU' }] });
    }, ['sdk/view_cart']);
  }
}
