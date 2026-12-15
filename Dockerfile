# Stage 1: Build the static site. The output is plain HTML/JS, the same on every platform, so this
# stage runs once on the build machine's own platform; only the nginx stage is per-platform. Under
# QEMU emulation, npm ci for arm64 hung on GitHub's runners.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2: Serve with nginx
FROM nginx:alpine

COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/build /usr/share/nginx/html

EXPOSE 80
