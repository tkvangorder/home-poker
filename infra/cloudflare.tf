locals {
  hostname = "poker.${var.domain}"
  day      = 24 * 60 * 60
}

# --- Who may sign in ---

resource "cloudflare_zero_trust_access_identity_provider" "pin" {
  account_id = var.cloudflare_account_id
  name       = "One-time PIN"
  type       = "onetimepin"
  config     = {}
}

resource "cloudflare_zero_trust_access_policy" "testers" {
  account_id = var.cloudflare_account_id
  name       = "Home poker testers"
  decision   = "allow"
  include    = [for email in var.allowed_emails : { email = { email = email } }]

  # One month, the longest allowed. The policy's value wins over the application's.
  session_duration = "730h"
}

resource "cloudflare_zero_trust_access_application" "poker" {
  account_id                 = var.cloudflare_account_id
  name                       = "Home poker"
  type                       = "self_hosted"
  domain                     = local.hostname
  session_duration           = "730h"
  allowed_idps               = [cloudflare_zero_trust_access_identity_provider.pin.id]
  http_only_cookie_attribute = true
  policies                   = [{ id = cloudflare_zero_trust_access_policy.testers.id, precedence = 1 }]
}

# --- The tunnel ---

resource "cloudflare_zero_trust_tunnel_cloudflared" "poker" {
  account_id = var.cloudflare_account_id
  name       = "home-poker"
  config_src = "cloudflare"
}

data "cloudflare_zero_trust_tunnel_cloudflared_token" "poker" {
  account_id = var.cloudflare_account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.poker.id
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "poker" {
  account_id = var.cloudflare_account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.poker.id

  config = {
    ingress = [
      {
        hostname = local.hostname
        service  = "http://app:8080"
        origin_request = {
          # "Protect with Access": cloudflared checks the sign-in again. Using the application's tag
          # also makes Terraform create the application first; without it the route is open to everyone.
          access = {
            required  = true
            team_name = var.access_team_name
            aud_tag   = [cloudflare_zero_trust_access_application.poker.aud]
          }
        }
      },
      { service = "http_status:404" },
    ]
  }
}

# --- The public address ---

resource "cloudflare_dns_record" "poker" {
  zone_id = var.cloudflare_zone_id
  name    = local.hostname
  type    = "CNAME"
  content = "${cloudflare_zero_trust_tunnel_cloudflared.poker.id}.cfargotunnel.com"
  proxied = true
  ttl     = 1 # automatic

  # Nothing is reachable until everything that protects it exists.
  depends_on = [
    cloudflare_zero_trust_tunnel_cloudflared_config.poker,
    cloudflare_ruleset.rate_limit,
    cloudflare_zone_setting.always_use_https,
  ]
}

resource "cloudflare_zone_setting" "always_use_https" {
  zone_id    = var.cloudflare_zone_id
  setting_id = "always_use_https"
  value      = "on"
}

# The free plan allows one rule, matching only on the path, with these fixed 10-second times.
resource "cloudflare_ruleset" "rate_limit" {
  zone_id = var.cloudflare_zone_id
  name    = "Rate limits"
  kind    = "zone"
  phase   = "http_ratelimit"

  rules = [{
    ref         = "auth"
    description = "Slow down sign-in attempts"
    expression  = "starts_with(http.request.uri.path, \"/auth/\")"
    action      = "block"
    ratelimit = {
      # Cloudflare counts per data center, and requires saying so.
      characteristics     = ["cf.colo.id", "ip.src"]
      requests_per_period = 10
      period              = 10
      mitigation_timeout  = 10
    }
  }]
}

# --- Backups ---

resource "cloudflare_r2_bucket" "backups" {
  account_id = var.cloudflare_account_id
  name       = "home-poker-backups"

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_r2_bucket_lifecycle" "backups" {
  account_id  = var.cloudflare_account_id
  bucket_name = cloudflare_r2_bucket.backups.name

  rules = [{
    id         = "expire"
    enabled    = true
    conditions = { prefix = "" }
    delete_objects_transition = {
      condition = { type = "Age", max_age = 30 * local.day }
    }
    abort_multipart_uploads_transition = {
      condition = { type = "Age", max_age = 7 * local.day }
    }
  }]
}

# Someone who broke into the server could not erase recent backups.
resource "cloudflare_r2_bucket_lock" "backups" {
  account_id  = var.cloudflare_account_id
  bucket_name = cloudflare_r2_bucket.backups.name

  rules = [{
    id        = "keep-recent"
    enabled   = true
    prefix    = ""
    condition = { type = "Age", max_age_seconds = 14 * local.day }
  }]
}
