# 部署与运维

## 一、部署拓扑

| 项 | 值 |
|---|---|
| 主机 | 群晖 NAS（DSM 7.x，x86_64） |
| 部署目录 | `<部署目录>`（下文用这个占位符，替换成你自己的路径） |
| 容器名 | `cabinet` |
| 镜像 | `cabinet-manager:1.0` |
| 端口 | `8088`（仅内网） |
| 数据卷 | `./data` → 容器 `/data`（SQLite + 上传图片） |
| 备份卷 | `<备份目录>` → 容器 `/backup` |
| 内存上限 | 1024MB（OCR 引擎常驻三百多兆，512MB 会被 OOM kill） |
| 重启策略 | `unless-stopped` |

访问地址：`http://<NAS地址>:8088`

> 这份文档是通用版，不含具体机器信息。如果你在自己的部署机上维护了
> `docs/DEPLOY.local.md`（已被 `.gitignore` 排除），真实主机型号、卷路径、
> 磁盘余量、同网段端口占用都记在那里，对照着替换本文的占位符即可。

## 二、文件都放在哪

```
<部署目录>/
├── Dockerfile            两阶段构建：node 打前端 → python 跑后端
├── docker-compose.yml    端口、卷、内存、环境变量
├── frontend/             前端源码（React + Vite）
├── backend/
│   ├── app/              FastAPI 应用
│   ├── requirements.txt
│   └── smoke_test.py     27 项接口冒烟测试
├── scripts/              部署辅助脚本（见下）
└── data/                 运行时生成（**首次启动前必须先 mkdir**，见下方注意事项）
    ├── cabinet.db        SQLite 数据库（位置、物品、账号、备份记录）
    └── uploads/YYYY/MM/  物品照片，每张存两档主图 + @s 缩略图
```

### 两个已经踩过的坑

**1. `data/` 目录要先手工建。** Docker 不会替 bind mount 自动创建宿主目录，
第一次 `up` 会报 `Bind mount failed: '<部署目录>/data' does not exist`：

```bash
echo '密码' | sudo -S -p '' sh -c 'mkdir -p <部署目录>/data && chmod 777 <部署目录>/data'
```

权限给 777 是因为容器内跑的是 root，而上传的文件落在宿主要能读写；
容器写入的文件属主会是 root，从 DSM 文件管理器里看不了属主也别慌，是正常的。

**2. 容器内不走 daemon 的代理，apt 直连极慢。** 拉镜像走的是 docker daemon 的代理，
但 `RUN apt-get install` 在构建容器里执行，不继承那个代理——直连 `deb.debian.org`
单个 1.4MB 的包能磨 700 秒。所以 Dockerfile 里先把 Debian 源换成清华镜像：

```dockerfile
RUN set -eux; \
    for f in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
        [ -f "$f" ] && sed -i 's|deb.debian.org|mirrors.tuna.tsinghua.edu.cn|g' "$f"; \
    done; ...
```

换完 apt 阶段从十几分钟降到几秒。npm 用 npmmirror、pip 用清华源，同理。

## 三、常用命令

群晖的 docker 不在默认 PATH 里，且需要 root，所以统一用绝对路径 + sudo：

```bash
# 看容器状态
echo '密码' | sudo -S -p '' /usr/local/bin/docker ps --filter name=cabinet

# 看日志（实时）
echo '密码' | sudo -S -p '' /usr/local/bin/docker logs -f --tail 100 cabinet

# 重启
cd <部署目录> && echo '密码' | sudo -S -p '' /usr/local/bin/docker compose restart

# 停止 / 启动
echo '密码' | sudo -S -p '' /usr/local/bin/docker compose stop
echo '密码' | sudo -S -p '' /usr/local/bin/docker compose up -d
```

## 四、改了代码怎么更新

```bash
# 1. 本机：重新打包（排除依赖和运行时数据）
cd <项目根>
tar -czf /tmp/cabinet-src.tgz \
  --exclude='frontend/node_modules' --exclude='frontend/dist' \
  --exclude='backend/.venv' --exclude='backend/data' --exclude='backend/backups' \
  --exclude='__pycache__' --exclude='*.pyc' --exclude='._*' \
  -C cabinet-manager Dockerfile docker-compose.yml .dockerignore frontend backend scripts

# 2. 上传（群晖没开 SFTP 子系统，scp 用不了，走 SSH channel）
./backend/.venv/bin/python scripts/nas.py upload /tmp/cabinet-src.tgz <部署目录>/src.tgz

# 3. 解包并重建
./backend/.venv/bin/python scripts/nas.py run "cd <部署目录> && tar -xzf src.tgz && find . -name '._*' -delete"

# 4. 重建并重启（--build 只重建变化的那层，前端/后端改动都在 COPY 之后，比较快）
./backend/.venv/bin/python scripts/nas.py run "cd <部署目录> && /usr/local/bin/docker compose up -d --build" --sudo
```

