FROM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages ./packages
RUN npm ci --no-audit --no-fund && npm run build

FROM node:22-alpine AS dependencies
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/cli/package.json packages/cli/
COPY packages/node/package.json packages/node/
COPY packages/profile/package.json packages/profile/
COPY packages/web/package.json packages/web/
RUN npm ci --omit=dev --no-audit --no-fund -w @turbofire/cli

FROM node:22-alpine
RUN install -d -o node -g node -m 700 /tmp/turbofire
WORKDIR /opt/turbofire
COPY --from=dependencies /src/node_modules node_modules
COPY packages/cli/package.json packages/cli/
COPY packages/cli/src packages/cli/src
COPY packages/profile/package.json packages/profile/
COPY packages/profile/src packages/profile/src
COPY --from=web /src/packages/web/dist packages/web/dist
USER node
ENTRYPOINT ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--max-old-space-size=8192", "--max-semi-space-size=128", "/opt/turbofire/packages/cli/src/turbofire.ts"]
CMD ["open", "--listen", "0.0.0.0:7227"]
