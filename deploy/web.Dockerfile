FROM node:22-alpine AS build

WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci

COPY web/ ./
RUN npm run build

FROM nginx:1.29-alpine

COPY web/nginx/nginx.conf /etc/nginx/nginx.conf
COPY web/nginx/site.conf deploy/nginx.con[f] /tmp/nginx/

RUN cp /tmp/nginx/site.conf /etc/nginx/conf.d/default.conf \
    && if [ -f /tmp/nginx/nginx.conf ]; then cp /tmp/nginx/nginx.conf /etc/nginx/nginx.conf; fi \
    && rm -rf /tmp/nginx

COPY --from=build /web/dist /usr/share/nginx/html
