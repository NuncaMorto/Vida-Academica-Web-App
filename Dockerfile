FROM node:22-alpine

ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0

WORKDIR /app

COPY package.json server.mjs ./
COPY server ./server
COPY mcp ./mcp
COPY public ./public

USER node

EXPOSE 8080

CMD ["node", "server.mjs"]
