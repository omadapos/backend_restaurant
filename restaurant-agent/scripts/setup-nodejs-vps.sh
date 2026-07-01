#!/usr/bin/env bash
# =============================================================================
# setup-nodejs-vps.sh — VPS Ubuntu 22.04 para sistema de llamadas en tiempo real
#
# Stack:
#   - Node.js 20 LTS  (servidor principal)
#   - OpenAI Realtime API (WebSocket outbound)
#   - Telnyx Media Streams (WebSocket inbound)
#   - nginx (reverse proxy + terminación SSL/WSS)
#   - PM2 (process manager)
#   - Let's Encrypt (HTTPS obligatorio para WSS)
#
# Uso: sudo bash scripts/setup-nodejs-vps.sh
# =============================================================================
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'
BOLD='\033[1m'; NC='\033[0m'

info()    { echo -e "${GREEN}[INFO]${NC} $*"; }
warn()    { echo -e "${YELLOW}[WARN]${NC} $*"; }
error()   { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }
section() { echo -e "\n${CYAN}${BOLD}━━━ $* ━━━${NC}"; }
ok()      { echo -e "${GREEN}  ✓${NC} $*"; }

[[ $EUID -ne 0 ]] && error "Ejecuta como root: sudo bash $0"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
NODE_VERSION="20"
APP_PORT="3000"
APP_NAME="call-system"

# =============================================================================
# Datos iniciales
# =============================================================================
section "Configuración inicial"

PUBLIC_IP=$(curl -s --max-time 5 https://api.ipify.org \
         || curl -s --max-time 5 https://ifconfig.me \
         || echo "DESCONOCIDA")

echo ""
echo -e "  IP pública detectada: ${CYAN}${PUBLIC_IP}${NC}"
echo ""
read -rp "  Dominio del servidor (ej: calls.miempresa.com): " DOMAIN
read -rp "  Email para Let's Encrypt: "                         LE_EMAIL
echo ""
read -rp "  OPENAI_API_KEY (sk-...): "                          OPENAI_API_KEY
read -rsp "  OPENAI_API_KEY (confirmación): "                   OPENAI_API_KEY2
echo ""
read -rp "  TELNYX_API_KEY (KEY..._): "                         TELNYX_API_KEY
echo ""
read -rp "  Puerto de la app Node.js [default: 3000]: "         INPUT_PORT
APP_PORT="${INPUT_PORT:-3000}"

[[ -z "$DOMAIN" ]]         && error "Dominio requerido."
[[ -z "$LE_EMAIL" ]]       && error "Email requerido."
[[ -z "$OPENAI_API_KEY" ]] && error "OPENAI_API_KEY requerida."
[[ "$OPENAI_API_KEY" != "$OPENAI_API_KEY2" ]] && error "Las API keys no coinciden."

echo ""
echo -e "${YELLOW}Asegúrate de que el DNS de '${DOMAIN}' apunte a ${PUBLIC_IP}.${NC}"
read -rp "  ¿DNS ya configurado? [s/N]: " DNS_OK
[[ "${DNS_OK,,}" != "s" ]] && error "Configura el DNS primero y vuelve a ejecutar."

# =============================================================================
# 1. PAQUETES BASE
# =============================================================================
section "1. Instalando paquetes base"

apt-get update -q
apt-get install -y -q \
    curl git build-essential python3 python3-pip \
    nginx certbot python3-certbot-nginx \
    ufw htop net-tools

ok "Paquetes base instalados"

# =============================================================================
# 2. NODE.JS 20 LTS (via NodeSource)
# =============================================================================
section "2. Instalando Node.js ${NODE_VERSION} LTS"

if command -v node &>/dev/null && [[ "$(node -v)" == v${NODE_VERSION}* ]]; then
    ok "Node.js $(node -v) ya instalado"
else
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_VERSION}.x" | bash -
    apt-get install -y -q nodejs
    ok "Node.js $(node -v) instalado"
fi

# pnpm como alternativa a npm
npm install -g pnpm pm2 --quiet
ok "pnpm y PM2 instalados globalmente"

# =============================================================================
# 3. LÍMITES DEL SISTEMA
# =============================================================================
section "3. Ajustando límites del sistema"

# Aumentar file descriptors
cat > /etc/security/limits.d/99-nodejs-realtime.conf <<'LIMITS'
# Límites para Node.js en producción (WebSocket + audio streaming)
*    soft nofile 65535
*    hard nofile 65535
root soft nofile 65535
root hard nofile 65535
LIMITS

# Persistir en PAM
grep -qxF 'session required pam_limits.so' /etc/pam.d/common-session \
    || echo 'session required pam_limits.so' >> /etc/pam.d/common-session

# Variables de entorno del sistema para Node
cat > /etc/environment.d/nodejs.conf <<'NODEENV'
NODE_ENV=production
UV_THREADPOOL_SIZE=64
NODEENV

ok "Límites del sistema configurados (nofile=65535, UV_THREADPOOL_SIZE=64)"