> **构建依赖外网**。这台 NAS 的 docker daemon 配了代理 `<局域网代理地址>:1082`，
> 而 Mac 上的代理默认只监听回环地址。构建前如果拉不到镜像，
> 在本机跑 `python scripts/proxy_forward.py` 把 1082 转发到局域网即可，用完关掉。

> **构建别挂在前台 SSH 会话上**。`docker compose build` 跑十几分钟，
> paramiko 的 `stdout.read()` 到 600 秒就抛超时，连接一断 NAS 上的构建也跟着被杀，
> 白等一轮。正确做法是丢到后台并把日志落文件，本地只轮询：
>
> ```bash
> ./backend/.venv/bin/python scripts/nas.py run "echo '密码' | sudo -S -p '' sh -c \
>   'cd <部署目录> && setsid nohup /usr/local/bin/docker compose --progress plain build > build.log 2>&1 < /dev/null & sleep 2; echo STARTED'"
>
> # 过一会看进度（tail 只读当前尾部，不会阻塞）
> ./backend/.venv/bin/python scripts/nas.py run "tail -25 <部署目录>/build.log"
> ```
>
> 前端 `npm ci` 和基础镜像层有 buildkit 缓存，只有改了代码的 COPY 层之后会重跑。

## 五、备份

- **自动**：每天 03:00 由容器内的 APScheduler 触发，用 SQLite 在线备份 API 生成一致性快照
- **位置**：`<备份目录>/cabinet-YYYYMMDD-HHMMSS.db`
- **保留**：最近 30 份，超出自动删除最旧的
- **手动**：设置页「自动备份」点一下，或 `curl -X POST http://<NAS地址>:8088/api/backups`（需登录 cookie）

恢复方法：

```bash
# 停容器 → 替换数据库 → 起容器
cd <部署目录>
echo '密码' | sudo -S -p '' /usr/local/bin/docker compose stop
cp data/cabinet.db data/cabinet.db.bak
cp <备份目录>/cabinet-YYYYMMDD-HHMMSS.db data/cabinet.db
rm -f data/cabinet.db-wal data/cabinet.db-shm
echo '密码' | sudo -S -p '' /usr/local/bin/docker compose start
```

注意：备份只含数据库，**不含照片文件**。照片在 `data/uploads/`，
要完整备份的话把整个 `data` 目录一起复制走。

## 六、账号

- 首次打开网页会引导创建管理员，密码 bcrypt 加密存库（`users.password_hash`）
- 管理员可在「我的 → 账号与成员」创建成员、重置密码、停用账号
- 登录失败限速：同一 IP 10 分钟内错 8 次，锁 10 分钟

**忘记密码**（容器内执行）：

```bash
echo '密码' | sudo -S -p '' /usr/local/bin/docker exec -it cabinet python -c "
import bcrypt, sqlite3
pw = b'新密码'
h = bcrypt.hashpw(pw[:72], bcrypt.gensalt(rounds=11)).decode()
c = sqlite3.connect('/data/cabinet.db')
c.execute('UPDATE users SET password_hash=? WHERE username=?', (h, 'admin'))
c.commit(); print('已重置 admin 的密码')
"
```

## 七、清空数据

设置页底部有「清空所有位置与物品」，要求手打「清空全部数据」确认，
会先自动备份一份再删。账号和设置保留。

演示数据只在**第一次**部署时导入一次，靠 `settings` 表里的 `seed_done` 标记把关。
清空后重启容器不会再冒出来——这一点是刻意做的，早期版本用「位置表为空就导入」
判断，结果清了重启又全回来。

想让演示数据回来，手工删掉这个标记再重启：

```bash
echo '密码' | sudo -S -p '' /usr/local/bin/docker exec cabinet python -c "
import sqlite3; c = sqlite3.connect('/data/cabinet.db')
c.execute(\"DELETE FROM settings WHERE key='seed_done'\"); c.commit(); print('标记已清')
"
cd <部署目录> && echo '密码' | sudo -S -p '' /usr/local/bin/docker compose restart
```

## 八、合并 / 拆分的语义（改过一轮，别再改回去）

编辑器里合并两个格子时，**被吃掉的格子里的物品要转到保留下来的那一格**。
后端 `PUT /layout` 的 `CellIn.absorb` 就是干这个的：前端把被并掉的格子 id 放进
absorb，后端在同一事务里 `UPDATE items SET location_id=宿主 ...`。

早期版本没有这一步，被并掉的格子只是"退回未布局"，物品跟着它一起从柜体视图里
消失了 —— 看起来就像数据丢了。三处必须同时成立：

1. **宿主按位置选，不按点击顺序**。优先选已经站在外接矩形左上角的那一格，
   其次是电器格（保住电视），最后才退回第一个。否则格子会"跳位"、名字和物品
   按点击顺序随机留下。
