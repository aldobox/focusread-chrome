# Security

Please report security problems privately through GitHub's **Report a vulnerability** button on the Security tab of this repository, not in a public issue. Include the extension version, browser version and steps to reproduce.

## What the extension can do

- Run a content script on `http://*/*` and `https://*/*` pages to extract readable article text and underline selected sentences or keywords.
- Store its settings (the OpenRouter API key) and the local diagnostics log in `chrome.storage.local`.
- Send extracted page sentences to `https://openrouter.ai/api/v1/chat/completions` only when the user starts an analysis, using the stored key.

It has no FocusRead server, makes no other network requests, loads no remote code, and has no analytics or tracking. The extension does not request `tabs`, `cookies`, `history` or broad host permissions beyond the content-script match patterns needed to read pages where the user runs it.

## Secrets and diagnostics

- The OpenRouter API key is stored unencrypted in the browser profile's `chrome.storage.local`, as are diagnostics. Both stay on the local device and are not committed to this repository.
- Diagnostics may include page titles, URLs and short sentence previews but are never transmitted by FocusRead. They can be cleared from the settings page.
