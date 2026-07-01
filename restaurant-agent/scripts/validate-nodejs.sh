#!/usr/bin/env bash
# =============================================================================
# validate-nodejs.sh — Checklist de validación del entorno de producción
#
# Verifica: Node.js, PM2, nginx, SSL, red, puertos, latencia, WebSocket
#
# Uso: bash scripts/validate-nodejs.sh [--domain midominio.com] [--port 3000]
# =============================================================================
set -uo pipefail   # no -e: los counters ((N++)) retornan 1 cuando N=0

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'
BOLD='\033[1m'; GRAY='\033[0;37m'; NC='\033[0m'

PASS=0; FAIL=0; WARN=0

check_ok()   { echo -e "  ${GREEN}[PASS]${NC} $*"; PASS=$((PASS+1)); }
check_fail() { echo -e "  ${RED}[FAIL]${NC} $*"; FAIL=$((FAIL+1)); }
check_warn() { echo -e "  ${YELLOW}[WARN]${NC} $*"; WARN=$((WARN+1)); }
section()    { echo -e "\n${CYAN}${BOLD}▶ $*${NC}"; }

DOMAIN=""
APP_PORT="3000"
APP_NAME="call-system"

while [[ $# -gt 0 ]]; do
    case $1 in
        --domain) DOMAIN="$2"; shift 2 ;;
        --port)   APP_PORT="$2"; shift 2 ;;
        --name)   APP_NAME="$2"; shift 2 ;;
        *) shift ;;
    esac
done

# Intentar leer .env si existe
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$(dirname "$SCRIPT_DIR")/.env"
if [[ -f "$ENV_FILE" ]]; then
    [[ -z "$DOMAIN" ]] && DOMAIN=$(grep "^DOMAIN=" "$ENV_FILE" 2>/dev/null | cut -d= -f2 || true)
    APP_PORT=$(grep "^PORT=" "$ENV_FILE" 2>/dev/null | cut -d= -f2 | tr -d '"' || echo "$APP_PORT")
fi

echo ""
echo -e "${CYAN}${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo -e "${CYAN}${BOLD}   Validación VPS — Sistema de llamadas en tiempo real     ${NC}"
echo -e "${CYAN}${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo -e "  Dominio:  ${DOMAIN:-<no especificado>}"
echo -e "  Puerto:   ${APP_PORT}"
echo -e "  App PM2:  ${APP_NAME}"
echo ""

# =============================================================================
# 1. SISTEMA BASE
# =============================================================================
section "1. Sistema base"

# Node.js
if command -v node &>/dev/null; then
    NODE_VER=$(node -v)
    MAJOR=$(echo "$NODE_VER" | tr -d 'v' | cut -d. -f1)
    if [[ "$MAJOR" -ge 20 ]]; then
        check_ok "Node.js ${NODE_VER} (>= 20 LTS)"
    else
        check_fail "Node.js ${NODE_VER} — se recomienda >= v20 LTS"
    fi
else
    check_fail "Node.js no instalado"
fi

# npm
command -v npm &>/dev/null \
    && check_ok "npm $(npm -v)" \
    || check_warn "npm no disponible"

# PM2
command -v pm2 &>/dev/null \
    && check_ok "PM2 $(pm2 -v)" \
    || check_fail "PM2 no instalado (npm install -g pm2)"

# git
command -v git &>/dev/null \
    && check_ok "git $(git --version | awk '{print $3}')" \
    || check_warn "git no instalado"

# htop
command -v htop &>/dev/null \
    && check_ok "htop instalado" \
    || check_warn "htop no instalado (apt install htop)"

# =============================================================================
# 2. LÍMITES DEL SISTEMA
# =============================================================================
section "2. Límites del sistema"

# file descriptors
NOFILE=$(ulimit -n 2>/dev/null || echo "0")
if [[ "$NOFILE" -ge 65535 ]]; then
    check_ok "ulimit -n = ${NOFILE} (>= 65535)"
else
    check_fail "ulimit -n = ${NOFILE} — debe ser >= 65535"
    echo -e "         ${GRAY}Fix: agregar a /etc/security/limits.d/99-nodejs.conf:${NC}"
    echo -e "         ${GRAY}  * soft nofile 65535 / * hard nofile 65535${NC}"
fi

