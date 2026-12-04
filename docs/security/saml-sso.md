# SAML 2.0 single sign-on (SEC-09)

Staff and portal users can sign in with a SAML 2.0 identity provider (IdP),
next to OpenID Connect or instead of it. Each tenant can bring its own IdP.

## How it works

| Step | What happens |
|---|---|
| 1 | The sign-in page shows "Sign in with your organisation" (`SAML_LABEL`). |
| 2 | `GET /api/auth/saml/start` sends the browser to the IdP with an AuthnRequest. The request id is sealed in a short-lived cookie for this browser only. |
| 3 | The IdP posts its response to the Assertion Consumer Service, `POST /api/auth/saml/acs`. |
| 4 | The service checks: the assertion is **signed** by the IdP's certificate; the audience is ours; it is in its validity window (with `SAML_CLOCK_SKEW_SECONDS`); it answers *this browser's* request (InResponseTo); it has not been used before (replay). |
| 5 | The user is matched by email (the first of `SAML_EMAIL_ATTRIBUTES` present, else the NameID) to an existing account. Accounts are not created on first sign-in. |
| 6 | A tenant's IdP signs users in to that tenant's site only. |

Refused sign-ins are written to the sign-in audit and the tamper-evident
audit trail with the reason.

With `SSO_MFA=idp`, staff must have used a second factor at the IdP. The
service reads the AuthnContextClassRef (or Microsoft's
`authnmethodsreferences` claim) and accepts the values in
`SAML_MFA_CONTEXTS`.

## Settings

| Setting | Meaning |
|---|---|
| `SAML=on` | Turns SAML on. |
| `SAML_ACS_URL` | `https://<your site>/api/auth/saml/acs` |
| `SAML_SP_ENTITY_ID` | Our entity id. Default: `https://<your site>/api/auth/saml/metadata` |
| `SAML_IDP_SSO_URL` | The IdP's SAML sign-on URL (HTTP-Redirect binding). |
| `SAML_IDP_ENTITY_ID` | The IdP's entity id (Issuer). Checked when set. |
| `SAML_IDP_CERT` | The IdP's signing certificate (PEM). During a rotation give both, separated by `\|\|`. |
| `SAML_EMAIL_ATTRIBUTES` | Comma-separated attribute names holding the email. |
| `SAML_SP_KEY`, `SAML_SP_CERT` | Optional: sign our AuthnRequests and publish the certificate in our metadata. |
| `SAML_IDPS_FILE` | Optional: one IdP per tenant (below). |
| `SAML_CLOCK_SKEW_SECONDS` | Allowed clock difference. |

### One IdP per tenant

`SAML_IDPS_FILE` points to a JSON file keyed by tenant id:

```json
{
  "contoso": {
    "label": "Sign in with Contoso",
    "ssoUrl": "https://login.microsoftonline.com/<tenant-id>/saml2",
    "entityId": "https://sts.windows.net/<tenant-id>/",
    "certs": ["-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"]
  }
}
```

A tenant without an entry uses the deployment's IdP (`SAML_IDP_*`).
Each tenant's metadata is served on its own site at
`https://<tenant site>/api/auth/saml/metadata`.

## Setting up the IdP

Give the IdP administrator:

- **Entity ID / Identifier:** the value of `SAML_SP_ENTITY_ID`
- **Reply URL / ACS URL:** the value of `SAML_ACS_URL`
- **Metadata:** `https://<your site>/api/auth/saml/metadata`
- **Assertions must be signed** (signing the whole response as well is fine).
- **An email claim** for each user.

### Microsoft Entra ID

1. Entra admin centre → Enterprise applications → New application → Create your own application (non-gallery).
2. Single sign-on → SAML. Basic SAML configuration: Identifier = entity id, Reply URL = ACS URL.
3. Attributes & Claims: keep `emailaddress` (user.mail). Unique user identifier: user.mail or user.userprincipalname.
4. SAML Certificates: Signing option **Sign SAML assertion** (or response and assertion). Download Certificate (Base64) → `SAML_IDP_CERT`.
5. Set up: Login URL → `SAML_IDP_SSO_URL`; Microsoft Entra Identifier → `SAML_IDP_ENTITY_ID`.
6. Users and groups: assign who may sign in.
7. For `SSO_MFA=idp`: require MFA with a Conditional Access policy for this application.

### Okta

1. Applications → Create App Integration → SAML 2.0.
2. Single sign-on URL = ACS URL (use it for Recipient and Destination). Audience URI = entity id.
3. Name ID format: EmailAddress; Application username: Email. Attribute statement `email` = `user.email`.
4. Advanced: Assertion Signature **Signed**.
5. Sign On tab → View SAML setup instructions: Identity Provider Single Sign-On URL → `SAML_IDP_SSO_URL`, Issuer → `SAML_IDP_ENTITY_ID`, X.509 Certificate → `SAML_IDP_CERT`.
6. Assign people or groups. For `SSO_MFA=idp`, an authentication policy requiring two factors.

### AD FS

1. AD FS Management → Relying Party Trusts → Add Relying Party Trust → Claims aware → Import data from a URL: our metadata URL (or enter it by hand: SAML 2.0 WebSSO, the ACS URL, the entity id).
2. Access control policy: who may sign in (for `SSO_MFA=idp`: "Permit everyone and require MFA").
3. Claim issuance policy: Send LDAP Attributes as Claims: E-Mail-Addresses → E-Mail Address; and Transform an Incoming Claim: E-Mail Address → Name ID (Email).
4. Properties → Signature: AD FS signs assertions by default; keep it (`Set-AdfsRelyingPartyTrust -SamlResponseSignature AssertionOnly` or `MessageAndAssertion`).
5. `SAML_IDP_SSO_URL` = `https://<adfs host>/adfs/ls/`; `SAML_IDP_ENTITY_ID` = `http://<adfs host>/adfs/services/trust`; `SAML_IDP_CERT` = the Token-signing certificate (Service → Certificates, export Base64).

## Checks

The automated tests run against a mock IdP that signs with a key made at run
time: a good sign-in (email and MFA read), unsigned and wrongly signed
assertions, a tampered assertion, the wrong issuer and audience, expiry,
replay, a missing state cookie, another browser's response, per-tenant
IdPs, unknown users, the refusal audit, and the metadata.

**Owner to run, with each real IdP (Entra ID, Okta, AD FS), before go-live:**

- [ ] A user with an account signs in and lands on the right page.
- [ ] A user without an account is refused, and the refusal is in the audit.
- [ ] A user not assigned to the application is refused at the IdP.
- [ ] With `SSO_MFA=idp`, a sign-in without MFA is refused.
- [ ] After rotating the IdP certificate (both certificates set), sign-in still works; then remove the old one.
- [ ] With per-tenant IdPs: tenant A's IdP cannot sign in on tenant B's site.
