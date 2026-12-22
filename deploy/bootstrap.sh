#!/bin/sh
# One-time setup of a fresh Ubuntu 24.04 / 26.04 server for Botlya. Run as root:
#   curl -fsSL https://raw.githubusercontent.com/<owner>/<repo>/main/deploy/bootstrap.sh -o bootstrap.sh
#   less bootstrap.sh   # read it first
#   sh bootstrap.sh
# or copy it over with scp. Idempotent: safe to re-run.
#
# What it does: `deploy` user (sudo + docker, root's SSH keys), SSH hardened
# (keys only, no root login), ufw (22/80/443), unattended security upgrades,
# 2 GB swap, Docker Engine + compose plugin, /opt/botlya, cron + logrotate.
#
# Before running: make sure you can log in with an SSH key (password login
# gets disabled). Keep this root session open until `ssh deploy@<ip>` works.
set -eu

DEPLOY_USER=deploy
APP_DIR=/opt/botlya

[ "$(id -u)" -eq 0 ] || { echo "Run as root." >&2; exit 1; }

log() { echo "==> $*"; }

log "System update"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl git ufw unattended-upgrades fail2ban

log "Timezone UTC"
timedatectl set-timezone UTC

log "Unattended security upgrades"
dpkg-reconfigure -f noninteractive unattended-upgrades

log "User $DEPLOY_USER"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
    adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
usermod -aG sudo "$DEPLOY_USER"
# Passwordless sudo: the account has no password (SSH keys only).
echo "$DEPLOY_USER ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/90-$DEPLOY_USER
chmod 440 /etc/sudoers.d/90-$DEPLOY_USER
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /home/$DEPLOY_USER/.ssh
if [ -s /root/.ssh/authorized_keys ]; then
    install -m 600 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /root/.ssh/authorized_keys /home/$DEPLOY_USER/.ssh/authorized_keys
else
    echo "No /root/.ssh/authorized_keys — add an SSH key before hardening SSH." >&2
    exit 1
fi

log "SSH: keys only, no root login"
# sshd keeps the FIRST value it reads and reads sshd_config.d/ in name order:
# 00- wins over cloud images' 50-cloud-init.conf (PasswordAuthentication yes).
rm -f /etc/ssh/sshd_config.d/90-botlya.conf
cat > /etc/ssh/sshd_config.d/00-botlya.conf <<'SSHD'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
SSHD
sshd -t
# Verify the effective config, not just the syntax.
effective="$(sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication) ')"
echo "$effective" | grep -qi '^permitrootlogin no' \
    && echo "$effective" | grep -qi '^passwordauthentication no' \
    && echo "$effective" | grep -qi '^kbdinteractiveauthentication no' \
    || { echo "SSH hardening not effective:" >&2; echo "$effective" >&2; exit 1; }
systemctl reload ssh

log "Firewall"
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

log "Swap (2 GB)"
if ! swapon --show | grep -q /swapfile; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

log "Docker Engine + compose plugin"
if ! command -v docker >/dev/null 2>&1; then
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    . /etc/os-release
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
        > /etc/apt/sources.list.d/docker.list
    apt-get update -q
    apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
usermod -aG docker "$DEPLOY_USER"
systemctl enable --now docker

log "App directory $APP_DIR"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" /var/log/botlya

log "Cron + logrotate"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$SCRIPT_DIR/crontab" ]; then
    install -m 644 "$SCRIPT_DIR/crontab" /etc/cron.d/botlya
    install -m 644 "$SCRIPT_DIR/logrotate" /etc/logrotate.d/botlya
else
    echo "crontab/logrotate not next to this script: install them after cloning:" >&2
    echo "  sudo install -m 644 $APP_DIR/deploy/crontab /etc/cron.d/botlya" >&2
    echo "  sudo install -m 644 $APP_DIR/deploy/logrotate /etc/logrotate.d/botlya" >&2
fi

log "Done. Next: from your machine, ssh $DEPLOY_USER@<server-ip> and follow docs/DEPLOY.md (First deploy)."
