# The frontend as a production image: a Vite build served by nginx, which also
# proxies /api to the BFF so the browser sees one origin (the session cookie
# stays same-site). Build from frontend/:
#
#   docker build -t arcus-web frontend
#
# VITE_* values are compiled into the bundle, so they are build arguments, not
# runtime settings. BFF_UPSTREAM (where nginx finds the BFF) and the
# installation's names (APP_NAME, PLATFORM_NAME, COMPANY_NAME, BRAND_MARK,
# served as /config.js) are runtime ones: one image runs as any product.

ARG NODE_IMAGE=node:24.22.1-alpine3.24
ARG NGINX_IMAGE=nginx:1.30.7-alpine3.24

# --- build -------------------------------------------------------------------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Relative /api: the same origin that served the page, proxied by nginx below.
ARG VITE_API_MODE=live
ARG VITE_BFF_URL=/api
ARG VITE_APP_NAME=Intertec
ARG VITE_PLATFORM_NAME=Servicedesk
ARG VITE_DEFAULT_LOCALE=en
ENV VITE_API_MODE=${VITE_API_MODE} \
    VITE_BFF_URL=${VITE_BFF_URL} \
    VITE_APP_NAME=${VITE_APP_NAME} \
    VITE_PLATFORM_NAME=${VITE_PLATFORM_NAME} \
    VITE_DEFAULT_LOCALE=${VITE_DEFAULT_LOCALE}
RUN npm run build

# --- runtime -----------------------------------------------------------------
FROM ${NGINX_IMAGE}
# The base image's OS security fixes (security/README.md).
RUN apk upgrade --no-cache
# The image renders /etc/nginx/templates/*.template with envsubst at start.
ENV BFF_UPSTREAM=http://bff:4000     APP_NAME=Intertec     PLATFORM_NAME=Servicedesk     COMPANY_NAME=Intertec     BRAND_MARK=intertec
# security.txt (SEC-21). The mailbox must exist and be watched; renew the
# expiry before it passes (docs/security/vulnerability-disclosure.md).
ENV SECURITY_CONTACT=mailto:security@intertecsys.com     SECURITY_POLICY_URL=https://intertecsys.com/security/disclosure-policy     SECURITY_TXT_EXPIRES=2027-11-30T00:00:00.000Z
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
# Non-root (SEC-06): nginx runs as its own user from the start. The pid file
# goes to /tmp; the rendered config and cache directories belong to nginx, so
# the root filesystem can be read-only with those three on tmpfs (compose,
# Helm). Port 80 still works: Docker lets unprivileged processes bind low
# ports in a container, and Kubernetes gets the same through a sysctl.
RUN sed -i -e '/^user /d' -e 's#^pid .*#pid /tmp/nginx.pid;#' /etc/nginx/nginx.conf \
    && chown -R nginx:nginx /var/cache/nginx /etc/nginx/conf.d \
    && chmod -R g+w /var/cache/nginx /etc/nginx/conf.d
USER nginx
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
