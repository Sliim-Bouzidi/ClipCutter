terraform {
  required_version = ">= 1.6"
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
