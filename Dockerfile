FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3411
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --chown=0:0 public ./public
COPY data/seed.json ./data/seed.json
COPY package.json ./
# Static files are public and must be readable by the non-root runtime user,
# regardless of permissions in the host checkout. Keep them root-owned.
RUN find /app/public -type d -exec chmod 0755 {} + \
    && find /app/public -type f -exec chmod 0644 {} + \
    && mkdir -p /app/uploads && chown node:node /app/uploads
USER node
# Fail the image build with an actionable diagnostic instead of serving a broken hero.
RUN test -f /app/public/assets/kupferkessel.png \
    && test -r /app/public/assets/kupferkessel.png \
    && test -s /app/public/assets/kupferkessel.png \
    || (echo "Fehler: public/assets/kupferkessel.png fehlt, ist leer oder nicht lesbar." >&2; exit 1)
EXPOSE 3411
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/ready',{signal:AbortSignal.timeout(3500)}).then(async r=>{console.log(r.status,await r.text());process.exitCode=r.ok?0:1}).catch(e=>{console.error(e.name,e.cause?.code);process.exitCode=1})"
CMD ["node","dist/server.js"]
