FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /var/data && chown node:node /var/data
# The hosted Linux x64 image runs a small quantized model without external API calls.
COPY inference ./inference
RUN if [ "$(uname -m)" = "x86_64" ]; then \
      apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates && \
      rm -rf /var/lib/apt/lists/* && \
      npm ci --prefix inference --omit=optional --ignore-scripts && node inference/download.js; \
    fi
ENV EMBEDDED_LLM=1
COPY src ./src
COPY public ./public
USER node
ENV HOST=0.0.0.0 PORT=3000 DB_FILE=/var/data/demo.sqlite NODE_ENV=production
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","src/server.js"]
