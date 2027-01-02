ARG ALPINE_VERSION=3.24
FROM node:22-alpine${ALPINE_VERSION} AS build
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build && npm prune --omit=dev

# Use the same musl-based distribution as the builder. Copy the Node binary,
# not the npm/Yarn toolchain or an entire general-purpose OS image.
FROM alpine:${ALPINE_VERSION}
WORKDIR /app
ENV NODE_ENV=production PORT=3411
RUN apk upgrade --no-cache \
    && apk add --no-cache ca-certificates libstdc++ libatomic \
    && addgroup -g 1000 node && adduser -D -u 1000 -G node -h /home/node node
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --chown=0:0 public ./public
COPY data/seed.json ./data/seed.json
COPY package.json ./
# Keep public files root-owned and readable; preserve the existing upload UID.
RUN find /app/public -type d -exec chmod 0755 {} + \
    && find /app/public -type f -exec chmod 0644 {} + \
    && mkdir -p /app/uploads && chown node:node /app/uploads
USER node
RUN test -f /app/public/assets/kupferkessel.png \
    && test -r /app/public/assets/kupferkessel.png \
    && test -s /app/public/assets/kupferkessel.png \
    || (echo "Fehler: public/assets/kupferkessel.png fehlt, ist leer oder nicht lesbar." >&2; exit 1)
# Actually encode a JPEG; catches native sharp/libvips and musl problems.
RUN node -e "require('mongodb'); require('nodemailer'); require('sharp')({create:{width:8,height:8,channels:3,background:'red'}}).jpeg().toBuffer().then(b=>{if(b[0]!==255||b[1]!==216)throw Error('JPEG encoding failed')}).catch(e=>{console.error(e);process.exitCode=1})"
EXPOSE 3411
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/ready',{signal:AbortSignal.timeout(3500)}).then(async r=>{console.log(r.status,await r.text());process.exitCode=r.ok?0:1}).catch(e=>{console.error(e.name,e.cause?.code);process.exitCode=1})"
CMD ["node","dist/server.js"]
