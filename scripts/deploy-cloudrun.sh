#!/usr/bin/env bash
#
# deploy-cloudrun.sh — One-command Cloud Run deploy for Agak-Agak.
#
# Usage:
#   ./scripts/deploy-cloudrun.sh
#
# Optional environment overrides:
#   SERVICE_NAME   Cloud Run service name  (default: agak-agak)
#   REGION         Cloud Run region        (default: asia-southeast1)
#
# Reads GEMINI_API_KEY / GEMINI_MODEL / GEMINI_TTS_MODEL from .env when they
# are not already set in the environment. The API key is never echoed or
# printed in any log output.

set -euo pipefail

SERVICE_NAME="${SERVICE_NAME:-agak-agak}"
REGION="${REGION:-asia-southeast1}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

log() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }
err() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$1" >&2; }

# ---------------------------------------------------------------------------
# 1. Load config from .env if not already exported
# ---------------------------------------------------------------------------
load_env_var() {
  local key="$1"
  if [[ -z "${!key:-}" && -f "$PROJECT_ROOT/.env" ]]; then
    local value
    value="$(grep -E "^${key}=" "$PROJECT_ROOT/.env" | tail -n 1 | cut -d '=' -f 2- | tr -d '"' | tr -d "'" || true)"
    if [[ -n "$value" ]]; then
      export "${key}=${value}"
    fi
  fi
}

log "Loading configuration"
load_env_var GEMINI_API_KEY
load_env_var GEMINI_MODEL
load_env_var GEMINI_TTS_MODEL

if [[ -n "${GEMINI_API_KEY:-}" ]]; then
  echo "GEMINI_API_KEY: present (value hidden)"
else
  echo "GEMINI_API_KEY: MISSING — set it in .env or export it before deploying."
  exit 1
fi
echo "GEMINI_MODEL: ${GEMINI_MODEL:-gemini-4-hydrogen (default)}"
echo "GEMINI_TTS_MODEL: ${GEMINI_TTS_MODEL:-gemini-2.5-flash-preview-tts (default)}"
echo "SERVICE_NAME: $SERVICE_NAME"
echo "REGION: $REGION"

# ---------------------------------------------------------------------------
# 2. Validate gcloud auth + active project
# ---------------------------------------------------------------------------
log "Checking gcloud CLI"

if ! command -v gcloud >/dev/null 2>&1; then
  err "gcloud CLI not found."
  echo "Fix: install the Google Cloud SDK — https://cloud.google.com/sdk/docs/install"
  exit 1
fi

if ! gcloud auth list --filter=status:ACTIVE --format="value(account)" 2>/dev/null | grep -q .; then
  err "No active gcloud account found."
  echo "Fix: run  gcloud auth login  (and optionally  gcloud auth application-default login)"
  exit 1
fi
echo "Authenticated as: $(gcloud auth list --filter=status:ACTIVE --format='value(account)' | head -n 1)"

PROJECT_ID="$(gcloud config get-value project 2>/dev/null || true)"
if [[ -z "$PROJECT_ID" || "$PROJECT_ID" == "(unset)" ]]; then
  err "No active Google Cloud project configured."
  echo "Fix: run  gcloud projects list  to see your projects,"
  echo "     then  gcloud config set project YOUR_PROJECT_ID"
  exit 1
fi
echo "Project: $PROJECT_ID"

# Ensure required APIs are enabled (best effort; deploy also enables as needed)
log "Enabling required Google Cloud APIs"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project "$PROJECT_ID" >/dev/null

# ---------------------------------------------------------------------------
# 3. Deploy to Cloud Run
# ---------------------------------------------------------------------------
log "Deploying $SERVICE_NAME to Cloud Run ($REGION)"

ENV_VARS="GEMINI_API_KEY=${GEMINI_API_KEY}"
if [[ -n "${GEMINI_MODEL:-}" ]]; then
  ENV_VARS="${ENV_VARS},GEMINI_MODEL=${GEMINI_MODEL}"
fi
if [[ -n "${GEMINI_TTS_MODEL:-}" ]]; then
  ENV_VARS="${ENV_VARS},GEMINI_TTS_MODEL=${GEMINI_TTS_MODEL}"
fi

gcloud run deploy "$SERVICE_NAME" \
  --source . \
  --region "$REGION" \
  --project "$PROJECT_ID" \
  --allow-unauthenticated \
  --memory 2Gi \
  --cpu 2 \
  --timeout 300 \
  --max-instances 3 \
  --set-env-vars "$ENV_VARS"

# ---------------------------------------------------------------------------
# 4. Print URL + health check
# ---------------------------------------------------------------------------
log "Fetching service URL"
URL="$(gcloud run services describe "$SERVICE_NAME" --region "$REGION" --project "$PROJECT_ID" --format='value(status.url)')"

if [[ -z "$URL" ]]; then
  err "Could not determine the deployed service URL."
  exit 1
fi

printf '\n\033[1;32m🍜 Agak-Agak is live: %s\033[0m\n' "$URL"

log "Health check: $URL/api/health"
HEALTH_OK=false
for attempt in 1 2 3 4 5; do
  if BODY="$(curl -fsS --max-time 15 "$URL/api/health")"; then
    echo "Health response: $BODY"
    HEALTH_OK=true
    break
  fi
  echo "Attempt $attempt failed — retrying in 3s..."
  sleep 3
done

if [[ "$HEALTH_OK" == true ]]; then
  printf '\033[1;32m✅ Deploy complete and healthy.\033[0m\n'
else
  err "Service deployed but health check failed. Inspect logs with:"
  echo "  gcloud run services logs read $SERVICE_NAME --region $REGION --limit 50"
  exit 1
fi