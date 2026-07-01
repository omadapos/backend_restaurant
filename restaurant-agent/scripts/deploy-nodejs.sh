#!/usr/bin/env bash
# =============================================================================
# deploy-nodejs.sh — Deploy / redeploy de la app Node.js
#
# Uso:
#   bash scripts/deploy-nodejs.sh               # deploy local (ya clonado)
#   bash scripts/deploy-nodejs.sh --repo <URL>  # clona y hace deploy
#
# Prerrequisito: el VPS ya debe estar configurado con setup-nodejs-vps.sh
# =============================================================================
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'
BOLD='\033[1m'; NC='\033[0m'

info()    { echo -e "${GREEN}[INFO]${NC} $*"; }
warn()    { echo -e "${YELLOW}[WARN]${NC} $*"; }
error()   { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }
section() { echo -e "\n${CYAN}${BOLD}━━━ $* ━━━${NC}"; }
ok()      { echo -e "${GREEN}  ✓${NC} $*"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
APP_NAME="${APP_NAME:-call-system}"
REPO_URL=""
DEPLOY_DIR="${PROJECT_DIR}"

# Parsear argumentos
while [[ $# -gt 0 ]]; do
    case $1 in
        --repo)   REPO_URL="$2"; shift 2 ;;
        --dir)    DEPLOY_DIR="$2"; shift 2 ;;
        --name)   APP_NAME="$2"; shift 2 ;;
        *) error "Argumento desconocido: $1" ;;
    esac
done

# =============================================================================
# PASO 1: Clonar repositorio (si se pasa --repo)
# =============================================================================
if [[ -n "$REPO_URL" ]]; then
    section "Clonando repositorio"

    if [[ -d "${DEPLOY_DIR}/.git" ]]; then
        info "Repositorio ya existe. Haciendo pull..."
        git -C "${DEPLOY_DIR}" fetch origin
        git -C "${DEPLOY_DIR}" reset --hard origin/main 2>/dev/null \
            || git -C "${DEPLOY_DIR}" reset --hard origin/master
        ok "Código actualizado"
    else
        git clone "${REPO_URL}" "${DEPLOY_DIR}"
        ok "Repositorio clonado en ${DEPLOY_DIR}"
    fi
fi

cd "${DEPLOY_DIR}"

# =============================================================================
# PASO 2: Verificar .env
# =============================================================================
section "Verificando .env"

if [[ ! -f ".env" ]]; then
    if [[ -f ".env.example" ]]; then
        warn ".env no encontrado. Copia .env.example:"
        echo ""
        echo "  cp .env.example .env && nano .env"
        echo ""
        error "Configura .env antes de hacer deploy."
    else
        error ".env no encontrado y no hay .env.example. Crea el archivo .env manualmente."
    fi
fi

# Verificar variables obligatorias
MISSING=()
for VAR in OPENAI_API_KEY TELNYX_API_KEY PORT; do
    grep -q "^${VAR}=" .env || MISSING+=("$VAR")
done

