import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compileFunction } from 'node:vm';

const template = readFileSync('template.tpl', 'utf8');
const source = template.split('___SANDBOXED_JS_FOR_WEB_TEMPLATE___')[1].split('___WEB_PERMISSIONS___')[0];
const run = compileFunction(source, ['require', 'data'], { filename: 'template.tpl' });
const apiKey = 'demo';
const tracker = 'https://cdn.askdialog.com/assets/tracker.js';
const loader = 'https://cdn.askdialog.com/assets/dialog.js';

function page(trackingOnly, granted) {
  const storage = new Map();
  const listeners = [];
  const scripts = [];
  const layer = [];
  let merged = {};
  const api = {
    Object,
    templateStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    createQueue: name => {
      assert.equal(name, 'dialogDataLayer');
      return command => layer.push(command);
    },
    injectScript: (url, success) => {
      scripts.push(url);
      success();
    },
    getType: value => typeof value,
    isConsentGranted: type => type === 'analytics_storage' && granted,
    addConsentListener: (type, listener) => {
      if (type === 'analytics_storage') listeners.push(listener);
    },
  };
  return {
    layer, scripts,
    fire({ event = 'gtm.init', productId, ecommerce } = {}) {
      merged = { ...merged, ...ecommerce };
      api.copyFromDataLayer = (key, version) =>
        ({ event, ecommerce: version === 1 ? ecommerce : merged })[key];
      run(name => api[name], { apiKey, productId, trackingOnly, gtmOnSuccess() {} });
    },
    consent(next) {
      granted = next;
      listeners.forEach(listener => listener('analytics_storage', next));
    },
  };
}

for (const trackingOnly of ['true', 'false']) {
  for (const granted of [true, false]) {
    test(`Tracking only ${trackingOnly}, analytics initially ${granted ? 'granted' : 'denied'}`, () => {
      const shop = page(trackingOnly, granted);
      shop.fire({ productId: 'A' });
      shop.consent(!granted);
      const full = trackingOnly === 'false';
      assert.deepEqual(shop.scripts, full ? [tracker, loader] : [tracker]);
      assert.deepEqual(shop.layer, [
        ['init', { apiKey, source: 'gtm' }],
        ['consent', granted],
        ...(full ? [['config', { apiKey, productId: 'A' }]] : []),
        ['consent', !granted],
      ]);
    });
  }
}

test('each supported action carries only the latest ecommerce fields and the raw push', () => {
  const events = [
    'view_item_list', 'view_item', 'add_to_cart', 'remove_from_cart', 'view_cart',
    'begin_checkout', 'add_shipping_info', 'add_payment_info', 'purchase',
  ];
  const shop = page(true, true);
  const expected = events.map((event, index) => {
    const ecommerce = { items: [{ item_id: String(index) }] };
    if (event === 'view_item_list') ecommerce.item_list_id = 'list';
    if (event === 'purchase') ecommerce.transaction_id = 'order';
    shop.fire({ event, ecommerce });
    return ['event', event, { ...ecommerce, raw: { event, ecommerce } }, 'gtm'];
  });
  assert.deepEqual(shop.layer.filter(([action]) => action === 'event'), expected);
});

test('one consent listener spans product changes and repeated commerce triggers', () => {
  const shop = page(false, true);
  shop.fire({ productId: 'A' });
  shop.fire({ event: 'gtm.historyChange', productId: 'B' });
  const add = { event: 'add_to_cart', productId: 'B', ecommerce: { items: [{ item_id: 'B' }] } };
  shop.fire(add);
  shop.fire(add);
  shop.consent(false);
  assert.deepEqual(shop.layer.filter(([type]) => type === 'consent'), [
    ['consent', true], ['consent', false],
  ]);
  assert.deepEqual(shop.layer.filter(([type]) => type === 'config').map(([, p]) => p.productId),
    ['A', 'B', 'B', 'B']);
  assert.deepEqual(shop.layer.filter(([type]) => type === 'event').map(([, name]) => name),
    ['add_to_cart', 'add_to_cart']);
});

test('initialization and navigation alone never synthesize store actions', () => {
  const shop = page(true, true);
  shop.fire();
  shop.fire({ event: 'gtm.historyChange' });
  assert.deepEqual(shop.layer.map(([type]) => type), ['init', 'consent', 'init']);
});
