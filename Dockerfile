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

# Accounts, suggestions, approvals and MCP. Has Node and a browser too, because
# it rebuilds the site and the book itself whenever the recipes change.
FROM node:22-slim AS api
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 UV_PYTHON_INSTALL_DIR=/opt/python \
    PLAYWRIGHT_BROWSERS_PATH=/home/node/.cache/ms-playwright RECIPES_DATA_DIR=/data \
    PATH="/app/server/.venv/bin:$PATH"
COPY --from=ghcr.io/astral-sh/uv:0.10.7 /uv /usr/local/bin/uv
RUN mkdir /data && chown node:node /data
WORKDIR /app/book
COPY --from=book /app/book/package.json /app/book/package-lock.json ./
COPY --from=book /app/book/node_modules ./node_modules
RUN npx playwright-core install --with-deps --only-shell chromium && chown -R node:node /home/node && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/pyproject.toml server/uv.lock ./
RUN uv sync --frozen --no-dev --python 3.13
COPY --from=build /app/frontend/node_modules /app/frontend/node_modules
# Vite writes its compiled settings here on every build.
RUN install -d -o node -g node /app/frontend/node_modules/.vite-temp
COPY recipes /app/recipes
COPY frontend /app/frontend
COPY book /app/book
COPY server ./
USER node
EXPOSE 8000
# No access log: join and photo links are in the address.
CMD ["uvicorn", "app.asgi:application", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM nginx:alpine AS frontend
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/build /usr/share/nginx/html/recipe-ingredient-lists
COPY --from=book /out /usr/share/nginx/html/book
EXPOSE 80
