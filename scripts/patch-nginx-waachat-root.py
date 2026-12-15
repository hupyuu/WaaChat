#!/usr/bin/env python3
"""
给 nginx 补一个 `location = /waachat`（前缀根，无尾斜杠）。

为什么必须有：
  · WaaChat 的 Next basePath=/waachat → Next 会把 /waachat/ 308 成 /waachat（去尾斜杠）；
  · 但 `location ^~ /waachat/` **接不住** /waachat（少一个斜杠，前缀不匹配）
    → 请求落到主站的 `location /` → 主站 301 加尾斜杠 → 又回到 /waachat/ → **无限重定向**；
  · 精确匹配 `location = /waachat` 优先级最高，让「前缀根」直接进 WaaChat 容器：
        /waachat/  →(Next 308)→ /waachat →(容器 307)→ /waachat/login ✓
    循环被打断。
"""
import shutil
import sys
import time

SRC = '/root/app-nginx/conf/default.conf.src'

BLOCK = '''    # ---- 前缀根（无尾斜杠）必须单独精确匹配 ----
    # ⚠️ `location ^~ /waachat/` 接不住 `/waachat`（前缀少一个斜杠就不匹配），
    #    请求会落到主站的 `location /`，主站再把尾斜杠加回来 → 与 Next 的
    #    「去尾斜杠」规则互相打架 → 浏览器报「重定向太多次」。
    #    这里用精确匹配把前缀根直接交给 WaaChat 容器，循环就断了。
    location = /waachat {
        proxy_pass $waachat_upstream;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $connection_upgrade;
        proxy_buffering   off;
        proxy_cache       off;
        chunked_transfer_encoding on;
        proxy_read_timeout 3600s;
        proxy_send_timeout 300s;
        client_max_body_size 25m;
        add_header Content-Security-Policy   "frame-ancestors *" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
        add_header X-Content-Type-Options    "nosniff" always;
        add_header Referrer-Policy           "strict-origin-when-cross-origin" always;
    }

'''

s = open(SRC, encoding='utf-8').read()

if 'location = /waachat {' in s:
    print('! 已经存在 location = /waachat，无需改动')
    sys.exit(0)

anchor = '    location ^~ /waachat/ {'
if anchor not in s:
    print('! 找不到锚点 location ^~ /waachat/，请人工检查')
    sys.exit(1)

shutil.copy2(SRC, SRC + '.bak-' + time.strftime('%Y%m%d-%H%M%S'))
out = s.replace(anchor, BLOCK + anchor, 1)
with open(SRC, 'w', encoding='utf-8') as f:
    f.write(out)
print('✓ 已插入 location = /waachat（精确匹配前缀根）')
