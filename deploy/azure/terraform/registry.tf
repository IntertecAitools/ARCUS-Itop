# --- The installation's own image registry (off for IRAOPS, which
# uses the Servicedesk's: release_servers in github.tf). The server pulls with its managed identity; no password.
variable "registry_enabled" {
  description = "Create an Azure Container Registry for this installation's images."
  type        = bool
  default     = false
}

resource "azurerm_container_registry" "main" {
  count               = var.registry_enabled ? 1 : 0
  name                = "${var.project}registry${local.suffix}"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  sku                 = "Basic"
  admin_enabled       = false
  tags                = local.tags
}

resource "azurerm_role_assignment" "registry_server" {
  count                = var.registry_enabled ? 1 : 0
  scope                = azurerm_container_registry.main[0].id
  role_definition_name = "AcrPull"
  principal_id         = azurerm_linux_virtual_machine.server.identity[0].principal_id
}

output "registry" {
  value = one(azurerm_container_registry.main[*].login_server)
}
