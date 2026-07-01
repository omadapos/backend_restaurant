module.exports = {
  apps: [{
    name: 'call-system',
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

    out_file:        '/var/log/pm2/call-system-out.log',
    error_file:      '/var/log/pm2/call-system-err.log',
    merge_logs:      true,
    log_date_format: 'YYYY-MM-DD HH:mm:ss.SSS',
  }]
};
