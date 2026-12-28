FROM node:24-alpine
WORKDIR /app
COPY server.ts ./
COPY public ./public
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
CMD ["node", "server.ts"]
