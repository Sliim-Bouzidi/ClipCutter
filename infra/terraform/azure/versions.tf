terraform {
  required_version = ">= 1.6"

  # Remote state in Azure Storage: one shared copy, locked while an apply runs, versioned (30-day undo).
  # Created once outside Terraform (it can't hold its own state): see README, "Terraform state".
  # Signs in with Entra ID (your az login, or the pipeline's OIDC identity), never a storage key.
  backend "azurerm" {
    resource_group_name  = "clipcutter-tfstate-rg"
    storage_account_name = "clipcuttertfjw52cq"
    container_name       = "tfstate"
    key                  = "azure/clipcutter.tfstate"
    use_azuread_auth     = true
  }

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

# Signs in with the Azure CLI session: run this in Azure Cloud Shell (already signed in), or `az login` first.
provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
}
