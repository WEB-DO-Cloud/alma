# WhatsApp linked-device broker. Context is the repository root.
FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
COPY infra/sandboxes/computer/apt-security.sh /tmp/apt-security.sh
RUN /tmp/apt-security.sh \
  && apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY infra/whatsapp-linked/package.json infra/whatsapp-linked/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY infra/whatsapp-linked/broker.mjs infra/whatsapp-linked/config.mjs \
  infra/whatsapp-linked/server.mjs infra/whatsapp-linked/session.mjs ./
RUN mkdir -p /data && chown node:node /data \
  && /tmp/apt-security.sh --check && rm -f /tmp/apt-security.sh
ENV NODE_ENV=production
ENV ALMA_WHATSAPP_LINKED_STORAGE_DIR=/data
ENV ALMA_WHATSAPP_LINKED_BIND=0.0.0.0
ENV ALMA_WHATSAPP_LINKED_PORT=4318
USER node
EXPOSE 4318
HEALTHCHECK --interval=15s --timeout=5s --retries=8 \
  CMD node -e "fetch('http://127.0.0.1:4318/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
