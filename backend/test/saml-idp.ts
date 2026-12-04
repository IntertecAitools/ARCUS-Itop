import { generateKeyPairSync, randomBytes } from "node:crypto";

import { inflateRawSync } from "node:zlib";

import { SignedXml } from "xml-crypto";

/**
 * A mock SAML identity provider for tests: it signs assertions with a key
 * made at run time (no key material in the repository), the way Entra ID,
 * Okta and ADFS sign theirs (RSA-SHA256, exclusive C14N, enveloped).
 */
export class MockIdp {
  readonly entityId: string;
  readonly ssoUrl: string;
  readonly publicKey: string;
  private readonly privateKey: string;

  constructor(name = "idp") {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    this.publicKey = publicKey.export({ type: "spki", format: "pem" }).toString();
    this.privateKey = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    this.entityId = `https://${name}.test/saml`;
    this.ssoUrl = `https://${name}.test/sso`;
  }

  /** The AuthnRequest ID in the redirect URL the SP built. */
  static requestIdOf(redirectUrl: string): string {
    // SAMLRequest is deflated + base64; node-saml makes the ID with our generator, so read it back.
    const url = new URL(redirectUrl);
    const raw = Buffer.from(url.searchParams.get("SAMLRequest") ?? "", "base64");
    const xml = inflateRawSync(raw).toString("utf8");
    const id = /\bID="([^"]+)"/.exec(xml)?.[1];
    if (!id) throw new Error("no AuthnRequest ID");
    return id;
  }

  /**
   * A base64 SAMLResponse. Options let a test break one thing at a time:
   * unsigned, signed by another key, wrong audience, expired, wrong InResponseTo.
   */
  response(options: {
    inResponseTo: string;
    acsUrl: string;
    audience: string;
    email: string;
    attributes?: Record<string, string>;
    authnContext?: string;
    sign?: boolean;
    signWith?: MockIdp;
    issuer?: string;
    notOnOrAfter?: Date;
    tamper?: (xml: string) => string;
  }): string {
    const now = new Date();
    const later = options.notOnOrAfter ?? new Date(now.getTime() + 5 * 60_000);
    const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
    const assertionId = `_a${randomBytes(16).toString("hex")}`;
    const issuer = options.issuer ?? this.entityId;
    const attributes = Object.entries({ email: options.email, ...(options.attributes ?? {}) })
      .map(
        ([name, value]) =>
          `<saml:Attribute Name="${name}"><saml:AttributeValue xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="xs:string">${value}</saml:AttributeValue></saml:Attribute>`,
      )
      .join("");
    const assertion =
      `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${assertionId}" Version="2.0" IssueInstant="${iso(now)}">` +
      `<saml:Issuer>${issuer}</saml:Issuer>` +
      `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${options.email}</saml:NameID>` +
      `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${options.inResponseTo}" NotOnOrAfter="${iso(later)}" Recipient="${options.acsUrl}"/></saml:SubjectConfirmation></saml:Subject>` +
      `<saml:Conditions NotBefore="${iso(new Date(now.getTime() - 60_000))}" NotOnOrAfter="${iso(later)}"><saml:AudienceRestriction><saml:Audience>${options.audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions>` +
      `<saml:AuthnStatement AuthnInstant="${iso(now)}" SessionIndex="${assertionId}"><saml:AuthnContext><saml:AuthnContextClassRef>${options.authnContext ?? "urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport"}</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>` +
      `<saml:AttributeStatement>${attributes}</saml:AttributeStatement>` +
      `</saml:Assertion>`;
    let signedAssertion = assertion;
    if (options.sign !== false) {
      const signer = options.signWith ?? this;
      const sig = new SignedXml({
        privateKey: signer.privateKey,
        signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
        canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
      });
      sig.addReference({
        xpath: "//*[local-name(.)='Assertion']",
        transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"],
        digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
      });
      sig.computeSignature(assertion, { location: { reference: "//*[local-name(.)='Issuer']", action: "after" } });
      signedAssertion = sig.getSignedXml();
    }
    let xml =
      `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="_r${randomBytes(16).toString("hex")}" Version="2.0" IssueInstant="${iso(now)}" Destination="${options.acsUrl}" InResponseTo="${options.inResponseTo}">` +
      `<saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">${issuer}</saml:Issuer>` +
      `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
      signedAssertion +
      `</samlp:Response>`;
    if (options.tamper) xml = options.tamper(xml);
    return Buffer.from(xml, "utf8").toString("base64");
  }
}
