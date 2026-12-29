# --- The release workflow's identities (.github/workflows/azure-release.yml),
# off by default. GitHub proves which repository, branch or environment a job
# runs in; Azure trusts exactly these two. No password exists.
#
# Before setting github_repository: the repository's `production` environment
# must exist WITH required reviewers. GitHub creates a missing environment
# without any, and then every push to main would deploy unapproved.
variable "github_repository" {
  description = "The repository whose release workflow deploys here, as GitHub names it in its identity token: owner@id/name@id. Empty for none."
  type        = string
  default     = ""
}

variable "release_servers" {
  description = "Other servers that take their releases from this registry and workflow: name => resource group and VM name."
  type        = map(object({ resource_group = string, name = string }))
  default     = {}
}

data "azurerm_virtual_machine" "release" {
  for_each            = var.release_servers
  name                = each.value.name
  resource_group_name = each.value.resource_group
}

resource "azurerm_role_assignment" "release_server_pull" {
  for_each             = var.release_servers
  scope                = azurerm_container_registry.main[0].id
  role_definition_name = "AcrPull"
  principal_id         = data.azurerm_virtual_machine.release[each.key].identity[0].principal_id
}

resource "azurerm_role_assignment" "release_server_deploy" {
  for_each           = var.release_servers
  scope              = data.azurerm_virtual_machine.release[each.key].id
  role_definition_id = azurerm_role_definition.github_deploy[0].role_definition_resource_id
  principal_id       = azurerm_user_assigned_identity.github["deploy"].principal_id
}

locals {
  github_jobs = var.github_repository == "" ? {} : {
    build  = "repo:${var.github_repository}:ref:refs/heads/main"
    deploy = "repo:${var.github_repository}:environment:production"
  }
}

resource "azurerm_user_assigned_identity" "github" {
  for_each            = local.github_jobs
  name                = "${var.project}-github-${each.key}"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  tags                = local.tags
}

resource "azurerm_federated_identity_credential" "github" {
  for_each  = local.github_jobs
  name      = "github-${each.key}"
  parent_id = azurerm_user_assigned_identity.github[each.key].id
  issuer    = "https://token.actions.githubusercontent.com"
  audience  = ["api://AzureADTokenExchange"]
  subject   = each.value
}

# Bundles copied by hand for the move from AWS. The release workflow does not
# use it: its bundles are images in the registry.
resource "azurerm_storage_container" "releases" {
  count                 = var.registry_enabled ? 1 : 0
  name                  = "releases"
  storage_account_id    = azurerm_storage_account.backups.id
  container_access_type = "private"
  depends_on            = [azurerm_role_assignment.backups_operator]
}

resource "azurerm_role_assignment" "github_images" {
  count                = length(local.github_jobs) > 0 ? 1 : 0
  scope                = azurerm_container_registry.main[0].id
  role_definition_name = "AcrPush"
  principal_id         = azurerm_user_assigned_identity.github["build"].principal_id
}

# deploy: start and follow run commands on this server and release_servers.
resource "azurerm_role_definition" "github_deploy" {
  count = length(local.github_jobs) > 0 ? 1 : 0
  name  = "${var.project} release deploy"
  scope = azurerm_resource_group.main.id
  permissions {
    actions = [
      "Microsoft.Compute/virtualMachines/read",
      "Microsoft.Compute/virtualMachines/runCommands/read",
      "Microsoft.Compute/virtualMachines/runCommands/write",
    ]
  }
  assignable_scopes = concat([azurerm_resource_group.main.id], [for s in var.release_servers : "/subscriptions/${var.subscription_id}/resourceGroups/${s.resource_group}"])
}

resource "azurerm_role_assignment" "github_deploy" {
  count              = length(local.github_jobs) > 0 ? 1 : 0
  scope              = azurerm_linux_virtual_machine.server.id
  role_definition_id = azurerm_role_definition.github_deploy[0].role_definition_resource_id
  principal_id       = azurerm_user_assigned_identity.github["deploy"].principal_id
}

output "github_client_ids" {
  value = { for k, v in azurerm_user_assigned_identity.github : k => v.client_id }
}
