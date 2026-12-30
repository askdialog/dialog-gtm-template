# GTM storefront baseline

## Replay the template decisions

From the repository root with Node.js 22 or later, run `node --test qa/template.test.mjs`. No dependencies, CDN downloads or analytics requests are needed. The runner executes the local template’s JavaScript with simulated GTM APIs. It observes commands in `dialogDataLayer` and script requests, not network delivery or GTM container permissions.

The latest revision listed in `metadata.yaml` (`469d9c1`) and `main` at `530a6a6` contained identical templates. To run the same checks against that revision from a checkout with history:

```sh
sample=$(mktemp -d)
git show 469d9c16d7ee044c5e5669dd53d8b5ce2eff52cc:template.tpl > "$sample/template.tpl"
cp qa/gtm.mjs qa/template.test.mjs "$sample/"
(cd "$sample" && node --test template.test.mjs)
```

| First trigger | Queued commands in order | Script requests on success |
|---|---|---|
| Full | init, consent, config | tracker.js then dialog.js |
| Tracking only | init, consent | tracker.js |

An initialization trigger and a history change alone queue no commerce commands. Page views come from the storefront tracker. For a page-view-only installation, inspect the merchant’s GA4 push first, then the GTM trigger and the corresponding `event` command, then consent and the collector request. The template queues a supported action even when consent is denied. A queued command does not prove delivery.

For each of the nine supported commerce actions the template copies the current ecommerce object into the event parameters and preserves the raw push. The replay distinguishes a fresh object from a merged model by putting a list ID on the first action only.

## Earlier SDK with Tracking only

Observed on 27 December 2026 with template `469d9c1` and the SDK and tracker built from [dialog-components b6e10c5](https://github.com/askdialog/dialog-components/commit/b6e10c5f1cf2ef2383054b78ba78ec48dcc2dd85). This offline reproduction predates explicit commerce ownership.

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

## Replay against local browser bundles

Use a temporary folder with jsdom available (checked with Node 26 and jsdom 30.1.3). This optional replay executes local scripts in jsdom, stubs the remote configuration and collector, and leaves external resources disabled. It checks the assistant container, product ID and script request. It does not render the assistant or contact a store.

```sh
sample=$(mktemp -d)
npm install --prefix "$sample" --ignore-scripts jsdom@30.1.3
cp qa/gtm.mjs qa/replay.mjs "$sample/"
node "$sample/replay.mjs" /path/to/tracker.js /path/to/dialog.js
git show 469d9c1:template.tpl > "$sample/template.tpl"
(cd "$sample" && node replay.mjs /path/to/tracker.js /path/to/dialog.js)
```

On 30 December 2026 both templates passed with both loaders (dialog-ecom `7ba84bccdf` and `0b0c7ba9ca`) and both trackers (dialog-components `b6e10c5` and tracker 0.6.2). Full mode requested the assistant once and updated its product from A to B after a history change. Tracking only requested no UI. Both yielded one GTM page view. The older loader appended an extra `init` in full mode without another page view.

Pass a local SDK browser bundle exposing `DialogSDK.createDialog` as a third path to replay shared ownership with tracker 0.6.2. The script prints the shared queue on the left and the intercepted envelopes on the right. With SDK 3.25.0 and 3.26.0, in both modes, GTM initialized first and produced one page view per replay.

| Tracking setup | GA4 pushes reaching the template | SDK calls | Commerce envelopes |
|---|---|---|---|
| GTM alone | Two identical adds and a purchase | None | Two GTM adds and one GTM purchase |
| SDK assigns commerce to GTM and purchase to the SDK | Two identical adds and a purchase | Same actions and a cart view | Two GTM adds and one SDK purchase |
| No explicit profile | None | Cart view | One SDK cart view |

The template still forwards the purchase as a GTM command. The shared tracker selects the producer. With the explicit profile, a missing GA4 cart view stays missing. A GTM page view alone never assigns commerce ownership.
