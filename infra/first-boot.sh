#!/bin/bash
# Prepares a new Droplet. cloud-init runs it once, as root, on first boot.
# It must contain no secrets: any program on the Droplet can read it back.
# To see how it went: cloud-init status --long; less /var/log/cloud-init-output.log
set -euxo pipefail

DATA=/mnt/poker-data

# --- SSH: keys only. sshd keeps the first value it reads, so this file sorts first. ---
cat > /etc/ssh/sshd_config.d/00-home-poker.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
systemctl try-reload-or-restart ssh

# --- Swap: a cushion, as 2 GB has to hold Java, MongoDB and the system. ---
fallocate -l 2G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# --- The volume, which Terraform formatted and labelled. ---
for _ in {1..60}; do
  [ -e /dev/disk/by-label/poker-data ] && break
  sleep 2
done
mkdir -p "$DATA"
# nofail: without the volume the machine still boots, so we can log in and look.
echo "LABEL=poker-data $DATA xfs defaults,nofail,discard,noatime 0 0" >> /etc/fstab
systemctl daemon-reload
mount "$DATA"
# Only ever created on the volume. Compose refuses to start Mongo without it.
mkdir -p "$DATA/mongo"

# --- Docker, from Ubuntu, so that automatic security updates cover it. ---
mkdir -p /etc/docker /etc/systemd/system/docker.service.d
# Containers, and so games, keep running while Docker itself is updated.
echo '{ "live-restore": true }' > /etc/docker/daemon.json
# After a reboot, wait for the volume: Docker does not retry a container whose folder is missing.
cat > /etc/systemd/system/docker.service.d/volume.conf <<EOF
[Unit]
RequiresMountsFor=$DATA
EOF
export DEBIAN_FRONTEND=noninteractive
apt-get -o DPkg::Lock::Timeout=600 update
apt-get -o DPkg::Lock::Timeout=600 install -y docker.io docker-compose-v2 unattended-upgrades

# --- Automatic security updates. They never reboot the machine: that would interrupt a game. ---
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

# --- Home of compose.yml and .env. ---
install -d -m 700 /opt/poker
