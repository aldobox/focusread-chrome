# FocusRead Progressive Summariser

FocusRead finds the main readable text on a webpage and underlines the most useful original sentences in three progressively shorter passes. It does not hide the rest of the page or generate replacement wording.

It uses OpenRouter with `openai/gpt-4.1`, fixed in [`shared/select.mjs`](shared/select.mjs). Each page section is summarised in a parallel API call, then merged. The three clicks are three granularities:

- **Broad** — 1–2 key sentences per paragraph.
- **Focused** — 1–3 key sentences per section (a subset of Broad).
- **Essentials** — keywords or short phrases per section, underlined inline.
- **Original** — restores the page unchanged.

## Requirements

- A current Chrome or Chromium browser with Manifest V3 support.
- An [OpenRouter API key](https://openrouter.ai/keys).

## Install

### Local (unpacked, per profile)

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this folder (the one containing `manifest.json`).
4. Pin FocusRead from the extensions toolbar if you want quick access to settings.

Repeat these steps in every Chrome profile where you want the extension.

### Machine-wide (all profiles, Linux)

The signing key (`../FocusRead.pem`) and built `.crx` are intentionally not committed. Pack the runtime files and register the extension as a system external extension:

```bash
./tools/pack.sh   # writes ../FocusRead.crx using ../FocusRead.pem
sudo mkdir -p /usr/share/google-chrome/extensions
sudo tee /usr/share/google-chrome/extensions/<extension-id>.json >/dev/null <<'JSON'
{ "external_crx": "/absolute/path/to/FocusRead.crx", "external_version": "1.6.0" }
JSON
```

Restart Chrome. `external_version` must match `version` in `manifest.json`.

Profiles managed by an organisation policy may block external extensions. In that case use **Load unpacked** in the affected profile.

## Uninstall

### Local (unpacked)

1. Open `chrome://extensions`.
2. Click **Remove** on FocusRead and confirm.

Removing the extension deletes its saved settings and diagnostics from that Chrome profile.

### Machine-wide (Linux)

1. Delete the registration file and the packed extension:

   ```bash
   sudo rm -f /usr/share/google-chrome/extensions/<extension-id>.json
   rm -f /absolute/path/to/FocusRead.crx
   ```

2. Restart Chrome.
3. If FocusRead still appears at `chrome://extensions`, click **Remove** there.
4. Delete `FocusRead.pem` and the checkout if you no longer need them.

Optionally revoke the key at [OpenRouter Keys](https://openrouter.ai/keys) if you will not use FocusRead again.

## Settings

1. Create a key at [OpenRouter Keys](https://openrouter.ai/keys).
2. Click the FocusRead toolbar icon (or the gear on the on-page panel) to open settings.
3. Paste the key and save.

The key is stored only in the current Chrome profile (`chrome.storage.local`) and is never embedded in the extension files. The model is fixed to `openai/gpt-4.1`; the settings page documents it and is not user-editable.

## Usage

- **Toolbar icon**: opens the settings page.
- **`Ctrl+Shift+F`**: summarises the current page. Press again to apply the next filter.
- **On-page panel**: the same four states.

States: **Broad** → **Focused** → **Essentials** → **Original**. Only the first action calls OpenRouter; later filters reuse the cached selection, and restoring the page makes no API call.

`F11` cannot be used because Chrome reserves it for fullscreen and rejects it as an extension command. Rebind the command at `chrome://extensions/shortcuts` if you prefer another key.

## Diagnostics

The settings page has a **Diagnostics** section showing the last 50 events (request start, success, HTTP errors, content-script errors) from `chrome.storage.local["focusread_diag_log"]`. Entries stay on the device and are never sent anywhere. **Copy** copies the log to your clipboard; **Clear** resets it.

Diagnostics can include page titles, URLs and short sentence previews, so review a copied report before sharing it publicly.

## Privacy and security

- There is no FocusRead server, analytics, tracking, or remote configuration.
- When you start an analysis, extracted page sentences are sent to OpenRouter and the provider serving the selected model.
- The extension requests only `storage` plus host access to `https://openrouter.ai/api/*`. Its content script runs on `http://*/*` and `https://*/*` to read and underline page text.
- The extension makes no other network requests, loads no remote code, and uses no `eval`.
- Please report security problems privately as described in [`SECURITY.md`](SECURITY.md).

## Development

```bash
npm install
npm test          # offline unit, manifest and extraction checks (no key or network)
npm run check     # syntax checks plus the offline test suite
```

Live model validation needs an OpenRouter key and network access:

```bash
export OPENROUTER_API_KEY=...   # never commit this
npm run validate                # validate the fixed model on example pages
npm run benchmark               # compare candidate models
```

- `test/extract.mjs` extracts sentences from HTML using the same rules as the shipped content script.
- `test/fixtures/synthetic.html` is the offline extraction fixture.
- `test/unit.test.mjs` covers manifest permissions, static assets, extraction, payload validation, prompt/request shape, model JSON parsing and selection normalisation.
- `test/validate.mjs` checks structural correctness (nested, strictly shrinking levels), section/paragraph coverage and keyword appearance against live pages.
- `test/benchmark.mjs` scores several models and prints coverage, level sizes and latency.

The service worker is an ES module and imports the selection logic from `shared/select.mjs`, which the terminal harness also uses. `tools/pack.sh` packs only the runtime files (`manifest.json`, `background`, `content`, `options`, `icons`, `shared`) into a CRX.

## License

MIT. See [`LICENSE`](LICENSE).