# UV_THREADPOOL_SIZE
UV="${UV_THREADPOOL_SIZE:-}"
if [[ -n "$UV" && "$UV" -ge 64 ]]; then
    check_ok "UV_THREADPOOL_SIZE=${UV}"
elif grep -q "UV_THREADPOOL_SIZE" /etc/environment.d/nodejs.conf 2>/dev/null; then
    VAL=$(grep UV_THREADPOOL_SIZE /etc/environment.d/nodejs.conf | cut -d= -f2)
    check_ok "UV_THREADPOOL_SIZE=${VAL} (en /etc/environment.d/nodejs.conf)"
else
    check_warn "UV_THREADPOOL_SIZE no configurado (recomendado: 64)"
fi

# NODE_ENV
if [[ "${NODE_ENV:-}" == "production" ]]; then
    check_ok "NODE_ENV=production"
else
    check_warn "NODE_ENV no es 'production' en la sesión actual"
    echo -e "         ${GRAY}(PM2 lo aplica internamente si está en ecosystem.config.js)${NC}"
fi

# =============================================================================
# 3. RED Y SYSCTL
# =============================================================================
section "3. Parámetros de red"

check_sysctl() {
    local KEY="$1" EXPECTED="$2"
    local VAL
    VAL=$(sysctl -n "$KEY" 2>/dev/null || echo "N/A")
    if [[ "$VAL" == "N/A" ]]; then
        check_warn "${KEY} no disponible"
    elif [[ "$VAL" -ge "$EXPECTED" ]] 2>/dev/null; then
        check_ok "${KEY} = ${VAL}"
    else
        check_fail "${KEY} = ${VAL} (esperado >= ${EXPECTED})"
        echo -e "         ${GRAY}Fix: echo '${KEY} = ${EXPECTED}' >> /etc/sysctl.d/99-realtime.conf && sysctl -p${NC}"
    fi
}

check_sysctl net.core.somaxconn 65535
check_sysctl net.ipv4.tcp_max_syn_backlog 4096
check_sysctl net.core.netdev_max_backlog 5000

TCP_TW=$(sysctl -n net.ipv4.tcp_tw_reuse 2>/dev/null || echo "0")
[[ "$TCP_TW" == "1" ]] \
    && check_ok "net.ipv4.tcp_tw_reuse = 1" \
    || check_warn "net.ipv4.tcp_tw_reuse = ${TCP_TW} (recomendado: 1)"

# tcp_nodelay NO es un parámetro sysctl — es un socket option.
# Lo verificamos en nginx (tcp_nodelay on) y Node.js lo activa por defecto en WebSocket.
if grep -q "tcp_nodelay on" /etc/nginx/sites-available/nodejs-realtime 2>/dev/null || \
   grep -rq "tcp_nodelay on" /etc/nginx/conf.d/ 2>/dev/null; then
    check_ok "tcp_nodelay on configurado en nginx (crítico para audio 20ms)"
else
    check_warn "tcp_nodelay no explícito en nginx (Node.js ws lo activa por defecto)"
fi

PORT_RANGE=$(sysctl -n net.ipv4.ip_local_port_range 2>/dev/null || echo "N/A")
check_ok "net.ipv4.ip_local_port_range = ${PORT_RANGE}"

# =============================================================================
# 4. FIREWALL
# =============================================================================
section "4. Firewall (UFW)"

if command -v ufw &>/dev/null; then
    UFW_STATUS=$(sudo ufw status 2>/dev/null | head -1)
    if echo "$UFW_STATUS" | grep -q "active"; then
        check_ok "UFW activo"
        for PORT_CHECK in 22 80 443; do
            sudo ufw status | grep -q "${PORT_CHECK}" \
                && check_ok "Puerto ${PORT_CHECK} abierto en UFW" \
                || check_warn "Puerto ${PORT_CHECK} no explícito en UFW"
        done
    else
        check_warn "UFW no activo (${UFW_STATUS})"
    fi
else
    check_warn "UFW no instalado"
fi

# =============================================================================
# 5. NGINX
# =============================================================================
section "5. nginx"

