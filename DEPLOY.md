# ARCANA DESK 部署说明

## 1. 环境与获取代码

需要 Node.js >= 18.17，服务无第三方 npm 依赖，不需要 npm install。

```powershell
git clone https://github.com/sandffish/Tarot.git
cd Tarot
Copy-Item .env.example .env
```

私有仓库需要先使用有权限的 GitHub 账号登录。

## 2. 配置模型

编辑根目录 `.env`：

```dotenv
PORT=4173
DEEPSEEK_API_KEY=填写自己的密钥
DEEPSEEK_MODEL=deepseek-chat
```

也可使用 `.env.example` 中的 OPENAI_API_KEY、OPENAI_BASE_URL、OPENAI_MODEL 接入兼容服务。不配置模型也能使用本地规则解读。更改环境文件后重启进程；密钥文件已加入 Git 忽略规则。

## 3. 本地运行与验证

```powershell
npm run check
npm test
node server.js --no-open
```

打开 http://127.0.0.1:4173 。Windows 也可双击 `start.bat`。

```powershell
Invoke-RestMethod http://127.0.0.1:4173/api/health
```

可用 `node server.js --port 5000 --no-open` 指定端口。当前端口被占用时程序会尝试后续端口，以控制台实际地址为准。

## 4. 后台与服务器部署

Linux 服务器可将仓库放在 `/opt/Tarot`，用 systemd 管理 Node 进程。服务用户需要有项目读取权限；使用自己的运行账号替换下面的 `YOUR_USER`。

```ini
[Unit]
Description=Arcana Desk
After=network.target

[Service]
Type=simple
User=YOUR_USER
WorkingDirectory=/opt/Tarot
ExecStart=/usr/bin/node /opt/Tarot/server.js --no-open
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

将其保存为 `/etc/systemd/system/arcana-desk.service`，确认 Node 的实际路径后执行 `sudo systemctl daemon-reload` 和 `sudo systemctl enable --now arcana-desk`。

服务代码固定监听 `127.0.0.1`。远程访问可通过 SSH 隧道；需要域名访问时，在同机反向代理到 `127.0.0.1:4173`，配置 HTTPS 与访问认证。SSE 解读接口需关闭代理缓冲并设置足够的读超时，例如 Nginx 的 `proxy_buffering off; proxy_read_timeout 300s;`。当前程序没有账户系统，应只向受信任用户开放。它包含 Node API，不能直接作为 GitHub Pages 静态页面完整运行。

## 5. 数据与更新

- 会话、备注、模型设置和自定义牌阵保存在浏览器 localStorage 的 `arcana-desk.v1`。备份服务器目录不能备份浏览器会话；清理站点数据、切换浏览器或域名会影响访问。
- 升级前备份 `.env` 与使用中的浏览器数据，再执行 `git pull --ff-only`、运行检查和测试并重启服务。
- 牌义正文的参考来源与使用范围见 README。公开分发前需核对第三方内容授权。
