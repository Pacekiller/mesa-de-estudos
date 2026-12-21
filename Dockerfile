# Imagem do servidor da Mesa: o PocketBase serve a API e a interface (dist/) na mesma origem.
# Usada pelo docker-compose.yml; URLs e portas ficam destacadas lá.

# 1. Compila a interface e baixa o PocketBase (versão e SHA-256 em scripts/get-pocketbase.js).
FROM node:22-bookworm-slim AS build
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates unzip \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY scripts/get-pocketbase.js scripts/
RUN mkdir server && node scripts/get-pocketbase.js
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# 2. Só o necessário para rodar, com um usuário sem privilégios.
FROM alpine:3.22
RUN apk add --no-cache ca-certificates && adduser -D -H -u 1000 mesa
WORKDIR /app
COPY --from=build /app/server/pocketbase server/pocketbase
COPY --from=build /app/dist dist
COPY server/pb_hooks server/pb_hooks
COPY server/pb_migrations server/pb_migrations
# Os volumes novos herdam o dono destas pastas.
RUN mkdir -p server/pb_data server/voz && chown mesa:mesa server/pb_data server/voz
USER mesa

ENV MESA_PORTA=8090
EXPOSE 8090

# --automigrate=false: mudanças feitas no painel /_/ ficam no banco (volume); não viram arquivos
# de migração dentro do contêiner, que se perderiam no próximo deploy.
CMD ["sh", "-c", "exec ./server/pocketbase serve --http=0.0.0.0:${MESA_PORTA} --dir=server/pb_data --migrationsDir=server/pb_migrations --hooksDir=server/pb_hooks --publicDir=dist --automigrate=false --origins=${MESA_ORIGINS:?defina MESA_ORIGINS}"]
