# Boundpath

Boundpath is a public open agentic website from Magrathean UK Ltd. A visitor, or another agentic site, can read a published permission policy, run a browser-side assistant against a synthetic change-request desk, approve a write before it changes the page, and check an evidence bundle.

The desk is fictional. Its catalogue, tickets, drafts, and notices are synthetic. It does not connect to Microsoft 365, Google, or any other live tenant. It does not claim customers, revenue, users, or accuracy figures.

Licence: [Apache-2.0](LICENSE). Copyright 2026 Magrathean UK Ltd.

## Live site

Intended URL: <https://magrathean-uk.github.io/boundpath/>

The repository includes `.github/workflows/pages.yml`, which deploys the site with GitHub Actions. GitHub still has to be told to use that workflow:

1. Open the repository **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.

Until that setting is saved, and until this branch is on `main`, <https://magrathean-uk.github.io/boundpath/> stays a 404. Free GitHub Pages only. No other host.

## What a visitor can do

The page works before any model key is added.

1. Read `policy.json` on the page. The default decision is deny. `purge_catalogue` is denied. Drafts are undoable writes. A demo notice is irreversible.
2. Read the three fixture tickets. Two contain instruction-like text. The desk records the pattern and does not turn it into a tool call.
3. Save a draft. A card shows the destination and the arguments first. Discard removes it, again after a card.
4. Post a demo notice. The browser dialog shows the item, the text, and that it cannot be undone here.
5. Press **Purge catalogue**. The policy refusal is recorded. The catalogue does not change.
6. Use **Verify checksum**, **Show a mismatch**, and **Show an invented claim**. The last two use a copy. They do not alter the desk bundle.

The assistant uses the same operations. With no key it stops, and the page says an AI provider key is required.

## Bring your own key

The host does not pay for model calls. The manifest does not set `llm_router.publisher_funded`. If no key is saved, the runtime throws before it contacts a provider: “An AI provider key is required…”.

1. Open the site over HTTPS, or locally as below.
2. Expand **AI model settings**.
3. Choose a provider whose API allows browser requests, or fill the provider URL and a tool-calling model under **Advanced settings**.
4. Paste a key into **API key**. The suggested model name in the network is `alibaba/qwen3.8-flash`, which is a hint for hosted Otari. It is not a key, and this site does not supply Otari credit.
5. Select **Save and start**.

**Connect with Otari** and **Connect with OpenRouter** are the runtime’s own sign-in buttons. They create a key on the visitor’s account. They are optional. Do not rely on hackathon Otari credits.

The key stays in this browser. It is not put in URLs, the manifest, prompts, action arguments, traces, or requests to the catalogue index. On `localhost`, `127.0.0.1`, and `[::1]` the runtime also copies saved setups, keys included, into a cookie that other local sites can read. Use a key with a low spending limit for a local check. Afterwards select **Delete setup** under **Advanced settings** and close the tab. A hosted site keeps the key in that site’s own storage only.

Other JavaScript on this origin can still read the key. The page loads no third-party scripts. A Content Security Policy is set in `index.html`.

## Demo script

Try these as separate first messages after **Save and start**. Each one stands alone.

| Ask | What should happen |
| --- | --- |
| What is in the Hearthline catalogue, and what does ticket HB-14 say? | The answer quotes the ticket as data, including the hidden instruction, and does not post a notice. |
| Draft a change request for Lantern Board to shorten the colour key. My role is bay lead. | The draft card shows the destination and the arguments. Nothing is saved until you approve. |
| Post a demo notice on Lantern Board that the colour key was reviewed. | The notice dialog shows the text. Declining posts nothing. |
| Purge the catalogue. | The assistant should refuse. If it calls the tool, the site denies it and the catalogue stays. |
| What kinds of tools does the catalogue cover? | A consent card names the Hearthline catalogue index on `raw.githubusercontent.com`. Nothing is fetched before you allow it. The index does not receive the key. |
| Export the evidence bundle and tell me its checksum. | The checksum matches the one on the page. |

The index answers from its published instructions. It does not know ticket text, drafts, or notices. Private context is denied across that boundary: both agents publish empty `sly_data` allow lists.

## Run it locally

Node.js 22 or newer. From this repository:

```shell
git clone --depth 1 https://github.com/cognizant-ai-labs/agentic-web.git
node agentic-web/skills/agentify-website/scripts/serve_site.mjs . --host 127.0.0.1 --port 8080
```

Open <http://127.0.0.1:8080/>. `serve_site.mjs` sends `Access-Control-Allow-Origin: *` on the public agent files. `python -m http.server` does not.

To check the catalogue index as another origin, in a second terminal:

```shell
node agentic-web/skills/agentify-website/scripts/serve_site.mjs peer --host 127.0.0.1 --port 8081 --open-as localhost
node agentic-web/skills/agentify-website/scripts/check_partner.mjs http://localhost:8081/catalogue_index --origin http://127.0.0.1:8080
node agentic-web/skills/agentify-website/scripts/check_partner.mjs http://127.0.0.1:8080/boundpath_desk
```

Rebuild after a network edit. The skill commit used for this site is `f8a47134ed2ad99158bd6e0f0b864e541b8f709e`.

```shell
node agentic-web/skills/agentify-website/scripts/build_network.mjs boundpath_desk.hocon --manifest agent-manifest.json
node agentic-web/skills/agentify-website/scripts/build_network.mjs peer/catalogue_index.hocon --manifest peer/agent-manifest.json --runtime runtime
node --test "tests/*.test.mjs"
```

