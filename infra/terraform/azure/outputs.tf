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