# =============================================================================
# 4. OPTIMIZACIÓN DE RED (crítico para baja latencia)
# =============================================================================
section "4. Optimizando red para WebSockets y baja latencia"

cat > /etc/sysctl.d/99-realtime-websocket.conf <<'SYSCTL'
# ── WebSocket / conexiones concurrentes ──────────────────────────────────────
net.core.somaxconn           = 65535
net.ipv4.tcp_max_syn_backlog = 4096
net.core.netdev_max_backlog  = 5000

# ── Rango de puertos efímeros (más conexiones salientes a OpenAI/Telnyx) ─────
net.ipv4.ip_local_port_range = 1024 65000

# ── Reutilización de sockets TIME_WAIT (reduce latencia en reconexiones) ─────
net.ipv4.tcp_tw_reuse = 1

# ── TCP Fast Open: elimina RTT extra en handshake (cliente + servidor) ────────
# 1 = cliente, 2 = servidor, 3 = ambos
net.ipv4.tcp_fastopen = 3

# ── Keepalive (detectar conexiones muertas más rápido) ───────────────────────
net.ipv4.tcp_keepalive_time   = 60
net.ipv4.tcp_keepalive_intvl  = 10
net.ipv4.tcp_keepalive_probes = 6

# ── Buffer de red (throughput de audio streaming) ─────────────────────────────
net.core.rmem_max = 134217728
net.core.wmem_max = 134217728
net.ipv4.tcp_rmem = 4096 87380 134217728
net.ipv4.tcp_wmem = 4096 65536 134217728

# NOTA: TCP_NODELAY (desactivar algoritmo de Nagle) se configura por socket
# en la aplicación y en nginx (tcp_nodelay on), no via sysctl.
# Node.js lo habilita automáticamente en WebSocket.
SYSCTL

sysctl --system -q
ok "Parámetros de red aplicados (sysctl --system)"

# =============================================================================
# 5. FIREWALL UFW
# =============================================================================
section "5. Configurando firewall"

ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow ssh
ufw allow 80/tcp    comment "HTTP / ACME challenge"
ufw allow 443/tcp   comment "HTTPS + WSS"
ufw allow "${APP_PORT}/tcp" comment "App Node.js (solo si expones directo)"
ufw --force enable

ok "Firewall activo: SSH, 80, 443, ${APP_PORT}"

# =============================================================================
# 6. NGINX — config sin SSL (para ACME challenge)
# =============================================================================
section "6. Configurando nginx"

NGINX_CONF_SRC="${PROJECT_DIR}/nginx/nodejs-realtime.conf"
NGINX_CONF_DST="/etc/nginx/sites-available/nodejs-realtime"

if [[ -f "$NGINX_CONF_SRC" ]]; then
    sed "s/TU_DOMINIO/${DOMAIN}/g; s/APP_PORT/${APP_PORT}/g" \
        "$NGINX_CONF_SRC" > "$NGINX_CONF_DST"
    info "Config nginx copiada desde ${NGINX_CONF_SRC}"
else
    warn "No se encontró ${NGINX_CONF_SRC}. Generando config inline..."
    cat > "$NGINX_CONF_DST" <<NGINX
server {
    listen 80;
    server_name ${DOMAIN};
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 301 https://\$host\$request_uri; }
}
server {
    listen 443 ssl;
    server_name ${DOMAIN};

    ssl_certificate     /etc/letsencrypt/live/${DOMAIN}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${DOMAIN}/privkey.pem;
    include             /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam         /etc/letsencrypt/ssl-dhparams.pem;

    add_header Strict-Transport-Security "max-age=31536000" always;

    location /media-stream {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
        proxy_buffering off;
        proxy_cache off;
    }

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_read_timeout 30s;
    }
}
NGINX
fi

# Config temporal HTTP-only para certbot
cat > /etc/nginx/sites-available/acme-temp <<ACME
server {
    listen 80;
    server_name ${DOMAIN};
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 200 'ok'; add_header Content-Type text/plain; }
}
ACME

rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/acme-temp /etc/nginx/sites-enabled/acme-temp

nginx -t && systemctl reload nginx
ok "nginx recargado con config temporal ACME"

# =============================================================================
# 7. CERTIFICADO SSL — Let's Encrypt
# =============================================================================
section "7. Obteniendo certificado SSL"

certbot --nginx \
    -d "${DOMAIN}" \
    --email "${LE_EMAIL}" \
    --agree-tos \
    --non-interactive \
    --redirect

ok "Certificado SSL emitido para ${DOMAIN}"

# Activar config final (con SSL) y eliminar temporal
rm -f /etc/nginx/sites-enabled/acme-temp
ln -sf "${NGINX_CONF_DST}" /etc/nginx/sites-enabled/nodejs-realtime

nginx -t && systemctl reload nginx
ok "nginx cargado con SSL definitivo"

