# Secrets (SECRET_KEY, contact emails, YouTube cookies...) live in Key Vault, not in git or GitHub.
# The VM reads them with its own managed identity at deploy time (deploy/render-env.sh): no password,
# key or token is stored on the server or in the pipeline to get them.
#
# Terraform creates the vault and who may use it, never the secret values: those would end up in the
# state file. Values are set with `az keyvault secret set` (README, "Secrets").

data "azurerm_client_config" "current" {}

locals {
  # Vault names are global across Azure: a stable suffix from the subscription keeps ours unique.
  key_vault_name = "${var.name}-kv-${substr(sha1(var.subscription_id), 0, 6)}"
  # Who may write secrets: whoever runs `terraform apply` (you), unless set explicitly.
  key_vault_admin = var.key_vault_admin_object_id != "" ? var.key_vault_admin_object_id : data.azurerm_client_config.current.object_id
}

resource "azurerm_key_vault" "kv" {
  name                       = local.key_vault_name
  location                   = azurerm_resource_group.rg.location
  resource_group_name        = azurerm_resource_group.rg.name
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true # Azure roles decide access (no legacy access policies)
  soft_delete_retention_days = 7    # a deleted secret can be recovered for a week
  purge_protection_enabled   = false
}

# The VM may read secrets, nothing else.
resource "azurerm_role_assignment" "vm_reads_secrets" {
  scope                = azurerm_key_vault.kv.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_linux_virtual_machine.vm.identity[0].principal_id
  principal_type       = "ServicePrincipal"
}

# You may create, change and delete secrets.
resource "azurerm_role_assignment" "admin_manages_secrets" {
  scope                = azurerm_key_vault.kv.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = local.key_vault_admin
}
