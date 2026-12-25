resource "digitalocean_ssh_key" "poker" {
  name       = "home-poker"
  public_key = trimspace(file(pathexpand(var.ssh_public_key_path)))
}

# All the data. It outlives the Droplet.
resource "digitalocean_volume" "data" {
  name                     = "poker-data"
  region                   = var.region
  size                     = 10
  initial_filesystem_type  = "xfs"
  initial_filesystem_label = "poker-data" # first-boot.sh finds the volume by this label

  lifecycle {
    prevent_destroy = true
  }
}

resource "digitalocean_droplet" "poker" {
  name              = "home-poker"
  region            = var.region
  image             = "ubuntu-24-04-x64"
  size              = "s-1vcpu-2gb-intel"
  ssh_keys          = [digitalocean_ssh_key.poker.id]
  volume_ids        = [digitalocean_volume.data.id]
  graceful_shutdown = true

  # No secrets: any program on the Droplet can read this back.
  user_data = file("${path.module}/first-boot.sh")

  lifecycle {
    # Both are read only at first boot, so a change would replace the Droplet.
    # Do that on purpose instead; see "Rebuild the machine" in deployment.md.
    ignore_changes = [user_data, ssh_keys]
  }
}

resource "digitalocean_firewall" "poker" {
  name        = "home-poker"
  droplet_ids = [digitalocean_droplet.poker.id]

  # The site needs no open port: cloudflared dials out.
  inbound_rule {
    protocol         = "tcp"
    port_range       = "22"
    source_addresses = var.ssh_allowed_ips
  }

  dynamic "outbound_rule" {
    for_each = { tcp = "1-65535", udp = "1-65535", icmp = null }
    content {
      protocol              = outbound_rule.key
      port_range            = outbound_rule.value
      destination_addresses = ["0.0.0.0/0", "::/0"]
    }
  }
}
