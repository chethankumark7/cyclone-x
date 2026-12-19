# CYCLONE-X frontend image: Next.js production build served by `next start`.
# Build from the repository root. BACKEND_URL is needed AT BUILD TIME because
# Next.js bakes the /api/py/* rewrite into the build.
#   docker build -f deploy/frontend.Dockerfile \
#     --build-arg BACKEND_URL=http://backend:8000 -t cyclone-x-frontend .
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./

ARG BACKEND_URL=http://backend:8000
ENV BACKEND_URL=${BACKEND_URL}
RUN npm run build

FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production

# Copy the built app (server, static assets, public files, runtime dependencies).
COPY --from=builder /app ./

EXPOSE 3000
CMD ["npm", "run", "start"]
