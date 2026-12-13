# Kritix No-Code Builder

Kritix is a TypeScript monorepo for a multi-tenant visual web application builder. It includes a MongoDB-backed Express API, JWT authentication, workspace permissions, multi-page app management, and a public app runtime. The React studio provides a 50-component editor, responsive canvas previews, autosave, publishing, 11 app theme presets, a separate dark/light editor appearance, and a local Ollama co-pilot. The backend workspace adds app-scoped entity and field management, relationship metadata and visualization, and a typed record engine for creating, searching, filtering, sorting, and paging through records.

## Requirements

- Node.js 20.11 or later
- npm 10 or later
- MongoDB 7 or later
- Redis 7 or later (optional in local dev; included automatically in Docker Compose)
- Docker & Docker Compose (for containerized Nginx + API + Redis + MongoDB hosting)

## Docker & Nginx Hosting (Production / Self-Hosting)

1. Set strong production secrets (`JWT_SECRET`, `INTEGRATION_ENCRYPTION_KEY`) and your public URL (`PUBLIC_SITE_URL=https://yourdomain.com`, `CLIENT_ORIGINS=https://yourdomain.com`).
2. Start all services (`mongodb`, `redis`, `api`, `nginx`) with:
   `docker compose up --build -d`
3. Provision MongoDB indexes once:
   `docker compose exec api node server/dist/scripts/createIndexes.js`
4. Open `http://localhost` (or your domain via Nginx). Nginx serves static Vite assets, caches immutable bundles, proxies `/api` to the API container, and serves `/robots.txt` and dynamic `/sitemap.xml` for SEO.

## Local setup

1. Copy `.env.example` to `.env` and set unique `JWT_SECRET` and `INTEGRATION_ENCRYPTION_KEY` values with at least 32 characters each. Keep the integration encryption key stable; changing it makes stored REST credentials unreadable. Production deployments must replace both development examples.
2. Start MongoDB and install dependencies with `npm install`.
3. Run both the API and the client with `npm run dev`.
4. Open the Vite URL shown in the terminal, create an account or sign in, and edit the first app in your workspace. Publish it to open its public `/live/:appSlug` route. To generate a complete app from the dashboard, start Ollama and install the model configured internally in `server/.env`. **Generate BBP** turns a short app description into a downloadable blueprint; **Build with AI** can upload that blueprint to generate and provision the app.

The API listens on port 4000 by default. The client dev server proxies `/api` requests to it. Build the shared package and both applications with `npm run build`; run strict TypeScript checks with `npm run typecheck`. Before production traffic, build the packages, provision indexes with `npm run db:indexes --workspace=@kritix/server`, then run `npm start`; production startup does not build indexes automatically.

## API outline

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/workspaces/:workspaceId/apps`, `POST /api/workspaces/:workspaceId/apps`
- `GET /api/apps/:appId`, `PATCH /api/apps/:appId`, `POST /api/apps/:appId/publish`, `POST /api/apps/:appId/unpublish`
- `GET /api/runtime/:appSlug` (public published-app AST and theme)
- `POST /api/runtime/:appSlug/query/:entityName` (published-app entity query with filters, sort, pagination, and relation resolution)
- `POST /api/apps/:appId/assets` (workspace-editor image upload; JPEG, PNG, WebP, GIF, AVIF up to 5 MB)
- `GET /api/assets/:assetId` (public immutable image asset)
- `GET /api/ai/status`, `POST /api/ai/chat` (authenticated Ollama proxy; chat responses use SSE)
- `POST /api/ai/generate-blueprint` (expands a short app description into a detailed downloadable BBP)
- `POST /api/ai/generate-app`, `POST /api/ai/create-generated-app` (validated full-stack app plan generation and creator-authorized provisioning)
- `GET|POST /api/runtime/:appSlug/:collectionName`
- `GET|PUT|DELETE /api/runtime/:appSlug/:collectionName/:recordId`
- `GET|POST /api/apps/:appId/entities`
- `GET|PATCH|DELETE /api/apps/:appId/entities/:entityId`
- `POST /api/apps/:appId/entities/:entityId/fields`
- `PUT|DELETE /api/apps/:appId/entities/:entityId/fields/:fieldId`
- `GET|POST /api/apps/:appId/relationships`
- `PUT|DELETE /api/apps/:appId/relationships/:relationshipId`
- `GET|POST /api/apps/:appId/entities/:entityId/records`
- `GET /api/apps/:appId/entities/:entityId/records/:recordId`
- `PUT|DELETE /api/apps/:appId/entities/:entityId/records/:recordId`
- `GET|POST /api/apps/:appId/roles`, `PATCH|DELETE /api/apps/:appId/roles/:roleId`
- `GET|POST /api/apps/:appId/end-users`, `PATCH|DELETE /api/apps/:appId/end-users/:accountId`
- `GET|PUT /api/apps/:appId/page-permissions`, `DELETE /api/apps/:appId/page-permissions/:permissionId`
- `GET|PUT /api/apps/:appId/data-permissions`, `DELETE /api/apps/:appId/data-permissions/:permissionId`
- `GET|POST /api/apps/:appId/integrations`, `PATCH|DELETE /api/apps/:appId/integrations/:integrationId`, `POST .../:integrationId/test`
- `GET|POST /api/apps/:appId/workflows`, `PATCH|DELETE /api/apps/:appId/workflows/:workflowId`
- `GET|POST /api/apps/:appId/reusable-components`, `PATCH|DELETE /api/apps/:appId/reusable-components/:componentId`
- `GET /api/apps/:appId/versions`, `POST /api/apps/:appId/versions/:versionId/restore`
- `GET|POST /api/apps/:appId/files`, `DELETE /api/apps/:appId/files/:fileId`, `GET /api/assets/:assetId/download`
- `POST /api/runtime/:appSlug/auth/login`, `POST /api/runtime/:appSlug/auth/change-password`

Published legacy collection reads/creation and published entity queries are public and rate-limited unless an entity data-permission rule requires an app account. Entity-record reads in the backend workspace require an authenticated workspace member; creating, replacing, or deleting entity records requires a workspace editor, admin, or owner token. Workspace scope always comes from the app resolved by its ID or published slug; clients cannot select another workspace in record payloads.
