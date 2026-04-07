#!/bin/bash
# ================================================
#  🍅 卷卷的番茄田 - 阿里云一键部署脚本 v1.5.1
# ================================================
# 使用方法：
# 1. 将本项目文件夹上传到阿里云服务器 /tmp/tomato-cloud/
# 2. chmod +x DEPLOY-TO-ALIYUN.sh
# 3. sudo ./DEPLOY-TO-ALIYUN.sh
# ================================================

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}=========================================${NC}"
echo -e "${GREEN}  🍅 卷卷的番茄田 - 阿里云部署${NC}"
echo -e "${GREEN}  版本: v1.5.1${NC}"
echo -e "${GREEN}=========================================${NC}"

# 检测是否为root用户
if [ "$EUID" -ne 0 ]; then
  echo -e "${RED}请使用 sudo 运行此脚本${NC}"
  exit 1
fi

# 获取脚本所在目录
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

echo -e "${YELLOW}项目目录: $PROJECT_DIR${NC}"

# 配置变量
APP_DIR="/var/www/tomato"
HTML_DIR="$APP_DIR/html"
DATA_DIR="$APP_DIR/data"
LOG_DIR="$APP_DIR/logs"
PORT=3001

# 1. 安装系统依赖
echo -e "\n${GREEN}[1/8] 安装系统依赖...${NC}"
apt-get update
apt-get install -y curl wget git nginx certbot python3-certbot-nginx

# 2. 安装 Node.js 18
echo -e "\n${GREEN}[2/8] 安装 Node.js 18...${NC}"
if ! command -v node &> /dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_18.x | bash -
    apt-get install -y nodejs
fi
node -v
npm -v

# 3. 安装 PM2
echo -e "\n${GREEN}[3/8] 安装 PM2 进程管理器...${NC}"
npm install -g pm2

# 4. 创建目录
echo -e "\n${GREEN}[4/8] 创建应用目录...${NC}"
mkdir -p $HTML_DIR $DATA_DIR $LOG_DIR
chown -R www-data:www-data $APP_DIR

# 5. 部署前端
echo -e "\n${GREEN}[5/8] 部署前端静态文件...${NC}"
if [ -f "$PROJECT_DIR/frontend/index.html" ]; then
    cp $PROJECT_DIR/frontend/index.html $HTML_DIR/
    echo "前端部署完成"
else
    echo -e "${RED}错误: 找不到前端文件${NC}"
    exit 1
fi

# 6. 部署后端
echo -e "\n${GREEN}[6/8] 部署后端服务...${NC}"
BACKEND_DIR="$APP_DIR/backend"
mkdir -p $BACKEND_DIR

# 复制后端文件
cp -r $PROJECT_DIR/backend/* $BACKEND_DIR/

# 安装依赖
cd $BACKEND_DIR
npm install

# 7. 配置 Nginx
echo -e "\n${GREEN}[7/8] 配置 Nginx...${NC}"

# 读取域名配置（如果有）
DOMAIN=${DOMAIN:-"fanqie.myaiproj.clou"}
echo -e "${YELLOW}请输入您的域名（或按回车使用默认值: $DOMAIN）:${NC}"
read -r input_domain
DOMAIN=${input_domain:-$DOMAIN}

# 创建 Nginx 配置
cat > /etc/nginx/sites-available/$DOMAIN << 'EOF'
server {
    listen 80;
    server_name DOMAIN_PLACEHOLDER;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name DOMAIN_PLACEHOLDER;

    # SSL证书配置（请根据实际路径修改）
    ssl_certificate /etc/letsencrypt/live/DOMAIN_PLACEHOLDER/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/DOMAIN_PLACEHOLDER/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    # 前端静态文件
    root HTML_DIR_PLACEHOLDER;
    index index.html;

    # Gzip压缩
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml;

    # 前端路由
    location / {
        try_files $uri $uri/ /index.html;
    }

    # API代理到后端
    location /api/ {
        proxy_pass http://127.0.0.1:PORT_PLACEHOLDER/api/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 86400;
    }

    # 健康检查端点
    location /health {
        proxy_pass http://127.0.0.1:PORT_PLACEHOLDER/health;
        access_log off;
    }

    # 安全头
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
}
EOF

# 替换占位符
sed -i "s/DOMAIN_PLACEHOLDER/$DOMAIN/g" /etc/nginx/sites-available/$DOMAIN
sed -i "s|HTML_DIR_PLACEHOLDER|$HTML_DIR|g" /etc/nginx/sites-available/$DOMAIN
sed -i "s|PORT_PLACEHOLDER|$PORT|g" /etc/nginx/sites-available/$DOMAIN

# 启用站点
ln -sf /etc/nginx/sites-available/$DOMAIN /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default

# 测试Nginx配置
nginx -t

# 8. 启动服务
echo -e "\n${GREEN}[8/8] 启动后端服务...${NC}"

# 使用PM2启动后端
cd $BACKEND_DIR
pm2 delete tomato-backend 2>/dev/null || true
PORT=$PORT pm2 start src/index.js --name tomato-backend
pm2 save

# 设置开机自启
pm2 startup

# 启动Nginx
systemctl restart nginx

# 等待后端启动
sleep 3

# 显示状态
echo ""
echo -e "${GREEN}=========================================${NC}"
echo -e "${GREEN}  ✅ 部署完成!${NC}"
echo -e "${GREEN}=========================================${NC}"
echo ""
echo -e "${YELLOW}📊 PM2 服务状态:${NC}"
pm2 status
echo ""
echo -e "${YELLOW}🔧 常用命令:${NC}"
echo "  查看日志: pm2 logs tomato-backend"
echo "  重启服务: pm2 restart tomato-backend"
echo "  停止服务: pm2 stop tomato-backend"
echo ""
echo -e "${GREEN}🌐 访问地址: https://$DOMAIN${NC}"
echo ""
echo -e "${YELLOW}📝 后续步骤:${NC}"
echo "1. 如果使用Let's Encrypt证书，运行:"
echo "   certbot --nginx -d $DOMAIN"
echo ""
echo "2. 如果使用自己的SSL证书，修改:"
echo "   /etc/nginx/sites-available/$DOMAIN"
echo ""
echo "3. 如果需要域名解析，添加A记录:"
echo "   主机记录: @"
echo "   记录类型: A"
echo "   记录值: $(curl -s ifconfig.me)"
echo ""
