#!/usr/bin/env bash
# =============================================================================
# install.sh — Setup completo en VPS Ubuntu 22.04
#
# Lo que instala:
#   1. nginx (reverse proxy HTTPS + WSS)
#   2. certbot (certificado SSL gratis con Let's Encrypt)
#   3. Python venv + dependencias
#   4. Servicio systemd para la app
#
# Uso:  sudo bash scripts/install.sh
# =============================================================================
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()    { echo -e "${GREEN}[INFO]${NC} $*"; }
warn()    { echo -e "${YELLOW}[WARN]${NC} $*"; }
error()   { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }
section() { echo -e "\n${CYAN}━━━ $* ━━━${NC}"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
PUBLIC_IP=$(curl -s https://api.ipify.org || curl -s https://ifconfig.me || echo "")

# =============================================================================
# Datos iniciales
# =============================================================================
section "Configuración inicial"

echo ""
echo "  IP pública detectada: ${PUBLIC_IP}"
echo ""
read -rp "  Dominio del servidor (ej: agent.mirestaurante.com): " DOMAIN
read -rp "  Email para Let's Encrypt (notificaciones SSL): "      LE_EMAIL
echo ""
read -rp "  OPENAI_API_KEY (sk-...): " OPENAI_API_KEY
read -rsp "  OPENAI_API_KEY (confirmación, no se muestra): " OPENAI_API_KEY_CONFIRM
echo ""

[[ "$OPENAI_API_KEY" != "$OPENAI_API_KEY_CONFIRM" ]] && \
    error "Las API keys no coinciden."

[[ -z "$DOMAIN" ]] && error "Dominio requerido."
[[ -z "$LE_EMAIL" ]] && error "Email requerido."

echo ""
echo -e "${YELLOW}Asegúrate de que el DNS de '${DOMAIN}' apunte a ${PUBLIC_IP} antes de continuar.${NC}"
read -rp "  ¿El DNS ya está configurado? [s/N]: " DNS_READY
[[ "${DNS_READY,,}" != "s" ]] && error "Configura el DNS primero y vuelve a ejecutar."

# =============================================================================
# 1. Paquetes del sistema
# =============================================================================
section "Instalando paquetes"

apt-get update -q
apt-get install -y -q \
    python3 python3-venv python3-pip \
    nginx certbot python3-certbot-nginx \
    curl ufw

# =============================================================================
# 2. Firewall
# =============================================================================
section "Configurando firewall"

ufw allow ssh
ufw allow 'Nginx Full'   # puertos 80 y 443
ufw --force enable
info "Firewall activo: SSH + HTTP + HTTPS"

# =============================================================================
# 3. Python app
# =============================================================================
section "Configurando Python"

cd "${PROJECT_DIR}"
python3 -m venv venv
venv/bin/pip install -q --upgrade pip
venv/bin/pip install -q -r requirements.txt
info "Dependencias instaladas"

# Crear .env
cat > "${PROJECT_DIR}/.env" <<EOF
OPENAI_API_KEY=${OPENAI_API_KEY}
VOICE=shimmer
PORT=8000
EOF
chmod 600 "${PROJECT_DIR}/.env"
info ".env creado (permisos restringidos)"

# =============================================================================
# 4. nginx — config sin SSL primero (para que certbot pueda validar)
# =============================================================================
section "Configurando nginx"

# Instalar config con el dominio real
sed "s/TU_DOMINIO/${DOMAIN}/g" \
    "${PROJECT_DIR}/nginx/restaurant-agent.conf" \
    > /etc/nginx/sites-available/restaurant-agent

# Deshabilitar default, habilitar la nuestra
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/restaurant-agent \
        /etc/nginx/sites-enabled/restaurant-agent

# Necesitamos un bloque HTTP temporal para que certbot pueda hacer el challenge
# antes de que existan los certificados SSL
cat > /etc/nginx/sites-available/restaurant-agent-temp <<'NGINX_TEMP'
server {
    listen 80;
    server_name DOMAIN_PLACEHOLDER;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 200 'ok'; }
}
NGINX_TEMP
sed -i "s/DOMAIN_PLACEHOLDER/${DOMAIN}/g" /etc/nginx/sites-available/restaurant-agent-temp
ln -sf /etc/nginx/sites-available/restaurant-agent-temp \
        /etc/nginx/sites-enabled/restaurant-agent-temp

nginx -t && systemctl reload nginx
info "nginx recargado con config temporal"

# =============================================================================
# 5. Certificado SSL con Let's Encrypt
# =============================================================================
section "Obteniendo certificado SSL"

certbot --nginx \
    -d "${DOMAIN}" \
    --email "${LE_EMAIL}" \
    --agree-tos \
    --non-interactive \
    --redirect

info "Certificado SSL instalado para ${DOMAIN}"

# Eliminar config temporal y recargar con la config final (que ya tiene SSL)
rm -f /etc/nginx/sites-enabled/restaurant-agent-temp \
      /etc/nginx/sites-available/restaurant-agent-temp

# La config final (restaurant-agent.conf) ya tiene los paths SSL
# certbot puede haberlos sobreescrito; dejamos lo que certbot generó
nginx -t && systemctl reload nginx
info "nginx cargado con SSL definitivo"

# Auto-renovación (ya viene incluida con certbot en Ubuntu, pero verificamos)
systemctl is-enabled certbot.timer &>/dev/null && \
    info "Auto-renovación SSL activa (certbot.timer)" || \
    warn "Configura cron para renovar: certbot renew"

# =============================================================================
# 6. Servicio systemd
# =============================================================================
section "Configurando servicio systemd"

cat > /etc/systemd/system/restaurant-agent.service <<EOF
[Unit]
Description=La Bella Cucina — AI Receptionist
After=network.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=${PROJECT_DIR}
ExecStart=${PROJECT_DIR}/venv/bin/python3 ${PROJECT_DIR}/app.py
Restart=always
RestartSec=5
EnvironmentFile=${PROJECT_DIR}/.env

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable restaurant-agent
systemctl start restaurant-agent

sleep 3
if systemctl is-active --quiet restaurant-agent; then
    info "Servicio restaurant-agent activo"
else
    warn "El servicio no inició. Revisa: journalctl -u restaurant-agent -n 30"
fi

# =============================================================================
# 7. Resumen
# =============================================================================
echo ""
echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${GREEN} ✓ Instalación completada${NC}"
echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
echo -e "  Health check:  ${CYAN}https://${DOMAIN}/health${NC}"
echo ""
echo -e "${YELLOW}Configura esto en Telnyx:${NC}"
echo -e "  Voice → TeXML Applications → Create New Application"
echo -e "    Webhook URL: ${CYAN}https://${DOMAIN}/incoming-call${NC}"
echo -e "  Luego: asignar tu número a esa aplicación."
echo ""
echo -e "${YELLOW}Logs en tiempo real:${NC}"
echo -e "  journalctl -u restaurant-agent -f   (agente Sofia)"
echo -e "  journalctl -u nginx -f              (nginx)"
echo ""
