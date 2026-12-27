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
      api.copyFromDataLayer = key => ({ event, ecommerce })[key];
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
