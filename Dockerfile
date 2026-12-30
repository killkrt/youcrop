# syntax=docker/dockerfile:1

# The interface is plain files, so build it once on the host's own architecture.
FROM --platform=$BUILDPLATFORM node:26-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY vite.config.ts ./
COPY src ./src
RUN npm run build

# Standalone yt-dlp build: needs no Python and can update itself in place (yt-dlp -U).
FROM node:26-alpine AS yt-dlp
ARG YTDLP_VERSION=2026.12.12
WORKDIR /download
RUN set -eu; \
    case "$(apk --print-arch)" in \
      x86_64) file=yt-dlp_musllinux ;; \
      aarch64) file=yt-dlp_musllinux_aarch64 ;; \
      *) echo "unsupported architecture: $(apk --print-arch)" >&2; exit 1 ;; \
    esac; \
    base="https://github.com/yt-dlp/yt-dlp/releases/download/$YTDLP_VERSION"; \
    wget -q "$base/$file" "$base/SHA2-256SUMS"; \
    grep " $file\$" SHA2-256SUMS | sha256sum -c -; \
    mv "$file" yt-dlp; \
    chmod 755 yt-dlp

FROM node:26-alpine
# tini forwards stop signals and reaps the processes left by yt-dlp and ffmpeg.
RUN apk add --no-cache ffmpeg tini
# YouTube needs an external JavaScript runtime; yt-dlp uses Node only when told to.
RUN echo '--js-runtimes node' > /etc/yt-dlp.conf
RUN mkdir -p /data /opt/yt-dlp && chown node:node /data /opt/yt-dlp
# The folder and the file belong to the app's user, so yt-dlp can replace itself.
COPY --from=yt-dlp --chown=node:node /download/yt-dlp /opt/yt-dlp/yt-dlp

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY src/shared ./src/shared
COPY src/server ./src/server
COPY --from=web /app/dist/web ./dist/web

ENV NODE_ENV=production \
    PATH=/opt/yt-dlp:$PATH \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data
USER node
EXPOSE 3000
VOLUME /data
ENTRYPOINT ["tini", "--"]
CMD ["node", "src/server/main.ts"]
