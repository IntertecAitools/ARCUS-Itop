# --- The licence signing key (one per installation). RSA 3072, made inside Key
# Vault and never readable: the server may ask it to sign, nothing else. Its
# public half is in backend/src/platform/licensing/sdk/public-keys.ts under
# the kid servicedesk-2026-1 or iraops-2026-1. A new version is a new key: do not rotate it
# without adding that public key to the code first.
variable "licence_key_enabled" {
  description = "Create this installation's licence signing key."
  type        = bool
  default     = false
}

resource "azurerm_role_assignment" "licence_key_operator" {
  count                = var.licence_key_enabled ? 1 : 0
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Crypto Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

resource "azurerm_key_vault_key" "licence" {
  count        = var.licence_key_enabled ? 1 : 0
  name         = "licence-signing"
  key_vault_id = azurerm_key_vault.main.id
  key_type     = "RSA"
  key_size     = 3072
  key_opts     = ["sign", "verify"]
  tags         = local.tags
  depends_on   = [azurerm_role_assignment.licence_key_operator]

  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_role_assignment" "licence_key_server" {
  count                = var.licence_key_enabled ? 1 : 0
  scope                = azurerm_key_vault_key.licence[0].resource_versionless_id
  role_definition_name = "Key Vault Crypto User"
  principal_id         = azurerm_linux_virtual_machine.server.identity[0].principal_id
}

output "licence_key" {
  value = one(azurerm_key_vault_key.licence[*].id)
}