if [[ ${#MISSING[@]} -gt 0 ]]; then
    error ".env incompleto. Faltan: ${MISSING[*]}"
fi

ok ".env válido"

# =============================================================================
# PASO 3: Instalar dependencias Node.js
# =============================================================================
section "Instalando dependencias"

if [[ ! -f "package.json" ]]; then
    error "No se encontró package.json en ${DEPLOY_DIR}"
fi

# Preferir pnpm si está disponible, si no npm
if command -v pnpm &>/dev/null; then
    pnpm install --frozen-lockfile --prod 2>/dev/null \
        || pnpm install --prod
    ok "Dependencias instaladas (pnpm)"
else
    npm install --omit=dev --silent
    ok "Dependencias instaladas (npm)"
fi

# =============================================================================
# PASO 4: Build (si existe script build en package.json)
# =============================================================================
section "Build"

if node -e "require('./package.json').scripts?.build" &>/dev/null 2>&1; then
    if command -v pnpm &>/dev/null; then
        pnpm run build
    else
        npm run build
    fi
    ok "Build completado"
else
    info "No hay script 'build' en package.json. Saltando."
fi

# =============================================================================
# PASO 5: Crear/actualizar ecosystem.config.js para PM2
# =============================================================================
section "Actualizando ecosystem.config.js"

# Detectar entry point automáticamente
ENTRY_POINT="index.js"
for CANDIDATE in index.js src/index.js server.js app.js main.js; do
    [[ -f "$CANDIDATE" ]] && { ENTRY_POINT="$CANDIDATE"; break; }
done
info "Entry point detectado: ${ENTRY_POINT}"

mkdir -p /var/log/pm2

cat > ecosystem.config.js <<PM2
module.exports = {
  apps: [{
    name: '${APP_NAME}',
    script: './${ENTRY_POINT}',
    instances: 1,        // WebSocket stateful: NO escalar horizontalmente
    exec_mode: 'fork',

    env: {
      NODE_ENV: 'production',
      UV_THREADPOOL_SIZE: '64',
    },

    max_memory_restart: '512M',
    restart_delay: 3000,
    max_restarts: 10,
    min_uptime: '10s',

    out_file: '/var/log/pm2/${APP_NAME}-out.log',
    error_file: '/var/log/pm2/${APP_NAME}-err.log',
    merge_logs: true,
    log_date_format: 'YYYY-MM-DD HH:mm:ss.SSS',
  }]
};
PM2

ok "ecosystem.config.js generado (entry: ${ENTRY_POINT})"

# =============================================================================
# PASO 5b: Configurar pm2-logrotate si está instalado
# =============================================================================
if pm2 list 2>/dev/null | grep -q "pm2-logrotate"; then
    pm2 set pm2-logrotate:max_size   10M
    pm2 set pm2-logrotate:retain     7
    pm2 set pm2-logrotate:compress   true
    pm2 set pm2-logrotate:dateFormat YYYY-MM-DD_HH-mm
    ok "pm2-logrotate actualizado (10MB/archivo, 7 días)"
else
    pm2 install pm2-logrotate --silent 2>/dev/null || true
    pm2 set pm2-logrotate:max_size   10M
    pm2 set pm2-logrotate:retain     7
    pm2 set pm2-logrotate:compress   true
    ok "pm2-logrotate instalado y configurado"
fi

# =============================================================================
# PASO 6: Restart con PM2 (zero-downtime si ya corre)
# =============================================================================
section "Reiniciando app con PM2"

mkdir -p /var/log/pm2

if pm2 list | grep -q "${APP_NAME}"; then
    pm2 reload "${APP_NAME}" --update-env
    ok "App recargada (zero-downtime reload)"
else
    pm2 start ecosystem.config.js
    pm2 save
    ok "App iniciada con PM2"
fi

# Esperar a que arranque
sleep 3

if pm2 list | grep "${APP_NAME}" | grep -q "online"; then
    ok "App en estado: online"
else
    warn "App no está 'online'. Revisa: pm2 logs ${APP_NAME} --lines 50"
fi

# =============================================================================
# PASO 7: Verificar health check
# =============================================================================
section "Health check"

PORT=$(grep "^PORT=" .env | cut -d= -f2 | tr -d '"' || echo "3000")

sleep 2
HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
    "http://localhost:${PORT}/health" --max-time 5 || echo "000")

if [[ "$HTTP_STATUS" == "200" ]]; then
    ok "Health check OK (HTTP ${HTTP_STATUS})"
elif [[ "$HTTP_STATUS" == "000" ]]; then
    warn "Health check no respondió. La app puede estar iniciando aún."
    warn "Prueba manual: curl http://localhost:${PORT}/health"
else
    warn "Health check devolvió HTTP ${HTTP_STATUS}. Revisa logs."
fi

# =============================================================================
# RESUMEN
# =============================================================================
echo ""
echo -e "${GREEN}${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${GREEN}${BOLD}  ✓  Deploy completado${NC}"
echo -e "${GREEN}${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
echo -e "  ${BOLD}Comandos de monitoreo:${NC}"
echo -e "    pm2 logs ${APP_NAME} --lines 100    # logs recientes"
echo -e "    pm2 logs ${APP_NAME}                # logs en tiempo real"
echo -e "    pm2 monit                           # dashboard"
echo -e "    pm2 show ${APP_NAME}                # info completa del proceso"
echo ""
echo -e "  ${BOLD}Próximo paso:${NC}"
echo -e "    bash scripts/validate-nodejs.sh     # validación completa"
echo ""
