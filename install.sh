#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

DOCKER_CMD=(docker)
SUDO=""
if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
fi

info() { printf '[+] %s\n' "$*"; }
warn() { printf '[!] %s\n' "$*"; }
err()  { printf '[x] %s\n' "$*" >&2; }

rand_hex() {
  local bytes="${1:-32}"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c "import secrets; print(secrets.token_hex($bytes))"
  else
    od -An -N"$bytes" -tx1 /dev/urandom | tr -d ' \n'
    echo
  fi
}

docker_reachable() {
  "${DOCKER_CMD[@]}" info >/dev/null 2>&1
}

try_alternate_sockets_and_contexts() {
  # 1. check rootless docker socket on linux
  local uid runtime_sock
  uid="$(id -u)"
  runtime_sock="${XDG_RUNTIME_DIR:-/run/user/${uid}}/docker.sock"
  if [ -S "$runtime_sock" ]; then
    if DOCKER_HOST="unix://${runtime_sock}" docker info >/dev/null 2>&1; then
      export DOCKER_HOST="unix://${runtime_sock}"
      DOCKER_CMD=(docker)
      info "connected via rootless docker socket (${DOCKER_HOST})"
      return 0
    fi
  fi

  # 2. check existing non-default docker contexts
  local ctx
  for ctx in desktop-linux orbstack colima rancher-desktop rootless; do
    if docker context inspect "$ctx" >/dev/null 2>&1; then
      if docker --context "$ctx" info >/dev/null 2>&1; then
        DOCKER_CMD=(docker --context "$ctx")
        info "connected via docker context '${ctx}'"
        return 0
      fi
    fi
  done

  return 1
}

try_sudo_docker() {
  if [ -n "$SUDO" ] && "$SUDO" docker info >/dev/null 2>&1; then
    DOCKER_CMD=("$SUDO" docker)
    warn "docker daemon is running, but '${USER:-current user}' lacks permission on /var/run/docker.sock"
    info "continuing this install with '${SUDO} docker'"
    if getent group docker >/dev/null 2>&1 && ! id -nG 2>/dev/null | grep -qw docker; then
      info "adding '${USER}' to the 'docker' group for future runs (log out and back in to take effect)"
      "$SUDO" usermod -aG docker "$USER" >/dev/null 2>&1 || true
    fi
    return 0
  fi
  return 1
}

start_docker_daemon() {
  local os
  os="$(uname -s)"

  if [ "$os" = "Darwin" ]; then
    if [ -d "/Applications/OrbStack.app" ] || command -v orb >/dev/null 2>&1; then
      info "starting orbstack..."
      (command -v orb >/dev/null 2>&1 && orb start) || open -a OrbStack || true
    elif [ -d "/Applications/Docker.app" ]; then
      info "starting docker desktop..."
      open -a Docker || true
    elif command -v colima >/dev/null 2>&1; then
      info "starting colima..."
      colima start || true
    else
      return 1
    fi
    return 0
  fi

  if [ "$os" = "Linux" ]; then
    # rootless systemd user unit first (no sudo required)
    if command -v systemctl >/dev/null 2>&1 && systemctl --user list-unit-files 2>/dev/null | grep -q '^docker\.service'; then
      info "starting user-level rootless docker service..."
      systemctl --user start docker.service || true
      return 0
    fi

    # standard systemd daemon
    if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
      info "starting docker daemon via systemd (${SUDO:+$SUDO }systemctl start docker)..."
      ${SUDO:+$SUDO} systemctl reset-failed docker.service docker.socket >/dev/null 2>&1 || true
      ${SUDO:+$SUDO} systemctl start docker.socket >/dev/null 2>&1 || true
      ${SUDO:+$SUDO} systemctl enable --now docker.service >/dev/null 2>&1 || ${SUDO:+$SUDO} systemctl start docker >/dev/null 2>&1 || true
      return 0
    fi

    # sysvinit / wsl2 without systemd
    if command -v service >/dev/null 2>&1; then
      info "starting docker daemon via service (${SUDO:+$SUDO }service docker start)..."
      ${SUDO:+$SUDO} service docker start || true
      return 0
    fi

    # openrc (alpine / gentoo)
    if command -v rc-service >/dev/null 2>&1; then
      info "starting docker daemon via openrc..."
      ${SUDO:+$SUDO} rc-service docker start || true
      return 0
    fi
  fi

  return 1
}

