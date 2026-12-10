#!/bin/bash
# VibeStream Mac preflight: verifies every tool the quick start needs and
# prints the ONE free install command for anything missing. Safe to re-run.
#   bash scripts/mac-check.sh

missing=0

say_ok()   { printf "  ok    %s\n" "$1"; }
say_miss() { printf "  MISS  %s\n     -> %s\n" "$1" "$2"; missing=$((missing+1)); }

echo "VibeStream Mac check"
echo "--------------------"

# 1. Xcode Command Line Tools (also provides git on a fresh Mac)
if xcode-select -p >/dev/null 2>&1; then
  say_ok "Xcode Command Line Tools ($(xcode-select -p))"
else
  say_miss "Xcode Command Line Tools" "xcode-select --install"
fi

# 2. git
if command -v git >/dev/null 2>&1; then
  say_ok "git $(git --version | awk '{print $3}')"
else
  say_miss "git" "xcode-select --install"
fi

# 3. Homebrew (used by the other install commands)
if command -v brew >/dev/null 2>&1; then
  say_ok "Homebrew $(brew --version | head -1 | awk '{print $2}')"
else
  say_miss "Homebrew" '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
fi

# 4. Node.js >= 22.12 (npm ships with it; npm is all this repo needs)
if command -v node >/dev/null 2>&1; then
  if node -e 'const [m,n]=process.versions.node.split(".").map(Number); process.exit(m>22 || m===22&&n>=12 ? 0:1)'; then
    say_ok "node $(node --version) + npm $(npm --version)"
  else
    say_miss "node >= 22.12 (found $(node --version))" "brew install node"
  fi
else
  say_miss "node + npm" "brew install node"
fi

# 5. Docker Desktop installed AND running (compose stack: postgres/redis/livekit)
if command -v docker >/dev/null 2>&1; then
  if docker info >/dev/null 2>&1; then
    say_ok "docker $(docker --version | awk '{print $3}' | tr -d ',') (running)"
  else
    say_miss "docker is installed but NOT running" "open -a Docker   # wait for the whale icon to go steady, then re-run this check"
  fi
else
  say_miss "Docker Desktop" "brew install --cask docker"
fi

# 6. Rust + cargo (only needed for the native desktop broadcaster)
if command -v cargo >/dev/null 2>&1; then
  say_ok "rust $(rustc --version | awk '{print $2}')"
else
  say_miss "rust/cargo (desktop app only)" "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
fi

echo "--------------------"
if [ "$missing" -eq 0 ]; then
  echo "All set. Next:"
  echo "  cd \$HOME/VibeStream && npm ci"
  echo "  cd \$HOME/VibeStream && docker compose up -d livekit"
  echo "  cd \$HOME/VibeStream && npm run dev:realtime"
  echo "  cd \$HOME/VibeStream && npm run dev:web        # http://localhost:3000"
else
  echo "$missing item(s) missing. Run the command under each MISS line above, then re-run this script."
fi
