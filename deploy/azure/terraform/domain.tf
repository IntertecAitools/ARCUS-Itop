# --- The installation's own web address (empty: only the azurefd.net name).
# Front Door serves it once its DNS records exist (the dns_records output);
# it issues and renews the certificate itself.
variable "custom_domain" {
  description = "Public host name, e.g. servicedesk.example.com. Empty for none."
  type        = string
  default     = ""
}

resource "azurerm_cdn_frontdoor_custom_domain" "app" {
  count                    = var.custom_domain == "" ? 0 : 1
  name                     = replace(var.custom_domain, ".", "-")
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.main.id
  host_name                = var.custom_domain

  tls {
    certificate_type = "ManagedCertificate"
  }
}

output "dns_records" {
  description = "The two DNS records the domain's owner adds."
  value = var.custom_domain == "" ? null : {
    txt   = { name = "_dnsauth.${var.custom_domain}", value = azurerm_cdn_frontdoor_custom_domain.app[0].validation_token }
    cname = { name = var.custom_domain, value = azurerm_cdn_frontdoor_endpoint.app.host_name }
  }
}