diagnose_linux_docker_failure() {
  local logs=""
  if command -v journalctl >/dev/null 2>&1; then
    logs="$(${SUDO:+$SUDO} journalctl -u docker.service -n 25 --no-pager 2>/dev/null || true)"
  fi

  if printf '%s' "$logs" | grep -qiE 'Could not fetch rule set generation id|nf_tables.*Operation not permitted|failed to create NAT chain DOCKER'; then
    echo
    err "dockerd failed because this host cannot access netfilter / nf_tables (even as root)."
    local kver
    kver="$(uname -r)"
    if [ ! -d "/lib/modules/${kver}" ]; then
      err "kernel modules for running kernel '${kver}' are missing (common after a pacman kernel upgrade without rebooting)."
      err "fix: reboot this machine so the installed kernel matches /lib/modules, then rerun ./install.sh."
    elif command -v systemd-detect-virt >/dev/null 2>&1 && systemd-detect-virt --container >/dev/null 2>&1; then
      local virt
      virt="$(systemd-detect-virt --container 2>/dev/null || echo container)"
      err "detected containerised environment (${virt}): unprivileged containers block netfilter/cap_net_admin for dockerd."
      err "fix: enable nesting/cap_net_admin on the host (e.g. proxmox lxc nesting=1) or run artex locally (option 2)."
    else
      err "common causes on linux:"
      err "  1) cap_net_admin is stripped (unprivileged container, user namespace, or lsm/apparmor/selinux restriction)."
      err "     check with: grep -E 'CapEff|CapBnd' /proc/self/status && systemd-detect-virt"
      err "  2) kernel was upgraded without a reboot, or nf_tables kernel module is unavailable."
      err "     check with: sudo modprobe nf_tables && ls /lib/modules/\$(uname -r)"
      err "  3) hardened sysctl / firewalld / nftables conflict; if on a vm/bare metal, try rebooting or switching to rootless docker."
    fi
    return 0
  fi

  return 1
}

ensure_docker_daemon() {
  # already reachable?
  if docker_reachable; then
    return 0
  fi

  # maybe running on a rootless socket or alternate context?
  if try_alternate_sockets_and_contexts; then
    return 0
  fi

  # maybe already running, just needs sudo for /var/run/docker.sock?
  if try_sudo_docker; then
    return 0
  fi

  # attempt to start the docker daemon automatically
  warn "docker daemon is not running; attempting to start it..."
  if start_docker_daemon; then
    local attempt
    for attempt in $(seq 1 15); do
      if docker_reachable; then
        info "docker daemon is now ready"
        return 0
      fi
      if try_alternate_sockets_and_contexts; then
        return 0
      fi
      if [ "$attempt" -ge 3 ] && [ -S /var/run/docker.sock ] && [ ! -w /var/run/docker.sock ]; then
        if try_sudo_docker; then
          return 0
        fi
      fi
      # bail early if systemd already marked docker.service failed
      if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
        local st
        st="$(systemctl is-active docker.service 2>/dev/null || true)"
        if [ "$st" = "failed" ]; then
          break
        fi
      fi
      sleep 1
    done
  fi

  # still unreachable — report diagnostics and exact remediation commands
  warn "the docker engine is not reachable:"
  docker version 2>&1 | sed 's/^/      /' || true

  if [ "$(uname -s)" = "Linux" ]; then
    if ! diagnose_linux_docker_failure; then
      echo
      err "could not connect to or start the docker daemon."
      err "try running:"
      err "  sudo journalctl -xeu docker.service"
      err "  sudo systemctl enable --now docker"
      err "  sudo usermod -aG docker \"\$USER\" && newgrp docker"
      if grep -qi microsoft /proc/version 2>/dev/null; then
        err "  (on wsl2 without systemd: sudo service docker start, or enable wsl integration in docker desktop)"
      fi
    fi
  elif [ "$(uname -s)" = "Darwin" ]; then
    echo
    err "start docker desktop, orbstack, or colima, wait until it finishes booting, then rerun ./install.sh"
  fi

  # offer immediate fallback to local install when running interactively
  if [ -t 0 ]; then
    echo
    local fallback
    read -r -p "run locally without docker instead? [y/N]: " fallback || fallback="n"
    case "$fallback" in
      y|Y|yes|YES)
        install_local
        exit 0
        ;;
    esac
  fi

  exit 1
}

