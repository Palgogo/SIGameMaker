FROM node:24-bookworm-slim
WORKDIR /app
COPY server.mjs workspace-store.mjs original-archive-store.mjs workspace-ops.mjs workspace-media.mjs ./
COPY web ./web
RUN mkdir -p /data && chown node:node /data
USER node
ENV PORT=4173 DATA_DIR=/data
EXPOSE 4173
CMD ["node","server.mjs"]