if command -v nginx &>/dev/null; then
    NGINX_VER=$(nginx -v 2>&1 | grep -oP 'nginx/\K[\d.]+')
    check_ok "nginx ${NGINX_VER} instalado"

    systemctl is-active --quiet nginx \
        && check_ok "nginx corriendo (systemctl active)" \
        || check_fail "nginx no está activo"

    # nginx -t necesita sudo para acceder a /run/nginx.pid
    sudo nginx -t 2>/dev/null \
        && check_ok "nginx config válida (nginx -t)" \
        || check_fail "nginx config inválida — revisa: sudo nginx -t"

    # grep -r en sites-enabled solo busca en el archivo (el symlink apunta a archivo,
    # no directorio). Buscar en sites-available que es el archivo real.
    NGINX_CONF_SEARCH="/etc/nginx/sites-available /etc/nginx/conf.d"

    if grep -rq "proxy_buffering off" $NGINX_CONF_SEARCH 2>/dev/null; then
        check_ok "proxy_buffering off configurado en nginx (crítico para streaming 20ms)"
    else
        check_warn "proxy_buffering off no encontrado en nginx — puede causar latencia de audio"
    fi

    if grep -rq "Upgrade" $NGINX_CONF_SEARCH 2>/dev/null; then
        check_ok "Headers WebSocket Upgrade presentes en nginx"
    else
        check_fail "Headers WebSocket (Upgrade) no encontrados en nginx config"
    fi
else
    check_fail "nginx no instalado"
fi

# =============================================================================
# 6. SSL / HTTPS
# =============================================================================
section "6. SSL / HTTPS"

if [[ -n "$DOMAIN" ]]; then
    # Verificar certificado
    CERT_PATH="/etc/letsencrypt/live/${DOMAIN}/fullchain.pem"
    if [[ -f "$CERT_PATH" ]]; then
        EXPIRY=$(openssl x509 -enddate -noout -in "$CERT_PATH" \
            | cut -d= -f2)
        EXPIRY_EPOCH=$(date -d "$EXPIRY" +%s 2>/dev/null || echo "0")
        NOW_EPOCH=$(date +%s)
        DAYS_LEFT=$(( (EXPIRY_EPOCH - NOW_EPOCH) / 86400 ))

        if [[ "$DAYS_LEFT" -gt 30 ]]; then
            check_ok "Certificado SSL válido (expira en ${DAYS_LEFT} días)"
        elif [[ "$DAYS_LEFT" -gt 0 ]]; then
            check_warn "Certificado SSL expira en ${DAYS_LEFT} días — renueva pronto"
        else
            check_fail "Certificado SSL expirado"
        fi
    else
        check_fail "Certificado SSL no encontrado en ${CERT_PATH}"
    fi

    # Auto-renovación
    systemctl is-enabled certbot.timer &>/dev/null \
        && check_ok "Auto-renovación SSL activa (certbot.timer)" \
        || check_warn "certbot.timer no activo — configura renovación manual"

    # HTTPS accesible
    HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
        "https://${DOMAIN}/health" --max-time 10 2>/dev/null || echo "000")
    if [[ "$HTTP_STATUS" == "200" ]]; then
        check_ok "HTTPS health check OK (${DOMAIN}/health → 200)"
    elif [[ "$HTTP_STATUS" == "000" ]]; then
        check_warn "HTTPS no respondió (timeout) — app puede no estar iniciada"
    else
        check_warn "HTTPS /health devolvió HTTP ${HTTP_STATUS}"
    fi
else
    check_warn "DOMAIN no especificado — skipping SSL checks"
    echo -e "         ${GRAY}Pasa --domain tudominio.com para verificar SSL${NC}"
fi

# =============================================================================
# 7. APP NODE.JS (PM2)
# =============================================================================
section "7. App Node.js / PM2"