ensure_env_file() {
  if [ ! -f .env ]; then
    if [ -f .env.example ]; then
      cp .env.example .env
      info "created .env from .env.example"
    else
      touch .env
    fi
  fi

  # ensure POSTGRES_PASSWORD is set
  if ! grep -qE '^POSTGRES_PASSWORD=.+' .env; then
    local pg_pass
    pg_pass="$(rand_hex 24)"
    if grep -q '^POSTGRES_PASSWORD=' .env; then
      sed -i.bak "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${pg_pass}|" .env && rm -f .env.bak
    else
      printf 'POSTGRES_PASSWORD=%s\n' "$pg_pass" >> .env
    fi
    info "generated POSTGRES_PASSWORD in .env"
  fi

  # ensure ARTEX_RUNNER_TOKEN is set
  if ! grep -qE '^ARTEX_RUNNER_TOKEN=.+' .env; then
    local runner_token
    runner_token="$(rand_hex 32)"
    if grep -q '^ARTEX_RUNNER_TOKEN=' .env; then
      sed -i.bak "s|^ARTEX_RUNNER_TOKEN=.*|ARTEX_RUNNER_TOKEN=${runner_token}|" .env && rm -f .env.bak
    else
      printf 'ARTEX_RUNNER_TOKEN=%s\n' "$runner_token" >> .env
    fi
    info "generated ARTEX_RUNNER_TOKEN in .env"
  fi
}

install_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    err "docker cli not found. install docker engine or docker desktop first: https://docs.docker.com/get-docker/"
    exit 1
  fi
  if ! docker compose version >/dev/null 2>&1; then
    err "docker compose plugin not found. install docker-compose-plugin and rerun ./install.sh"
    exit 1
  fi
  info "docker and docker compose detected"

  ensure_docker_daemon

  if ! "${DOCKER_CMD[@]}" buildx version >/dev/null 2>&1; then
    err "docker buildx plugin is required (install docker-buildx-plugin / docker-buildx)"
    exit 1
  fi

  ensure_env_file

  if [ ! -f docker-compose.yml ]; then
    warn "docker-compose.yml not found in $(pwd) (this workspace is running the node.js build)."
    info "run './install.sh' and choose option 2 for local install, or run 'npm install && npm run dev'."
    exit 1
  fi

  local compose_files=(-f docker-compose.yml)
  if [ -f docker-compose.desktop.yml ]; then
    local server_os
    server_os="$("${DOCKER_CMD[@]}" info --format '{{.OperatingSystem}}' 2>/dev/null || true)"
    if printf '%s' "$server_os" | grep -qiE 'Docker Desktop|OrbStack'; then
      compose_files+=(-f docker-compose.desktop.yml)
      info "detected ${server_os}; adding docker-compose.desktop.yml overlay"
    fi
  fi

  info "building artex and artex-runner images..."
  "${DOCKER_CMD[@]}" compose "${compose_files[@]}" build artex artex-runner

  info "building worker and egress-proxy sandbox images..."
  "${DOCKER_CMD[@]}" compose "${compose_files[@]}" --profile build-only build artex-worker artex-egress-proxy

  info "starting artex stack..."
  "${DOCKER_CMD[@]}" compose "${compose_files[@]}" up -d

  info "artex is starting. open http://localhost:8787"
  info "retrieve your one-time setup token with: ${DOCKER_CMD[*]} compose logs artex | grep 'Setup token'"
}

install_local() {
  if [ -f go.mod ] && command -v go >/dev/null 2>&1; then
    info "go checkout detected; building artex locally..."
    if [ -x ./build.sh ]; then
      ./build.sh
    else
      go build -o artex ./cmd/artex
    fi
    info "build complete. run ./artex to start."
  elif [ -f package.json ] && command -v npm >/dev/null 2>&1; then
    info "node.js workspace detected; installing dependencies and building..."
    npm install
    npm run build
    info "build complete. starting artex on http://0.0.0.0:3000..."
    npm run dev
  else
    err "neither go (with go.mod) nor node.js/npm (with package.json) was found."
    exit 1
  fi
}

main() {
  echo "=============================="
  echo "  artex install"
  echo "  1) all-docker install"
  echo "  2) run locally"
  echo "=============================="
  local choice
  read -r -p "choose [1]: " choice || choice="1"
  choice="${choice:-1}"

  case "$choice" in
    1) install_docker ;;
    2) install_local ;;
    *)
      err "invalid choice: ${choice}"
      exit 1
      ;;
  esac
}

main "$@"
