# Outbound proxy and customer CA certificates (ARC-15)

Many sites only let servers reach outside through an HTTP proxy, often one that inspects TLS with the site's own certificate authority (CA). Arcus supports both on every component that makes outbound calls.

## What calls out, and from where

| Component | Outbound calls | Proxy | Customer CA |
|---|---|---|---|
| bff, worker (Node 24) | single sign-on (OIDC discovery, token), AI drafting (Claude API, Amazon Bedrock or an in-network gateway), licence activation and revocation list (only if configured), Microsoft 365 mail intake and Graph mail, the Teams bot | `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` with `NODE_USE_ENV_PROXY=1` (Node ignores the variables without it) | `NODE_EXTRA_CA_CERTS` (added to Node's built-in list) |
| bff (mail) | SMTP to the mail relay, IMAP for mail intake | not proxied: SMTP/IMAP are not HTTP. Allow the relay directly, or use a relay inside the network | `NODE_EXTRA_CA_CERTS` (STARTTLS / TLS) |
| engine (PHP) | SMTP to the mail relay, TLS to an external database | `http_proxy` / `https_proxy` / `no_proxy` (curl) for any HTTP call | `SSL_CERT_FILE` / `CURL_CA_BUNDLE` pointing at a bundle of the image's CAs + yours |
| web (nginx) | none (serves the app, proxies `/api` inside the cluster) | n/a | n/a |
| database, backup | none (the backup writes to a volume; the off-site copy is made by the platform) | n/a | n/a |
| browser | the app talks only to its own address; no fonts, scripts or analytics from elsewhere ([air-gapped-install.md](air-gapped-install.md), "Proving nothing calls out") | n/a | n/a |

## Kubernetes (Helm chart)

```yaml
outbound:
  proxy:
    http: http://proxy.corp.example:3128
    https: ""            # empty: same as http
    noProxy: .corp.example,10.0.0.0/8
  caBundle:
    existingConfigMap: corp-root-ca   # or paste `pem:` and the chart makes the ConfigMap
    key: ca-bundle.crt
```

The chart then sets, on bff and worker: `HTTP(S)_PROXY`, `NO_PROXY`, `NODE_USE_ENV_PROXY=1`, `NODE_EXTRA_CA_CERTS`; on the engine (setup, web services, background job): the lower-case proxy variables and, through a small init container that joins the image's CA list with yours, `SSL_CERT_FILE` and `CURL_CA_BUNDLE`.

`NO_PROXY` always contains `localhost`, `127.0.0.1`, `::1`, `.svc`, `.cluster.local`, the release's own Services and the database host, so traffic inside the cluster never goes to the proxy; `outbound.proxy.noProxy` adds yours.

To create the ConfigMap from a file:

```powershell
kubectl -n arcus create configmap corp-root-ca --from-file=ca-bundle.crt=corp-root-ca.pem
```

A proxy that needs a user name and password: put them in the URL (`http://user:pass@proxy:3128`) only if you accept that they are visible in the pod spec; better, let the proxy authenticate the cluster's egress addresses.

## Docker compose (single server)

Add to `docker/prod.env`:

```
HTTPS_PROXY=http://proxy.corp.example:3128
HTTP_PROXY=http://proxy.corp.example:3128
NO_PROXY=localhost,127.0.0.1,db,bff,web,<engine service name>
NODE_USE_ENV_PROXY=1
NODE_EXTRA_CA_CERTS=/etc/arcus/customer-ca/ca-bundle.crt
```

(`NO_PROXY` must list every service name in the compose file, the engine's included.) Mount the CA file into the bff service (`./customer-ca:/etc/arcus/customer-ca:ro`). For the engine's mail relay with a private CA, mount the joined bundle and set `SSL_CERT_FILE` on the engine services the same way.

## Verifying

`node deploy/airgap/test-node-proxy-ca.mjs` (needs only Node 24 and openssl) checks, with a local stand-in proxy that refuses every connection, that:

- `fetch()` and `node:https` go through `HTTPS_PROXY` when `NODE_USE_ENV_PROXY=1`, and not without it;
- `NO_PROXY` names are called directly;
- a server signed by a private CA is trusted with `NODE_EXTRA_CA_CERTS` and refused without it;
- the Claude SDK used for AI drafting follows the proxy, and with `RCA_AI_BASE_URL` reaches an in-network gateway directly.

All eight checks passed on 2026-12-04 (Node 24.14, Windows). The single sign-on library and the licence calls use the same `fetch()` and are covered by the first check; they were not exercised against a real proxy. The engine side (curl/OpenSSL reading `SSL_CERT_FILE`) is standard behaviour of those libraries but **has not been tested** in a running engine pod.

On a live install: `kubectl -n arcus exec deploy/arcus-bff -- env | grep -i proxy`, then try single sign-on, and watch the proxy's log for the identity provider's host.