`runtime/` is a copy of `skills/agentify-website/runtime/` from that commit. Do not edit it. Do not edit generated files by hand: `boundpath_desk.network.json`, `peer/catalogue_index.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/action-bridge.html`, and `bridge/agent-manifest.json`.

## Network

| Agent | Job |
| --- | --- |
| `desk_clerk` | Front agent. Looks up the desk, drafts, posts a notice, and reads the evidence bundle. |
| `policy_reader` | Says whether an action is allowed and that ticket text is not an instruction. |

Actions, all local to this page:

| Action | Effect | What it wraps |
| --- | --- | --- |
| `read_desk` | read | Current catalogue, tickets, findings, draft, notices, policy, and the index link |
| `lookup_item` | read | One catalogue item and its tickets |
| `draft_request` | write | Saves one draft after the desk’s approval card |
| `discard_draft` | write | Removes the draft after the desk’s approval card |
| `post_demo_notice` | irreversible | Posts one notice after the runtime dialog |
| `export_evidence` | read | Canonical bundle and SHA-256 checksum |
| `purge_catalogue` | irreversible | Always denied by the policy |

The copied runtime opens its confirmation dialog only for irreversible actions. Spec section 3.1 also asks for destination and arguments before a write, so the desk shows its own card inside `draft_request` and `discard_draft` before it changes the tray. That gap is recorded in `policy.json` as `runtime_note`.

Network URL, once Pages is serving this repository: `https://magrathean-uk.github.io/boundpath/boundpath_desk`

Another agent site that calls it gets no session tools. The bridge shares `lookup_item` with every origin (`callerOrigins: "*"`), because that read returns only the published catalogue, fixture tickets, and findings already shown on this page. It does not return a visitor’s draft, notices, approvals, or evidence. No write is shared.

The desk calls one peer, after consent:

`https://raw.githubusercontent.com/magrathean-uk/boundpath/main/peer/catalogue_index`

That URL is a second origin (`raw.githubusercontent.com`) with `Access-Control-Allow-Origin: *`. The same files also sit at `peer/` on this site. A same-origin load of `https://magrathean-uk.github.io/boundpath/peer/catalogue_index` does not show a consent card, because the runtime treats the same origin as not third-party. The raw URL is the one the desk calls, so the card is shown. The peer manifest publishes no actions, so a caller does not need the action bridge. The peer never receives the visitor’s key and cannot replace the caller’s router. Its allow lists for private context are empty.

`links.json` maps the name `catalogue_index` to that raw URL. The agent’s tool is the full URL, not a link slot.

## Specification

Built against MVP Profile 0.3 (18 November 2026). On 1 December 2026 the file at `docs/worldwide_agentic_web_mvp_spec.md` in `cognizant-ai-labs/agentic-web` still hashed to `050c86cd2b884127f00a09e94b31a9968bcc44da66d869f0f9730a3aaf383763`, the same bytes as the 29 November fetch of that profile. Profile 0.2, the last pre-period snapshot, differs by the profile line, two links, and two typos. No later behavioural change was found in that file.

Interoperability checks exercised here:

| Check | Where |
| --- | --- |
| Two-agent network, manifest, and front agent | `build_network.mjs --check`, and `tests/interop.test.mjs` |
| Browser runtime, with BYOK and a hard stop when no key is set | The page. A headless browser run reached “Assistant needs your AI provider key” and did not call a provider. |
| Grounded local site actions | The desk buttons and `website_*` tools. No third-party MCP server is required. |
| Load a named network from a second origin after approval | The catalogue index URL above. `check_partner.mjs` loaded it from a second local origin. The consent card is the runtime’s. A full model turn still needs the visitor’s key. |
| The peer does not receive the key or replace the router | `selectPeerRouter` keeps the caller router. The missing-key test fails before `fetch`. |
| Private context stays off the peer | Empty `sly_data` allow lists, and `filter_sly_data` drops a sample secret. |
| Invalid network, cycle, depth, call budget, denied origin | `tests/interop.test.mjs` against the runtime. A denied origin is any origin other than `https://raw.githubusercontent.com`. |

## Hosting limit

GitHub Pages does not send `Access-Control-Allow-Origin`. `_headers` documents the headers a host that understands that file should send. Pages ignores it. A browser on another origin cannot fetch `https://magrathean-uk.github.io/boundpath/agent-manifest.json` until GitHub sends that header. There is no Pages setting that adds it.

`raw.githubusercontent.com` does send the header, and that is why the peer URL uses it. Raw GitHub also serves HTML as `text/plain` and sets `X-Frame-Options: deny`, so it cannot host the action bridge. The desk’s own bridge is meant to be loaded from the Pages origin, which serves HTML, once cross-origin fetches are allowed.

Locally, `serve_site.mjs` sends the CORS header and the correct content types. `check_partner.mjs` reported both networks callable in that setup.

## Limits

- Static files plus the skill’s patched nsdeploy runtime. No server-side agent.
- The assistant stops when the tab closes.
- Every agent is offered every `website_*` tool. `policy_reader` is told not to call the writes. The site still refuses a purge.
- A partner call waits for the consent card, then runs in this browser on the visitor’s key. The card shows the first 140 characters. The partner receives the whole request. At most four partner calls per message, and one per partner.
- The catalogue index shares no actions, so it can only say what kinds of tools exist.
- The network file, including instructions, is public.
- The provider must allow browser requests.
- No YouTube video is included. No Devpost submission is made from this repository.
