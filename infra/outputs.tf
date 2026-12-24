output "url" {
  value = "https://${local.hostname}"
}

output "ssh" {
  value = "ssh -i ${trimsuffix(var.ssh_public_key_path, ".pub")} root@${digitalocean_droplet.poker.ipv4_address}"
}

# For TUNNEL_TOKEN in /opt/poker/.env: terraform output -raw tunnel_token
output "tunnel_token" {
  value     = data.cloudflare_zero_trust_tunnel_cloudflared_token.poker.token
  sensitive = true
}
