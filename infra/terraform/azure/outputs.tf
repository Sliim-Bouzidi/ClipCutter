output "public_ip" {
  value = azurerm_public_ip.ip.ip_address
}

output "url" {
  description = "The site, once first boot has finished (about 10 minutes after apply)."
  value       = "https://${local.domain}"
}

output "ssh" {
  value = "ssh ${var.admin_username}@${azurerm_public_ip.ip.ip_address}"
}

output "github_deploy_settings" {
  description = "What to set in GitHub (Settings > Secrets and variables > Actions) to turn on deployments."
  value       = <<-EOT
    Variables: DEPLOY_HOST=${azurerm_public_ip.ip.ip_address}
               DEPLOY_USER=${var.admin_username}
               DEPLOY_KNOWN_HOSTS=<output of: ssh-keyscan -t ed25519 ${azurerm_public_ip.ip.ip_address}>
    Secret:    DEPLOY_SSH_KEY=<the PRIVATE key matching ssh_public_key>
  EOT
}

output "key_vault_name" {
  description = "Goes in deploy/prod.env as KEY_VAULT_NAME; secrets are set with az keyvault secret set."
  value       = azurerm_key_vault.kv.name
}

output "github_oidc_settings" {
  description = "GitHub variables for .github/workflows/terraform.yml (Settings > Secrets and variables > Actions)."
  value       = <<-EOT
    AZURE_CLIENT_ID=${azurerm_user_assigned_identity.github.client_id}
    AZURE_TENANT_ID=${data.azurerm_client_config.current.tenant_id}
    AZURE_SUBSCRIPTION_ID=${var.subscription_id}
    KEY_VAULT_ADMIN_OBJECT_ID=${local.key_vault_admin}
  EOT
}