2. **物品在草稿阶段就要算进宿主**（前端 `itemsIn()`）。后端要保存后才搬，
   但界面不能显示旧的件数，否则用户以为丢了。
3. **两个电器位不能合并**，直接拦。并成一格必然丢一台电器。

拆分只是把 `row_span/col_span` 缩回 1，空出来的区域变成空格，不恢复原来的多个格子
（要恢复用撤销）。这是刻意的：拆分是"缩小"，不是"还原历史"。

回归测试：`backend/test_merge.py` 17 项，覆盖物品转移、跨柜防护、重叠校验。

## 八点五、自动填充的语义（别退回成"只填未布局"）

工具栏那个按钮等于**一键把柜子排满**，两步可同时发生：

1. 有「未布局的位置」→ 按创建顺序（`sort_order`）依次落进空位，行优先，从上到下、从左到右；
2. 填完还有剩余空位 → 用新格子（`第R行 · 第C列`）补齐。

第一版只做了第 1 步，导致两个致命问题：**空柜子点了完全没反应**（9 个空格、0 个未布局，
直接 return 一句 toast），而新建柜子恰恰是最需要这个按钮的时候；同时绝大多数已有柜子
"0 空位 + 0 未布局"，点下去也只是弹一句 2 秒的提示，看起来就像按钮坏了。

现在的规则：**只要还有空位，点击就一定有可见结果**。没有空位时按钮变「已排满」并禁用，
title 写明原因，用户点之前就知道会发生什么。按钮文字也随状态变：
`自动填充`（有未布局）/ `补满 N`（只有空位）/ `已排满`（都没有）。

## 九、返回按钮走层级，不走浏览历史

左上角那个「返回」**永远回上一级**，不是"回上一个页面"：

| 当前页 | 返回目标 |
|---|---|
| 位置详情 `/loc/:id` | 所在柜体 `/cabinet/:parentId` |
| 柜体 `/cabinet/:id` | 所在房间 `/room/:parentId` |
| 编辑器 `/cabinet/:id/edit` | 柜体视图 `/cabinet/:id` |
| 房间 `/room/:id` | 位置总览 `/locations` |
| 物品 `/item/:id` | 这件东西所在位置 |
| 账号 / 打印 / 管理位置 | `/settings` / `/locations` / `/locations` |

实现：`data.js` 的 `hrefOf(id)` / `parentHrefOf(id)` 算路径，`TopBar` 的 `back`
属性传字符串就用它跳转（传 `true` 才退回 `nav(-1)`，目前没有页面这么做）。

**为什么不能继续用 `nav(-1)`**：一是语义对不上，二是从 URL、二维码扫码、收藏夹
直接进来时历史里没有上一页，`nav(-1)` 会退到站外或空白页。

**保存布局后跳转必须用 `replace`**。早期是 `nav('/cabinet/id')`（push），历史栈变成
`[…, /cabinet/c1, /cabinet/c1/edit, /cabinet/c1]`，用户从柜体视图点「返回」就被
弹回刚保存完的编辑页 —— 看起来像"保存没生效"。编辑器和物品表单的保存、以及编辑器
的「预览」离开，全都用 `{ replace: true }`。

## 十、技术栈备忘

| 层 | 选择 | 为什么 |
|---|---|---|
| 后端 | FastAPI + 原生 sqlite3 | 表就 6 张，ORM 是负担；同步路由跑在线程池，SQLite 足够 |
| 会话 | Cookie + DB 里的 session 表 | 比 JWT 好撤销，改密码/停用能立刻踢人 |
| 图片 | Pillow 压两档 | 手机上格子拼贴用 420px 缩略图，详情页才加载 1600px 主图 |
| 二维码 | qrcode 生成 PNG | 位置短码 → `/p/<token>` → 302 到位置详情 |
| 定时备份 | APScheduler | 容器里没有 cron，一个后台线程最省事 |
| 前端数据 | 全量拉取 + 内存镜像 | 家里几千条数据一次拉完，搜索统计零延迟 |
| 前端写入 | 打接口成功后更新镜像 | 不做乐观更新，避免失败时状态不一致 |

### 位置/格子的数据模型

**网格不是独立实体，是 Location 的坐标字段。** 同一个 `locations` 表同时装
房间、柜子、格子、收纳盒，靠 `kind` + `cell_row/cell_col/row_span/col_span` 区分。

电器位（电视、洗衣机）也只是多一个 `fixture` 字段。好处是：
列表、搜索、二维码、导出全部复用同一份数据，不存在"网格表和位置表双写"的问题。
删柜子时外键 CASCADE 一次带走所有格子，不用手写递归删除。

唯一的特殊处理在编辑器：**所有改动都在前端草稿里，点保存才发一个 PUT**，
后端在同一个事务里校验重叠、删除、更新、插入，要么全成要么全不动。
