FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    TZ=Asia/Shanghai \
    PORT=3003 \
    HOSTNAME=0.0.0.0

RUN addgroup -g 1001 -S nodejs && adduser -S -u 1001 -G nodejs nextjs \
    && mkdir -p /app/data/uploads && chown -R nextjs:nodejs /app/data

COPY --chown=nextjs:nodejs public ./public
COPY --chown=nextjs:nodejs db ./db
COPY --chown=nextjs:nodejs .next/standalone ./
COPY --chown=nextjs:nodejs .next/static ./.next/static

USER nextjs
EXPOSE 3003

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const b=(process.env.NEXT_PUBLIC_BASE_PATH||'').replace(/\/+$/,'');const hit=(p)=>fetch('http://127.0.0.1:3003'+p+'/api/health').then(r=>r.ok);hit(b).then(ok=>process.exit(ok?0:1)).catch(()=>hit('').then(ok=>process.exit(ok?0:1)).catch(()=>process.exit(1)))"

CMD ["node", "server.js"]
