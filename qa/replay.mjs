import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { apiKey, loader, page, tracker } from './gtm.mjs';

const [trackerFile, loaderFile] = process.argv.slice(2);
const scripts = new Map([
  [tracker, readFileSync(trackerFile, 'utf8')],
  [loader, readFileSync(loaderFile, 'utf8')],
]);

async function replay(trackingOnly) {
  const { window } = new JSDOM('', { url: 'https://store.example/', runScripts: 'outside-only' });
  const envelopes = [];
  Object.assign(window, { TextEncoder, TextDecoder });
  window.fetch = async (url, options) => {
    if (url.includes('/widget/dialog-config')) return Response.json({});
    assert.ok(url.includes('storefront-events/collect'), url);
    envelopes.push(...JSON.parse(options.body));
    return new Response(null, { status: 202 });
  };
  const injected = new Set();
  const shop = page(trackingOnly, true, {
    layer: window.dialogDataLayer = [],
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
    await window.__dialogTracker.api.identifiers();
    window.dispatchEvent(new window.Event('pagehide'));
    const events = envelopes.map(e => e.source + '/' + e.type.split('.').at(-1));
    assert.deepEqual(events, ["gtm/page_view"]);
    console.log(trackingOnly ? 'Tracking only' : 'Full', shop.layer.map(c => c[0]), events);
  } finally {
    window.close();
  }
}

await replay(false);
await replay(true);
