variable "subscription_id" {
  description = "Azure subscription ID (Cloud Shell: az account show --query id -o tsv)."
  type        = string
}

variable "email" {
  description = "Your email: Let's Encrypt (HTTPS) account and the takedown contact shown on the site."
  type        = string
}

variable "ssh_public_key" {
  description = "Public SSH key allowed to log in. Empty: deploy_key.pub in this folder (its private half stays on the owner's PC and in the DEPLOY_SSH_KEY GitHub secret)."
  type        = string
  default     = ""
}

variable "location" {
  description = "Azure region. Azure for Students only allows a few per subscription (this one: francecentral, swedencentral)."
  type        = string
  default     = "francecentral"
}

variable "vm_size" {
  description = "Standard_B2s (2 vCPU, 4 GB) is the smallest size that runs the whole stack comfortably."
  type        = string
  default     = "Standard_B2s"
}

variable "name" {
  description = "Prefix for every resource."
  type        = string
  default     = "clipcutter"
}

variable "admin_username" {
  description = "Linux user on the VM (also the user the CD pipeline deploys as)."
  type        = string
  default     = "azureuser"
}

variable "ssh_allowed_cidr" {
  description = "Who may reach SSH (22). Keep * so GitHub Actions can deploy, or narrow it to your own IP/32."
  type        = string
  default     = "*"
}

variable "dns_label" {
  description = "Free Azure name: <dns_label>.<location>.cloudapp.azure.com (unique per region)."
  type        = string
  default     = "clipcutter"
}

variable "domain" {
  description = "Your own domain pointing at the VM, or empty to use the free Azure name above."
  type        = string
  default     = ""
}

variable "os_disk_gb" {
  description = "OS disk size. Clips are deleted after an hour, so 64 GB is plenty."
  type        = number
  default     = 64
}

variable "github_oidc_subject_prefix" {
  description = <<-EOT
    Start of the OIDC token subject for the GitHub repository whose Actions may sign in (read-only).
    This repository uses GitHub's immutable form, owner@id/repo@id, so a renamed or re-created repository with
    the same name can't sign in. See: gh api repos/OWNER/REPO/actions/oidc/customization/sub
  EOT
  type        = string
  default     = "repo:Sliim-Bouzidi@94687890/ClipCutter@1476078518"
}

variable "key_vault_admin_object_id" {
  description = "Entra ID object that may manage Key Vault secrets. Empty: whoever runs terraform apply."
  type        = string
  default     = ""
}
