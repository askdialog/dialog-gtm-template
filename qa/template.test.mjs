import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiKey, loader, page, tracker } from './gtm.mjs';

for (const trackingOnly of ['true', 'false']) {
  for (const granted of [true, false]) {
    test(`Tracking only ${trackingOnly}, analytics initially ${granted ? 'granted' : 'denied'}`, () => {
      const shop = page(trackingOnly, granted);
      assert.equal(shop.fire({ productId: 'A' }), 'success');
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
    if (event === 'purchase') Object.assign(ecommerce, { transaction_id: 'order', value: 42, currency: 'EUR' });
    shop.fire({ event, ecommerce });
    return ['event', event, { ...ecommerce, raw: { event, ecommerce } }, 'gtm'];
  });
  assert.deepEqual(shop.layer.filter(([action]) => action === 'event'), expected);
});

for (const trackingOnly of [true, false]) {
  test(`one listener forwards consent changes across repeated triggers (tracking only: ${trackingOnly})`, () => {
    const shop = page(trackingOnly, false);
    shop.fire({ productId: 'A' });
    shop.fire({ event: 'gtm.historyChange', productId: 'B' });
    shop.consent(true);
    const add = { event: 'add_to_cart', productId: 'B', ecommerce: { items: [{ item_id: 'B' }] } };
    shop.fire(add);
    shop.fire(add);
    shop.consent(false);
    shop.fire({ event: 'view_cart', productId: 'B', ecommerce: add.ecommerce });
    shop.consent(true);

    assert.deepEqual(shop.layer.filter(([type]) => type === 'consent'), [
      ['consent', false], ['consent', true], ['consent', false], ['consent', true],
    ]);
    assert.deepEqual(shop.layer.filter(([type]) => type === 'config').map(([, p]) => p.productId),
      trackingOnly ? [] : ['A', 'B', 'B', 'B', 'B']);
    assert.deepEqual(shop.layer.filter(([type]) => type === 'event').map(([, name]) => name),
      ['add_to_cart', 'add_to_cart', 'view_cart']);
  });
}

test('initialization and navigation alone never synthesize store actions', () => {
  const shop = page(true, true);
  shop.fire();
  shop.fire({ event: 'gtm.historyChange' });
  assert.deepEqual(shop.layer.map(([type]) => type), ['init', 'consent', 'init']);
});

test('a blocked tracker allows the full loader to start but fails a tracking-only tag', () => {
  const inject = (url, success, failure) => url === tracker ? failure() : success();
  const full = page(false, true, { inject });
  assert.equal(full.fire({ productId: 'A' }), 'success');
  assert.deepEqual(full.scripts, [tracker, loader]);
  assert.deepEqual(full.layer.at(-1), ['config', { apiKey, productId: 'A' }]);

  const tracking = page(true, true, { inject });
  assert.equal(tracking.fire(), 'failure');
  assert.deepEqual(tracking.scripts, [tracker]);
});
