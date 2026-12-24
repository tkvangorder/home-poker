terraform {
  required_version = "~> 1.10"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
    digitalocean = {
      source  = "digitalocean/digitalocean"
      version = "~> 2.115"
    }
  }

  # A private R2 bucket. Its name and address are in backend.hcl, which is ignored by git:
  #   terraform init -backend-config=backend.hcl
  backend "s3" {
    key          = "home-poker.tfstate"
    region       = "auto"
    use_lockfile = true

    # R2 is not quite S3.
    use_path_style              = true
    skip_credentials_validation = true
    skip_metadata_api_check     = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_s3_checksum            = true
  }
}

# Tokens come from the environment: CLOUDFLARE_API_TOKEN and DIGITALOCEAN_TOKEN.
provider "cloudflare" {}
provider "digitalocean" {}
