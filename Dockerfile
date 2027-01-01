FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY index.html manifest.json ./
COPY css ./css
COPY js ./js
COPY server ./server
COPY assets/bg ./assets/bg
COPY assets/ui ./assets/ui
COPY assets/characters ./assets/characters

RUN rm -rf assets/characters/*/frames assets/ui/raw_buttons.jpg

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server/server.js"]
