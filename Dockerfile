# Builds the same site as GitHub Pages, at the same paths, so what works here works there.
FROM node:22-slim AS build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY recipes /app/recipes
COPY frontend ./
RUN NODE_ENV=production npm run build

# A copy of the printed book to look through on screen. Its codes open this site, not GitHub Pages.
FROM node:22-slim AS book
WORKDIR /app/book
COPY book/package.json book/package-lock.json ./
RUN npm ci
COPY recipes /app/recipes
COPY frontend/src/lib /app/frontend/src/lib
COPY book ./
RUN node build.mjs full --web https://recipes.mtb-crew.com/recipe-ingredient-lists /out

FROM nginx:alpine AS frontend
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/build /usr/share/nginx/html/recipe-ingredient-lists
COPY --from=book /out /usr/share/nginx/html/book
EXPOSE 80