if command -v pm2 &>/dev/null; then
    if pm2 list 2>/dev/null | grep -q "${APP_NAME}"; then
        STATUS=$(pm2 list 2>/dev/null | grep "${APP_NAME}" | awk '{print $12}' || echo "unknown")
        if pm2 list 2>/dev/null | grep "${APP_NAME}" | grep -q "online"; then
            check_ok "PM2 proceso '${APP_NAME}' → online"
        else
            check_fail "PM2 proceso '${APP_NAME}' no está online (status: ${STATUS})"
            echo -e "         ${GRAY}Revisa: pm2 logs ${APP_NAME} --lines 50${NC}"
        fi

        # Restart count (muchos reinicios = problema)
        RESTARTS=$(pm2 show "${APP_NAME}" 2>/dev/null \
            | grep "restart count" | awk '{print $NF}' || echo "0")
        if [[ "$RESTARTS" -gt 10 ]]; then
            check_warn "PM2 restarts = ${RESTARTS} — la app se reinicia frecuentemente"
        else
            check_ok "PM2 restarts = ${RESTARTS}"
        fi
    else
        check_fail "PM2 no tiene proceso '${APP_NAME}'"
        echo -e "         ${GRAY}Inicia con: pm2 start ecosystem.config.js${NC}"
    fi

    # PM2 startup configurado
    if [[ -f /etc/systemd/system/pm2-ubuntu.service ]] || \
       [[ -f /etc/systemd/system/pm2-root.service ]]; then
        check_ok "PM2 startup systemd configurado (sobrevive reboots)"
    else
        check_warn "PM2 startup no configurado — app no sobrevive reboot"
        echo -e "         ${GRAY}Fix: pm2 startup && pm2 save${NC}"
    fi
else
    check_fail "PM2 no instalado"
fi

# Puerto escuchando
if ss -tlnp 2>/dev/null | grep -q ":${APP_PORT}"; then
    check_ok "Puerto ${APP_PORT} escuchando (app activa)"
elif netstat -tlnp 2>/dev/null | grep -q ":${APP_PORT}"; then
    check_ok "Puerto ${APP_PORT} escuchando (app activa)"
else
    check_fail "Puerto ${APP_PORT} no escuchando — app no está corriendo"
fi

# Health check local
LOCAL_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
    "http://localhost:${APP_PORT}/health" --max-time 5 2>/dev/null || echo "000")
if [[ "$LOCAL_STATUS" == "200" ]]; then
    check_ok "Health check local OK (localhost:${APP_PORT}/health → 200)"
elif [[ "$LOCAL_STATUS" == "000" ]]; then
    check_warn "Health check local no respondió (timeout)"
else
    check_warn "Health check local → HTTP ${LOCAL_STATUS}"
fi

# =============================================================================
# 8. CONECTIVIDAD Y LATENCIA
# =============================================================================
section "8. Conectividad y latencia"

# DNS resolution
if command -v dig &>/dev/null; then
    API_LATENCY=$(dig +noall +stats api.openai.com 2>/dev/null \
        | grep "Query time" | awk '{print $4}' || echo "N/A")
    check_ok "DNS api.openai.com resuelve (latencia: ${API_LATENCY}ms)"
fi

# Latencia a OpenAI
OPENAI_LATENCY=$(curl -o /dev/null -s -w "%{time_total}" \
    --max-time 5 https://api.openai.com/v1/models \
    -H "Authorization: Bearer invalid" 2>/dev/null || echo "N/A")
if [[ "$OPENAI_LATENCY" != "N/A" ]]; then
    LATENCY_MS=$(echo "$OPENAI_LATENCY * 1000" | bc 2>/dev/null | cut -d. -f1 || echo "N/A")
    if [[ "$LATENCY_MS" != "N/A" && "$LATENCY_MS" -lt 200 ]]; then
        check_ok "Latencia → api.openai.com: ${LATENCY_MS}ms (< 200ms)"
    elif [[ "$LATENCY_MS" != "N/A" && "$LATENCY_MS" -lt 500 ]]; then
        check_warn "Latencia → api.openai.com: ${LATENCY_MS}ms (recomendado < 200ms)"
    else
        check_fail "Latencia → api.openai.com: ${LATENCY_MS}ms (demasiado alta)"
    fi
fi

