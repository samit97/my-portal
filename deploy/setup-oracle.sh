#!/usr/bin/env bash
# One-time setup for an Oracle Cloud Ubuntu 24.04 server (Ampere A1 ARM or E2.1.Micro):
#   1. opens ports 80/443 in Ubuntu's own firewall (Oracle images block them)
#   2. adds a swap file (helps the 1 GB micro server build the image)
#   3. installs Docker Engine + Compose plugin
#   4. turns on automatic security updates
# Run from the portal folder:  bash deploy/setup-oracle.sh     then log out and back in.
set -euo pipefail

echo ">> Opening ports 80 and 443 in the server firewall"
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null; then
    sudo iptables -I INPUT 6 -p tcp -m state --state NEW --dport "$port" -j ACCEPT
  fi
done
if ! sudo iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null; then sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT; fi
sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent netfilter-persistent unzip
sudo netfilter-persistent save

MEM_MB=$(free -m | awk '/^Mem:/ {print $2}')
SWAP_GB=$([ "$MEM_MB" -lt 2000 ] && echo 3 || echo 2)
if ! swapon --show | grep -q /swapfile; then
  echo ">> Adding ${SWAP_GB} GB swap"
  sudo fallocate -l "${SWAP_GB}G" /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

if ! command -v docker >/dev/null; then
  echo ">> Installing Docker"
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

echo ">> Automatic security updates"
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y unattended-upgrades
sudo dpkg-reconfigure -f noninteractive unattended-upgrades

echo
echo "Done. Architecture: $(uname -m). Now type 'exit', connect again, and continue with the guide."
