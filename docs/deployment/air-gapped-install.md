# Air-gapped installation (ARC-14)

Installing and running Arcus Service Desk where the cluster has no internet access at all. Everything the install needs is carried in on one bundle; at run time nothing calls out.

> **State (2026-12-04):** scripts written; the image list, the outbound-address scan and the proxy/CA behaviour are tested (below). **Not yet done end to end**: building a real bundle (needs Docker), mirroring into a registry, and installing on an isolated cluster with the egress policy on.

## 1. What is in the bundle

`deploy/airgap/bundle-images.sh --version <release> --registry <where Arcus images are published>/` on a machine **with** internet produces `arcus-<release>-airgap.tar`:

| Item | Content |
|---|---|
| `chart/arcus-<release>.tgz` | the Helm chart |
| `images/*.tar` | every image the chart uses (web, bff, engine, MySQL for the bundled database and backups) plus test tooling (`images-extra.txt`), found by rendering the chart, so none is forgotten |
| `images.txt`, `MANIFEST.json` | the list, release, date, platform |
| `SHA256SUMS` (+ `SHA256SUMS.sig` when signed) | checksums of every file |
| `mirror-images.sh`, `verify-bundle.sh` | the two scripts used inside the site |

Images of the HA building blocks (MySQL Operator, Longhorn, ingress controller) come from their vendors; add them to `images-extra.txt` when the site needs them.

## 2. Install inside the site

```powershell
tar -xf arcus-1.4.0-airgap.tar; cd arcus-1.4.0-airgap
```

```powershell
bash verify-bundle.sh
```

```powershell
bash mirror-images.sh --registry registry.corp.example/arcus/
```

```powershell
helm upgrade --install arcus chart/arcus-1.4.0.tgz -n arcus --create-namespace -f my-values.yaml -f values-airgap.yaml --wait --timeout 30m
```

`values-airgap.yaml` (in the chart) points every image, MySQL included, at the site registry, turns AI drafting off, and switches on the egress lock (section 5). Fill in `networkPolicy.egress.allow` with the site's database, mail relay and identity provider.

## 3. Offline licence activation

The installation never needs to reach Intertec:

1. An administrator opens **Licence** in the app and creates an activation request (or `POST /api/licence/activation-request` with no `LICENCE_ACTIVATION_URL` set: the answer is `mode: "offline"` and a signed request file).
2. The file is carried out (USB, e-mail from another network) to Intertec, who returns a signed licence file bound to this installation (and its cluster).
3. The administrator uploads the licence file on the same screen. It is verified offline against the public keys built into the product.

Usage reports for the licence work the same way: download, carry out. Revocation lists are fetched only online (`LICENCE_REVOCATION_URL`); an air-gapped site relies on the licence's expiry date. **Gap:** importing a revocation list from a file is not built yet.

## 4. Offline AI drafting

AI drafting of root-cause analyses is optional; everything else, including the rule-based evidence and suggestions, works without it. Options for an isolated site:

| Option | Setting | State |
|---|---|---|
| Off (default in `values-airgap.yaml`) | `RCA_AI=off` | works; the button is hidden |
| A model gateway inside the site that speaks the Anthropic Messages API (for example an LLM gateway in front of a self-hosted open-weight model, or Claude on a private cloud endpoint reachable from the site) | `RCA_AI_BASE_URL=http://ai-gateway.ai.svc:4000`, `ANTHROPIC_API_KEY=<the gateway's key>`, `RCA_AI_MODEL=<the gateway's model name>` | setting built and unit-tested; the SDK reaching an in-network address was verified; **no real gateway or local model tested**. The request asks for structured JSON output and adaptive thinking; a gateway or model without those features will return errors, shown to the user as "the AI service failed" |
| Amazon Bedrock through a VPC endpoint (AWS sites without internet) | `RCA_AI_PROVIDER=bedrock` + `AWS_REGION`; the VPC endpoint for Bedrock in the cluster's VPC | standard AWS PrivateLink; not tested by us |

## 5. Offline updates

`deploy/airgap/make-update-bundle.sh --from 1.3.0 --to 1.4.0 [--sign cosign.key]` makes the same bundle plus `UPGRADE.md` (backup, mirror, `helm upgrade`, test, rollback) and, with `--sign`, a cosign signature over `SHA256SUMS`. Inside the site: verify, mirror, follow `UPGRADE.md`. Releases follow the expand/contract rule ([../operations/zero-downtime-upgrades.md](../operations/zero-downtime-upgrades.md)), so an update is a rolling upgrade and `helm rollback` works while a release only adds to the database.

## 6. Proving nothing calls out

Two halves.

**Static: no address in the code** — `node deploy/airgap/scan-outbound-urls.mjs --built frontend/dist` lists every absolute `http(s)://` address in the web app (source and the built bundle with its libraries), the API and the engine's start-up scripts, each with the reason it is harmless, and fails on any address nobody has explained. Result on 2026-12-04: 18 hosts, 0 unexplained; re-run on 2026-12-07 after main added the Teams bot and Microsoft Graph mail: 5 new hosts, all called only when those optional features are switched on (`TEAMS=on`, `MAIL_OUTBOUND=graph`, `MAIL_INTAKE_SOURCE=graph`) or never fetched (identifiers, comments). The only real third-party address in shipped code is in the PDF library (it can load a viewer from a CDN for one output mode Arcus never uses; Arcus saves PDFs as files). The rest are XML namespaces, licence comments and library help links. Addresses that are called only when the customer configures them: the identity provider, Microsoft 365 (mail intake, Graph mail, the Teams bot), the AI service, the licence server.

**At run time: the network refuses it** — `networkPolicy.egress.restrict: true` adds one NetworkPolicy covering every Arcus pod: DNS, the release's own pods and the listed addresses only. `deploy/ha-tests/check-no-egress.sh` then tries to connect to the internet from a BFF pod and an engine pod (must fail) and to the engine from the BFF (must work). Needs a network plugin that enforces NetworkPolicy (Calico, Cilium, OpenShift SDN/OVN, Azure NPM, kindnet 0.24+). **Not yet run.**

Also true by design: the web app loads no fonts, scripts or analytics from elsewhere (the scan includes the built bundle); no pod uses the Kubernetes API (`automountServiceAccountToken: false`); no component sends telemetry; the engine's administration console, which could link to its vendor's sites, is not reachable by users at all (no route to it from outside the cluster).
