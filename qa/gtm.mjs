import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';

const template = readFileSync('template.tpl', 'utf8');
const source = template.split('___SANDBOXED_JS_FOR_WEB_TEMPLATE___')[1].split('___WEB_PERMISSIONS___')[0];
const run = compileFunction(source, ['require', 'data'], { filename: 'template.tpl' });
export const apiKey = 'demo';
export const tracker = 'https://cdn.askdialog.com/assets/tracker.js';
export const loader = 'https://cdn.askdialog.com/assets/dialog.js';

export function page(trackingOnly, granted, { layer = [], inject = (url, success) => success() } = {}) {
  const storage = new Map();
  const listeners = [];
  const scripts = [];
  let merged = {};
  const api = {
    Object,
    templateStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    createQueue: name => {
      assert.equal(name, 'dialogDataLayer');
      return command => layer.push(command);
    },
    injectScript: (url, ...args) => {
      scripts.push(url);
      inject(url, ...args);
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
      let result;
      run(name => api[name], {
        apiKey, productId, trackingOnly,
        gtmOnSuccess() { result = 'success'; },
        gtmOnFailure() { result = 'failure'; },
      });
      return result;
    },
    consent(next) {
      granted = next;
      listeners.forEach(listener => listener('analytics_storage', next));
    },
  };
}
