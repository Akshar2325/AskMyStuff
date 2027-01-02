FROM node:24-slim
WORKDIR /app
RUN npm install -g pnpm@12.30.1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

# These values are written into the build.
ARG API_URL=http://api:8000
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_MAX_PAGES=700
ENV NEXT_PUBLIC_MAX_PAGES=$NEXT_PUBLIC_MAX_PAGES
ENV API_URL=$API_URL NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start"]
