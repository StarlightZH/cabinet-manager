# 前端构建 + 后端运行，两阶段。最终镜像不带 node_modules 和源码工具链。
FROM node:20-bookworm-slim AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
# 国内网络直连 npm 官方源经常超时，用镜像源。换回官方源就把 registry 那行删掉。
RUN npm config set registry https://registry.npmmirror.com \
    && npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    TZ=Asia/Shanghai \
    CABINET_DATA_DIR=/data \
    CABINET_BACKUP_DIR=/backup \
    CABINET_STATIC_DIR=/app/static

WORKDIR /app

# tzdata 让容器里的「今天」是北京时间（药品到期计算依赖它）；
# curl 只给 HEALTHCHECK 用。
# 容器内不走宿主机 docker daemon 的代理，直连 deb.debian.org 单包要几分钟，
# 所以先换清华源（新老两种 sources 格式都覆盖）。
RUN set -eux; \
    for f in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
        [ -f "$f" ] && sed -i 's|deb.debian.org|mirrors.tuna.tsinghua.edu.cn|g' "$f"; \
    done; \
    apt-get update \
    && apt-get install -y --no-install-recommends tzdata curl \
    && rm -rf /var/lib/apt/lists/* \
    && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -i https://pypi.tuna.tsinghua.edu.cn/simple -r requirements.txt

COPY backend/app ./app
COPY --from=frontend /build/dist ./static

RUN mkdir -p /data /backup

EXPOSE 8088

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8088/healthz || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8088", "--proxy-headers"]
