// Cấu hình PM2 cho môi trường EC2 - app đọc .env theo cwd nên cwd phải là thư mục deploy
module.exports = {
  apps: [
    {
      name: 'unipark-plus-core',
      script: 'dist/main.js',
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      watch: false,
      // Instance free tier RAM ít, để PM2 tự khởi động lại trước khi máy phải dùng swap quá nhiều
      max_memory_restart: '700M',
      env_production: {
        NODE_ENV: 'production',
      },
      error_file: '/home/ubuntu/.pm2/logs/unipark-plus-core-error.log',
      out_file: '/home/ubuntu/.pm2/logs/unipark-plus-core-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
  ],
};