# Latencia a Telnyx
TELNYX_LATENCY=$(curl -o /dev/null -s -w "%{time_total}" \
    --max-time 5 https://api.telnyx.com 2>/dev/null || echo "N/A")
if [[ "$TELNYX_LATENCY" != "N/A" ]]; then
    T_MS=$(echo "$TELNYX_LATENCY * 1000" | bc 2>/dev/null | cut -d. -f1 || echo "N/A")
    if [[ "$T_MS" != "N/A" && "$T_MS" -lt 200 ]]; then
        check_ok "Latencia → api.telnyx.com: ${T_MS}ms"
    else
        check_warn "Latencia → api.telnyx.com: ${T_MS}ms (recomendado < 200ms)"
    fi
fi

# =============================================================================
# 9. WEBSOCKET — Test de conectividad
# =============================================================================
section "9. WebSocket"

if [[ -n "$DOMAIN" ]]; then
    # Test local (sin TLS, directo al puerto de la app)
    WS_LOCAL_OK=false
    if command -v node &>/dev/null; then
        WS_TEST=$(node -e "
const ws = new (require('ws'))('ws://localhost:${APP_PORT}/media-stream');
ws.on('open', () => { console.log('OPEN'); ws.close(); process.exit(0); });
ws.on('error', (e) => { console.log('ERR:' + e.code); process.exit(1); });
setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 4000);
" 2>/dev/null || echo "NODE_ERR")
        if [[ "$WS_TEST" == "OPEN" ]]; then
            check_ok "WebSocket local OK (ws://localhost:${APP_PORT}/media-stream)"
            WS_LOCAL_OK=true
        else
            check_warn "WebSocket local: ${WS_TEST}"
            echo -e "         ${GRAY}(App puede no estar corriendo aún)${NC}"
        fi
    fi

    # Test WSS externo con wscat si está disponible
    if command -v wscat &>/dev/null; then
        WS_EXT=$(timeout 6 wscat -c "wss://${DOMAIN}/media-stream" \
            --no-color 2>&1 | head -2 || echo "TIMEOUT")
        if echo "$WS_EXT" | grep -qi "connected"; then
            check_ok "WebSocket externo OK (wss://${DOMAIN}/media-stream)"
        else
            check_warn "WebSocket externo: ${WS_EXT}"
            echo -e "         ${GRAY}Prueba manual: wscat -c wss://${DOMAIN}/media-stream${NC}"
        fi
    else
        check_warn "wscat no instalado (instala: npm install -g wscat)"
        echo -e "         ${GRAY}Prueba manual: npx wscat -c wss://${DOMAIN}/media-stream${NC}"
    fi
else
    check_warn "WebSocket test omitido (pasa --domain para verificar WSS externo)"
fi

# =============================================================================
# 10. /health/realtime — Pipeline de audio y conectividad OpenAI/Telnyx
# =============================================================================
section "10. /health/realtime — Pipeline de audio"

PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

# Verificar .env
if [[ -f "${PROJECT_DIR}/.env" ]]; then
    check_ok ".env encontrado"
    for VAR in OPENAI_API_KEY TELNYX_API_KEY PORT DOMAIN; do
        grep -q "^${VAR}=" "${PROJECT_DIR}/.env" \
            && check_ok   ".env contiene ${VAR}" \
            || check_fail ".env falta ${VAR}"
    done
else
    check_fail ".env no encontrado en ${PROJECT_DIR}"
fi

# Verificar archivos de la aplicación
for FILE in index.js src/audio.js src/session.js package.json; do
    [[ -f "${PROJECT_DIR}/${FILE}" ]] \
        && check_ok "Archivo existe: ${FILE}" \
        || check_fail "Archivo faltante: ${FILE}"
done

# UV_THREADPOOL_SIZE en PM2 (pm2 env <id> muestra vars reales del proceso)
PM2_ID=$(pm2 list 2>/dev/null | grep "${APP_NAME}" | awk '{print $2}' | head -1)
if pm2 env "${PM2_ID:-0}" 2>/dev/null | grep -q "UV_THREADPOOL_SIZE: 64"; then
    check_ok "UV_THREADPOOL_SIZE=64 activo en PM2 (pm2 env)"
else
    check_warn "UV_THREADPOOL_SIZE no visible en PM2 — verifica ecosystem.config.js"
fi

# pm2-logrotate
if pm2 list 2>/dev/null | grep -q "pm2-logrotate"; then
    MAX_SIZE=$(pm2 conf 2>/dev/null | grep "pm2-logrotate:max_size" | awk '{print $NF}' || echo "?")
    RETAIN=$(pm2 conf 2>/dev/null | grep "pm2-logrotate:retain" | awk '{print $NF}' || echo "?")
    check_ok "pm2-logrotate activo (max_size=${MAX_SIZE}, retain=${RETAIN})"
else
    check_warn "pm2-logrotate no instalado (instala: pm2 install pm2-logrotate)"
fi

# Hit /health/realtime si la app está corriendo
if curl -s --max-time 5 "http://localhost:${APP_PORT}/health/realtime" &>/dev/null; then
    HR_JSON=$(curl -s --max-time 5 "http://localhost:${APP_PORT}/health/realtime")
    HR_STATUS=$(echo "$HR_JSON" | node -e "process.stdin.resume();let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{try{console.log(JSON.parse(d).status)}catch{console.log('parse_error')}});" 2>/dev/null || echo "unknown")
    OAI_REACH=$(echo "$HR_JSON" | node -e "process.stdin.resume();let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{try{const j=JSON.parse(d);console.log(j.openai?.reachable+'|'+j.openai?.latencyMs)}catch{console.log('?|?')}});" 2>/dev/null || echo "?|?")
    TLX_REACH=$(echo "$HR_JSON" | node -e "process.stdin.resume();let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{try{const j=JSON.parse(d);console.log(j.telnyx?.reachable+'|'+j.telnyx?.latencyMs)}catch{console.log('?|?')}});" 2>/dev/null || echo "?|?")

    OAI_OK=$(echo "$OAI_REACH" | cut -d'|' -f1)
    OAI_MS=$(echo "$OAI_REACH" | cut -d'|' -f2)
    TLX_OK=$(echo "$TLX_REACH" | cut -d'|' -f1)
    TLX_MS=$(echo "$TLX_REACH" | cut -d'|' -f2)

    if [[ "$HR_STATUS" == "ok" ]]; then
        check_ok "/health/realtime → status=ok"
    else
        check_warn "/health/realtime → status=${HR_STATUS}"
    fi

    if [[ "$OAI_OK" == "true" ]]; then
        check_ok "OpenAI API reachable (latencia: ${OAI_MS}ms)"
    else
        check_fail "OpenAI API NO alcanzable desde el VPS"
        echo -e "         ${GRAY}Verifica OPENAI_API_KEY y conectividad de red${NC}"
    fi

    if [[ "$TLX_OK" == "true" ]]; then
        check_ok "Telnyx API reachable (latencia: ${TLX_MS}ms)"
    else
        check_warn "Telnyx API no alcanzable (puede ser normal si hay firewall de salida)"
    fi
else
    check_warn "/health/realtime no respondió — app puede no estar corriendo"
    echo -e "         ${GRAY}Inicia con: pm2 start ecosystem.config.js${NC}"
fi

# =============================================================================
# RESUMEN FINAL
# =============================================================================
TOTAL=$((PASS + FAIL + WARN))

echo ""
echo -e "${CYAN}${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo -e "${CYAN}${BOLD}   Resultado de la validación${NC}"
echo -e "${CYAN}${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo ""
echo -e "  ${GREEN}PASS: ${PASS}${NC}  |  ${RED}FAIL: ${FAIL}${NC}  |  ${YELLOW}WARN: ${WARN}${NC}  |  Total: ${TOTAL}"
echo ""

if [[ "$FAIL" -eq 0 && "$WARN" -eq 0 ]]; then
    echo -e "  ${GREEN}${BOLD}✓ ENTORNO LISTO PARA PRODUCCIÓN${NC}"
elif [[ "$FAIL" -eq 0 ]]; then
    echo -e "  ${YELLOW}${BOLD}⚠ ENTORNO CASI LISTO — revisa los warnings${NC}"
else
    echo -e "  ${RED}${BOLD}✗ ENTORNO CON PROBLEMAS — corrige los FAILs antes de producción${NC}"
fi

echo ""

if [[ -n "$DOMAIN" ]]; then
    echo -e "  ${BOLD}Checklist manual final:${NC}"
    echo -e "  ${GRAY}□${NC} Llamada de prueba con número Telnyx"
    echo -e "  ${GRAY}□${NC} Verificar audio fluido (sin cortes, sin eco)"
    echo -e "  ${GRAY}□${NC} Barge-in (interrumpir al bot y que responda)"
    echo -e "  ${GRAY}□${NC} Latencia percibida < 500ms"
    echo -e "  ${GRAY}□${NC} pm2 logs sin errores durante la llamada"
    echo -e "  ${GRAY}□${NC} Reconexión automática si cae la app (pm2 restart)"
    echo ""
    echo -e "  ${BOLD}Telnyx config:${NC}"
    echo -e "    Webhook URL:    ${CYAN}https://${DOMAIN}/incoming-call${NC}"
    echo -e "    Media Stream:   ${CYAN}wss://${DOMAIN}/media-stream${NC}"
fi

echo ""
