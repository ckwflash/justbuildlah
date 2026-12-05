#!/usr/bin/env bash
# =============================================================================
# JioSync — one-command deploy to Google Cloud Run
#
# Builds the container from source (Cloud Build) and deploys the Express +
# React service to Cloud Run in asia-southeast1 (Singapore).
#
# Usage:
#   ./scripts/deploy-cloudrun.sh [--project PROJECT_ID] [--region REGION]
#                                [--service NAME]
#
# Optional env vars forwarded to the service when set (shell environment wins
# over ./.env; values are NEVER printed by this script):
#   GEMINI_API_KEY  GEMINI_MODEL  TELEGRAM_BOT_TOKEN  TELEGRAM_WEBHOOK_SECRET
#
# When it finishes, the script prints the live Cloud Run URL and the exact
# Telegram setWebhook command to connect a real @BotFather bot.
#
# Secrets live in your shell or .env (gitignored) — never in the repo.
# For production-grade handling, prefer Google Secret Manager.
# =============================================================================
set -euo pipefail

# ---------------------------------------------------------------------------
# Configuration (overridable via flags)
# ---------------------------------------------------------------------------
SERVICE="jiosync"
REGION="asia-southeast1"
PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-}"

ENV_KEYS=(GEMINI_API_KEY GEMINI_MODEL TELEGRAM_BOT_TOKEN TELEGRAM_WEBHOOK_SECRET)
DELIM="@"   # gcloud custom delimiter: --set-env-vars^@^KEY=VAL@KEY2=VAL2

