variable "domain" {
  description = "The domain registered at Cloudflare. The site is at poker.<domain>."
  type        = string
}

variable "cloudflare_account_id" {
  type = string
}

variable "cloudflare_zone_id" {
  type = string
}

variable "access_team_name" {
  description = "The Zero Trust team name: the first part of TEAM.cloudflareaccess.com."
  type        = string

  validation {
    condition     = !strcontains(var.access_team_name, ".")
    error_message = "Only the team name, without .cloudflareaccess.com."
  }
}

variable "allowed_emails" {
  description = "Everyone who may sign in to the site."
  type        = set(string)

  validation {
    condition     = length(var.allowed_emails) > 0 && alltrue([for e in var.allowed_emails : can(regex("^[^@\\s]+@[^@\\s]+$", e))])
    error_message = "List at least one address, each a full email address."
  }
}

variable "region" {
  description = "DigitalOcean region of the Droplet and its volume. The volume cannot move later."
  type        = string
}

variable "ssh_allowed_ips" {
  description = "Who may connect with SSH, in CIDR form, such as 203.0.113.7/32."
  type        = set(string)

  validation {
    condition = length(var.ssh_allowed_ips) > 0 && alltrue([
      for ip in var.ssh_allowed_ips : can(cidrhost(ip, 0)) && !endswith(ip, "/0")
    ])
    error_message = "List at least one address in CIDR form, and never the whole internet."
  }
}

variable "ssh_public_key_path" {
  type    = string
  default = "~/.ssh/home-poker.pub"
}
