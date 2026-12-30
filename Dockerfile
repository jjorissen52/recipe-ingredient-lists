# Builds the same site as GitHub Pages, at the same paths, so what works here works there.
FROM node:22-slim AS build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY recipes /app/recipes
COPY frontend ./
RUN NODE_ENV=production npm run build

FROM nginx:alpine AS frontend
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/build /usr/share/nginx/html/recipe-ingredient-lists
EXPOSE 80
