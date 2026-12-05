FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json ./
COPY src ./src
COPY public ./public

RUN mkdir -p /app/data /app/private-media \
    && chown -R node:node /app

USER node

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/app/data/repwise.db
ENV MEDIA_DIR=/app/private-media

EXPOSE 3000

CMD ["npm", "start"]
