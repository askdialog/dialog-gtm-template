# GTM storefront baseline

## Custom SDK with Tracking only

Observed on 27 December 2026 with template `469d9c1` and the SDK and tracker built from [dialog-components b6e10c5](https://github.com/askdialog/dialog-components/commit/b6e10c5f1cf2ef2383054b78ba78ec48dcc2dd85). This is an offline reproduction of current behavior. A duplicate below is a known gap.

To repeat, use a fresh HTTPS page or jsdom context per row, deny external requests, serve the local bundles and intercept the storefront collector with a 202 response. Count envelopes inside batches. Use one API key and default page views. Keep the assistant script blocked.

1. Initialize the SDK with `new Dialog` and fire the GTM template on Initialization with Tracking only enabled. Repeat in reverse order. Let the first script initialize before starting the other.
2. Report the indicated `analytics_storage` state through GTM. Leave SDK consent unset.
3. For a cart add, fire the template once with `event: 'add_to_cart'` and `ecommerce: {items: [{item_id: 'SKU'}]}`. For both producers, also call `client.track('add_to_cart', ecommerce)`. Allow identity resolution and flush on page hide.

| Merchant input | Consent | SDK first | GTM first |
|---|---|---|---|
| Initialization alone | Granted | 1 SDK page view | 1 GTM page view |
| Add via GTM | Granted | 1 SDK page view, 1 GTM add | 1 GTM page view, 1 GTM add |
| Same add via GTM and SDK | Granted | 1 SDK page view, 2 adds | 1 GTM page view, 2 adds |
| Add via GTM | Denied | No envelopes | No envelopes |

The two adds carry different storefront producers, `gtm` and `sdk`. Sharing the tracker does not deduplicate two reports of the same store action. Firing the template twice for an add also queues two commands. In full mode each trigger refreshes the product ID, while the initial consent report and listener are installed once per page.