# Verificar timer de auto-renovación
systemctl is-enabled certbot.timer &>/dev/null \
    && ok "Auto-renovación SSL activa (certbot.timer)" \
    || warn "Configura renovación: echo '0 3 * * * certbot renew --quiet' | crontab -"

# =============================================================================
# 8. ARCHIVO .env DE LA APP
# =============================================================================
section "8. Creando .env"

ENV_FILE="${PROJECT_DIR}/.env"
cat > "${ENV_FILE}" <<ENV
# ── OpenAI Realtime API ──────────────────────────────────────────────────────
OPENAI_API_KEY=${OPENAI_API_KEY}

# ── Telnyx ───────────────────────────────────────────────────────────────────
TELNYX_API_KEY=${TELNYX_API_KEY}

# ── Servidor Node.js ─────────────────────────────────────────────────────────
NODE_ENV=production
PORT=${APP_PORT}

# ── Audio streaming ──────────────────────────────────────────────────────────
# Tamaño de chunk de audio en ms (20ms = G.711 estándar Telnyx)
AUDIO_CHUNK_MS=20

# ── Latencia ─────────────────────────────────────────────────────────────────
# Máximo tolerable de latencia end-to-end (ms)
MAX_LATENCY_MS=500
ENV

chmod 600 "${ENV_FILE}"
ok ".env creado con permisos 600"

# =============================================================================
# 9. DEPENDENCIAS NODE.JS (si existe package.json)
# =============================================================================
section "9. Instalando dependencias Node.js"

if [[ -f "${PROJECT_DIR}/package.json" ]]; then
    cd "${PROJECT_DIR}"
    npm install --omit=dev --silent
    ok "Dependencias instaladas (npm ci --omit=dev)"
else
    warn "No se encontró package.json en ${PROJECT_DIR}. Instala dependencias manualmente."
fi

# =============================================================================
# 10. PM2 — Process Manager + Rotación de logs
# =============================================================================
section "10. Configurando PM2 + pm2-logrotate"

PM2_ECOSYSTEM="${PROJECT_DIR}/ecosystem.config.js"

cat > "${PM2_ECOSYSTEM}" <<PM2
module.exports = {
  apps: [{
    name: '${APP_NAME}',
    script: './index.js',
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

mkdir -p /var/log/pm2
chown ubuntu:ubuntu /var/log/pm2

# Rotación de logs con pm2-logrotate
pm2 install pm2-logrotate --silent
pm2 set pm2-logrotate:max_size   10M
pm2 set pm2-logrotate:retain     7
pm2 set pm2-logrotate:compress   true
pm2 set pm2-logrotate:dateFormat YYYY-MM-DD_HH-mm
pm2 set pm2-logrotate:workerInterval 3600
ok "pm2-logrotate configurado (10MB/archivo, 7 días, compresión)"

# Arrancar app si existe index.js
if [[ -f "${PROJECT_DIR}/index.js" ]]; then
    sudo -u ubuntu bash -c "
        cd '${PROJECT_DIR}'
        pm2 delete '${APP_NAME}' 2>/dev/null || true
        pm2 start ecosystem.config.js
        pm2 save
    "
    # Startup systemd para sobrevivir reboots
    PM2_STARTUP=$(sudo -u ubuntu bash -c "pm2 startup systemd -u ubuntu --hp /home/ubuntu" 2>&1 | grep "sudo")
    if [[ -n "$PM2_STARTUP" ]]; then
        eval "$PM2_STARTUP" 2>/dev/null || true
        ok "PM2 startup systemd configurado"
    fi
    ok "PM2 configurado y app iniciada"
else
    warn "No se encontró index.js. Inicia manualmente: pm2 start ecosystem.config.js"
fi

# =============================================================================
# RESUMEN FINAL
# =============================================================================
echo ""
echo -e "${GREEN}${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${GREEN}${BOLD}  ✓  Setup completado — Sistema de llamadas en tiempo real${NC}"
echo -e "${GREEN}${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
echo -e "  ${BOLD}Endpoints:${NC}"
echo -e "    Health:       ${CYAN}https://${DOMAIN}/health${NC}"
echo -e "    Telnyx WH:    ${CYAN}https://${DOMAIN}/incoming-call${NC}"
echo -e "    Media Stream: ${CYAN}wss://${DOMAIN}/media-stream${NC}"
echo ""
echo -e "  ${BOLD}Comandos útiles:${NC}"
echo -e "    pm2 logs ${APP_NAME}          # logs en tiempo real"
echo -e "    pm2 monit                    # dashboard de recursos"
echo -e "    pm2 restart ${APP_NAME}       # reiniciar app"
echo -e "    htop                         # monitoreo de sistema"
echo -e "    bash scripts/validate-nodejs.sh   # checklist de validación"
echo ""
echo -e "  ${BOLD}Configura en Telnyx:${NC}"
echo -e "    TeXML App → Webhook URL: ${CYAN}https://${DOMAIN}/incoming-call${NC}"
echo -e "    Media Stream URL:        ${CYAN}wss://${DOMAIN}/media-stream${NC}"
echo ""
