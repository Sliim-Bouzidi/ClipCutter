#!/usr/bin/env bash
# Student and trial subscriptions only allow a few regions, have zero quota for many VM families, and
# popular sizes run out of capacity. This tries 2-vCPU sizes (cheapest first) in each allowed region,
# skipping any the subscription has no quota for or that are restricted, until `terraform apply` works.
#
#   Usage (Azure Cloud Shell, from anywhere in the repo):
#     bash infra/terraform/azure/pick-size-and-apply.sh you@example.com [region ...]
set -uo pipefail
cd "$(dirname "$0")"

EMAIL="${1:?Usage: pick-size-and-apply.sh <email> [region ...]}"
shift
REGIONS="${*:-francecentral swedencentral}"
SUB="$(az account show --query id -o tsv)"
# x86 first (cheapest first), then ARM; all 2 vCPU with 4-16 GB RAM.
SIZES="Standard_B2als_v2 Standard_B2s Standard_B2as_v2 Standard_B2s_v2 Standard_B2ms Standard_D2als_v6 \
Standard_D2as_v6 Standard_D2als_v5 Standard_D2as_v5 Standard_D2ls_v5 Standard_D2s_v5 Standard_D2as_v4 \
Standard_D2s_v4 Standard_D2s_v3 Standard_D2_v3 Standard_F2s_v2 Standard_DS2_v2 Standard_D2ads_v5 Standard_A2_v2 Standard_E2as_v5 Standard_E2s_v5 Standard_B2pls_v2 Standard_B2ps_v2 Standard_D2pls_v5 Standard_D2ps_v5 Standard_D2pls_v6 Standard_D2ps_v6"
# The last six are ARM64 (Ampere/Cobalt): often still available when x86 sizes are not. The app runs on ARM.

terraform init -input=false >/dev/null

for region in $REGIONS; do
  echo "===== $region"
  usage="$(az vm list-usage -l "$region" -o json)"
  skus="$(az vm list-skus -l "$region" --resource-type virtualMachines --all -o json)"
  regional_free="$(jq -r '[.[] | select(.name.value == "cores") | ((.limit|tonumber) - (.currentValue|tonumber))] | first // 0' <<<"$usage")"
  if [ "${regional_free:-0}" -lt 2 ]; then
    echo "   no regional core quota left ($regional_free)"
    continue
  fi
  for size in $SIZES; do
    family="$(jq -r --arg s "$size" '[.[] | select(.name == $s) | .family] | first // ""' <<<"$skus")"
    if [ -z "$family" ]; then continue; fi
    blocked="$(jq -r --arg s "$size" '[.[] | select(.name == $s) | .restrictions[]? | select(.type == "Location")] | length' <<<"$skus")"
    if [ "$blocked" != "0" ]; then echo "   $size: not offered to this subscription here"; continue; fi
    free="$(jq -r --arg f "$family" '[.[] | select(.name.value == $f) | ((.limit|tonumber) - (.currentValue|tonumber))] | first // 0' <<<"$usage")"
    if [ "${free:-0}" -lt 2 ]; then echo "   $size: no quota ($family: $free cores free)"; continue; fi
    echo "   $size: quota OK, creating the VM..."
    if terraform apply -auto-approve -input=false \
      -var "subscription_id=$SUB" -var "email=$EMAIL" -var "location=$region" -var "vm_size=$size" \
      >"/tmp/tf-$region-$size.log" 2>&1; then
      terraform output
      echo
      echo "Done: $size in $region. The site installs itself in the next 10-15 minutes."
      exit 0
    fi
    reason="$(grep -o 'SkuNotAvailable\|OperationNotAllowed\|QuotaExceeded\|AllocationFailed\|ZonalAllocationFailed\|RequestDisallowedByAzure' "/tmp/tf-$region-$size.log" | head -1)"
    # Unknown error: show Terraform's own first error line instead.
    [ -n "$reason" ] || reason="$(grep -m1 'Error:' "/tmp/tf-$region-$size.log" | sed 's/^[^E]*//')"
    echo "   $size: failed: $reason"
  done
done

echo "No size worked in: $REGIONS. Logs are in /tmp/tf-*.log"
exit 1
