# GitHub Actions signs in to Azure with OIDC: each run gets a short-lived token from GitHub that Azure
# trusts for this repository only. No Azure password or key is stored in GitHub.
#
# A user-assigned managed identity (not an app registration) holds the trust, so it works on student
# tenants where creating app registrations is not allowed.
#
# It may only *read*: .github/workflows/terraform.yml runs `terraform plan` on pull requests and every
# week to catch drift (someone changing Azure by hand). Applying stays a deliberate step on your machine.

resource "azurerm_user_assigned_identity" "github" {
  name                = "${var.name}-github"
  location            = azurerm_resource_group.rg.location
  resource_group_name = azurerm_resource_group.rg.name
}

resource "azurerm_federated_identity_credential" "github" {
  for_each = {
    main         = "${var.github_oidc_subject_prefix}:ref:refs/heads/main"
    pull-request = "${var.github_oidc_subject_prefix}:pull_request"
  }
  name                      = "github-${each.key}"
  user_assigned_identity_id = azurerm_user_assigned_identity.github.id
  audience                  = ["api://AzureADTokenExchange"]
  issuer                    = "https://token.actions.githubusercontent.com"
  subject                   = each.value
}

# See the resources (not the secret values: that is Key Vault's data plane, which Reader does not cover).
resource "azurerm_role_assignment" "github_reads_resources" {
  scope                = azurerm_resource_group.rg.id
  role_definition_name = "Reader"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
  principal_type       = "ServicePrincipal"
}

# Read the Terraform state, and take its lock so a plan never reads a half-written apply.
# (Built by hand, not a data source: that one would also need permission to list the account's keys.)
locals {
  tfstate_account_id = "/subscriptions/${var.subscription_id}/resourceGroups/clipcutter-tfstate-rg/providers/Microsoft.Storage/storageAccounts/clipcuttertfjw52cq"
}

resource "azurerm_role_assignment" "github_uses_state" {
  scope                = local.tfstate_account_id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
  principal_type       = "ServicePrincipal"
}

# Lets the plan see the role assignment above (role assignments are read through the management plane).
resource "azurerm_role_assignment" "github_sees_state_account" {
  scope                = local.tfstate_account_id
  role_definition_name = "Reader"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
  principal_type       = "ServicePrincipal"
}