usage() {
  cat <<'EOF'
JioSync — one-command Cloud Run deploy

Usage:
  ./scripts/deploy-cloudrun.sh [--project PROJECT_ID] [--region REGION] [--service NAME]

Flags:
  --project   Google Cloud project ID (default: GOOGLE_CLOUD_PROJECT or gcloud config)
  --region    Cloud Run region (default: asia-southeast1)
  --service   Cloud Run service name (default: jiosync)

Optional env vars (from your shell or ./.env) forwarded to the service:
  GEMINI_API_KEY, GEMINI_MODEL, TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET

Secrets are never printed by this script.
EOF
}

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '    \033[33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\n\033[31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------------------
# Args
# ---------------------------------------------------------------------------
while [[ $# -gt 0 ]]; do
  case "$1" in
    --project) [[ $# -ge 2 ]] || die "--project needs a value"; PROJECT_ID="$2"; shift 2 ;;
    --region)  [[ $# -ge 2 ]] || die "--region needs a value";  REGION="$2";  shift 2 ;;
    --service) [[ $# -ge 2 ]] || die "--service needs a value"; SERVICE="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

# ---------------------------------------------------------------------------
# Run from the repo root so `--source .` and ./.env resolve correctly
# ---------------------------------------------------------------------------
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
[[ -f Dockerfile ]] || die "Dockerfile not found — run this script from a JioSync checkout."

# ---------------------------------------------------------------------------
# Preflight
# ---------------------------------------------------------------------------
step "Preflight checks"

command -v gcloud >/dev/null 2>&1 \
  || die "gcloud CLI not found. Install it: https://cloud.google.com/sdk/docs/install"

ACCOUNT="$(gcloud config get-value account 2>/dev/null || true)"
[[ -n "$ACCOUNT" ]] || die "gcloud is not authenticated. Run: gcloud auth login"
info "Authenticated as: $ACCOUNT"

if [[ -z "$PROJECT_ID" ]]; then
  PROJECT_ID="$(gcloud config get-value project 2>/dev/null || true)"
fi
PROJECT_ID="${PROJECT_ID//[$'\t\r\n ']/}"
[[ -n "$PROJECT_ID" ]] \
  || die "No Cloud project set. Run \`gcloud config set project YOUR_PROJECT_ID\`, export GOOGLE_CLOUD_PROJECT, or pass --project."
gcloud projects describe "$PROJECT_ID" --format='value(projectId)' >/dev/null 2>&1 \
  || die "Project '$PROJECT_ID' not found (or you lack access)."
info "Project: $PROJECT_ID · Region: $REGION · Service: $SERVICE"

step "Enabling required APIs (idempotent)"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  --project "$PROJECT_ID" --quiet

# ---------------------------------------------------------------------------
# Collect env vars to forward — from the environment first, then ./.env.
# Values are never echoed; only key names are reported.
# ---------------------------------------------------------------------------
step "Collecting env vars to forward (values are never printed)"

# Read one KEY=value pair from ./.env without echoing it. Handles optional
# `export ` prefixes and single/double quotes around the value.
dotenv_get() {
  local key="$1" line
  [[ -f .env ]] || return 0
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" .env 2>/dev/null | tail -n 1 || true)"
  [[ -n "$line" ]] || return 0
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  line="${line%\'}"; line="${line#\'}"
  printf '%s' "$line"
}

env_args=()
forwarded=0
BOT_TOKEN=""
WEBHOOK_SECRET=""

for key in "${ENV_KEYS[@]}"; do
  val="${!key:-}"
  src="environment"
  if [[ -z "$val" ]]; then
    val="$(dotenv_get "$key")"
    [[ -n "$val" ]] && src=".env"
  fi
  if [[ -z "$val" ]]; then
    printf '    %-26s not set (skipped)\n' "$key"
    continue
  fi
  if [[ "$val" == *"$DELIM"* ]]; then
    warn "$key contains '$DELIM' and was NOT forwarded. Set it manually afterwards:"
    warn "  gcloud run services update $SERVICE --region $REGION --update-env-vars ${key}=..."
    continue
  fi
  case "$key" in
    TELEGRAM_BOT_TOKEN)      BOT_TOKEN="$val" ;;
    TELEGRAM_WEBHOOK_SECRET) WEBHOOK_SECRET="$val" ;;
  esac
  printf '    %-26s forwarded (from %s)\n' "$key" "$src"
  env_args+=("${key}=${val}")
  forwarded=$((forwarded + 1))
done
info "$forwarded of ${#ENV_KEYS[@]} optional env vars will be set on the service."

# ---------------------------------------------------------------------------
# Deploy (source build via Cloud Build, then Cloud Run)
# ---------------------------------------------------------------------------
step "Deploying to Cloud Run (first build takes a few minutes)"

CMD=(
  gcloud run deploy "$SERVICE"
  --project "$PROJECT_ID"
  --region "$REGION"
  --source .
  --allow-unauthenticated
  --quiet
)
if [[ ${#env_args[@]} -gt 0 ]]; then
  env_string="$(IFS="$DELIM"; echo "${env_args[*]}")"
  CMD+=("--set-env-vars^${DELIM}^${env_string}")
fi
"${CMD[@]}"

# ---------------------------------------------------------------------------
# Result: URL + health check + Telegram webhook command
# ---------------------------------------------------------------------------
step "Fetching service URL"
SERVICE_URL="$(gcloud run services describe "$SERVICE" \
  --project "$PROJECT_ID" --region "$REGION" \
  --format='value(status.url)')"
[[ -n "$SERVICE_URL" ]] || die "Could not read the service URL — check the Cloud Console."

if command -v curl >/dev/null 2>&1; then
  code="$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$SERVICE_URL" || true)"
  if [[ "$code" =~ ^2 ]]; then
    info "Health check: HTTP $code — service is up."
  else
    warn "Health check returned HTTP ${code:-none}; the service may still be warming up."
  fi
fi

printf '\n'
printf '\033[1m  JioSync is live:\033[0m %s\n' "$SERVICE_URL"

step "Connect a real Telegram bot (@BotFather)"
if [[ -n "$BOT_TOKEN" ]]; then
  info "Run this (note: it contains your bot token — keep the terminal private):"
  printf '\n'
  printf '    https://api.telegram.org/bot%s/setWebhook?url=%s/api/telegram/webhook\n' \
    "$BOT_TOKEN" "$SERVICE_URL"
else
  info "TELEGRAM_BOT_TOKEN was not set, so substitute <YOUR_BOT_TOKEN> from @BotFather:"
  printf '\n'
  printf '    https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=%s/api/telegram/webhook\n' \
    "$SERVICE_URL"
fi
printf '\n'
info "Open the URL in a browser or: curl -s \"<the url above>\" — expect {\"ok\":true}."
if [[ -n "$WEBHOOK_SECRET" ]]; then
  info "TELEGRAM_WEBHOOK_SECRET is set: append &secret_token=<the same value> to the"
  info "setWebhook URL so Telegram sends it back as the X-Telegram-Bot-Api-Secret-Token header."
fi
info "Bot commands (optional, one call):"
info "  curl -s \"https://api.telegram.org/bot<BOT_TOKEN>/setMyCommands\" -H 'Content-Type: application/json' \\"
info "    -d '{\"commands\":[{\"command\":\"jiosync\",\"description\":\"Plan the trip from chat text, voice notes or screenshots\"},{\"command\":\"status\",\"description\":\"Current consensus: dates, budget, readiness\"},{\"command\":\"conflicts\",\"description\":\"Open conflicts with message citations\"},{\"command\":\"poll\",\"description\":\"Turn the top conflict into a Telegram poll\"},{\"command\":\"compromise\",\"description\":\"Draft grounded compromise options\"}]}'"

step "Done.lah"
