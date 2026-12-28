# --- The release workflow's identities (.github/workflows/azure-release.yml),
# off by default. GitHub proves which repository, branch or environment a job
# runs in; Azure trusts exactly these two. No password exists.
#
# Before setting github_repository: the repository's `production` environment
# must exist WITH required reviewers. GitHub creates a missing environment
# without any, and then every push to main would deploy unapproved.
variable "github_repository" {
  description = "owner/name of the repository whose release workflow deploys here. Empty for none."
  type        = string
  default     = ""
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

# Release bundles, beside the backups. The build's role stops at this
# container: it cannot reach a backup.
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

resource "azurerm_role_assignment" "github_bundles" {
  count                = length(local.github_jobs) > 0 ? 1 : 0
  scope                = azurerm_storage_container.releases[0].id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = azurerm_user_assigned_identity.github["build"].principal_id
}

# deploy: start and follow run commands on this one server.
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
  assignable_scopes = [azurerm_resource_group.main.id]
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
