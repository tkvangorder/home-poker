# Asks for the four tokens, then runs Terraform, which shows its plan and changes nothing until you type "yes".
# Source it, in zsh or bash, so that later commands in this terminal, such as "terraform output", have the tokens:
#   cd infra && source apply.sh
# The tokens are never saved. Run again, Enter keeps the one already set.
# shellcheck shell=bash

if [ -n "${ZSH_VERSION:-}" ]; then
  case $ZSH_EVAL_CONTEXT in *:file*) ;; *) echo "Run it as: source apply.sh" >&2; exit 1 ;; esac
elif [ "${BASH_SOURCE[0]}" = "$0" ]; then
  echo "Run it as: source apply.sh" >&2
  exit 1
fi

_ask_token() { # variable name, description
  local value='' current='' hint=hidden
  eval "current=\${$1:-}"
  [ -n "$current" ] && hint="hidden, Enter keeps the current one"
  while [ -z "$value" ]; do
    printf '%s (%s): ' "$2" "$hint"
    IFS=$' \t' read -rs value || { echo; return 1; }
    echo
    value=${value:-$current}
  done
  export "$1=$value"
}

_apply() {
  local file
  command -v terraform >/dev/null || { echo "Terraform is not installed: brew install hashicorp/tap/terraform" >&2; return 1; }
  for file in versions.tf backend.hcl terraform.tfvars; do
    [ -f "$file" ] || { echo "No $file here. Run this in infra/, with both settings files filled in." >&2; return 1; }
  done

  _ask_token CLOUDFLARE_API_TOKEN "Cloudflare API token" &&
    _ask_token DIGITALOCEAN_TOKEN "DigitalOcean token" &&
    _ask_token AWS_ACCESS_KEY_ID "R2 state token, access key ID" &&
    _ask_token AWS_SECRET_ACCESS_KEY "R2 state token, secret access key" &&
    terraform init -backend-config=backend.hcl &&
    terraform apply
}

_apply
unset -f _ask_token _apply
