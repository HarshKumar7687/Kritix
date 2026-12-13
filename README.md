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

## Phase 1 low-code features

- **Entity-backed pages:** In the frontend editor, choose **Add page → Backend entity records**. Pick an entity and Kritix creates a page with a collection-bound Repeater and fields from that entity. The page reads live data after publishing; its runtime request still obeys role, field, and record permissions. Components can also bind to backend entities from the Inspector’s Data tab, and Forms/Buttons can run create, update, or delete actions.
- **Dynamic lists and reusable blocks:** A collection-bound Repeater renders its children once per record. Select a component or layout group in the canvas and use **Save selected** in the component drawer to make an app-scoped reusable block; click a saved block to insert a fresh copy.
- **Roles and data permissions:** Create an app role, assign it to an end-user account, and grant page access. End users sign in at the published `/live/:appSlug` URL. A new account must change its temporary password (5 character minimum) before it can use the app. End-user tokens are app-scoped and cannot create or edit Kritix workspace apps. Entity rules configure read/create/update/delete permissions, readable and writable fields, and record filters. Rules for multiple roles combine as a union; filters within each role rule combine with AND.
- **REST integrations and workflows:** Add a connector under **Backend → REST APIs**, save its credential, and test a relative path. Credentials are encrypted at rest with `INTEGRATION_ENCRYPTION_KEY`; requests require public HTTPS domains, DNS addresses are checked and pinned, redirects are blocked, responses are limited to 1 MB, and requests time out after 12 seconds. Under **Backend → Workflows**, run up to 20 REST actions when records are created, updated, or deleted. Request bodies and paths can use `{{record.field}}`, `{{recordId}}`, and `{{event}}`. Workflow calls run synchronously with record writes and have no retry queue yet.
- **Files and versions:** The Backend Files tab stores creator-managed PDF, text, CSV, JSON, and ZIP files in GridFS (up to 25 MB each); image assets keep using the existing image upload flow. The Versions tab keeps up to 100 restorable snapshots of frontend pages, theme, and publish state. It does not snapshot entity records or REST credentials.

The production index provisioning command includes the role, data-permission, version, integration, workflow, and reusable-component indexes: `npm run db:indexes --workspace=@kritix/server`.

The AI proxy connects to `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`) and uses only the model pinned by server configuration; the UI does not expose a model name or selector. Each AI request uses `OLLAMA_TIMEOUT_MS` (default 600,000 ms, maximum 900,000 ms); restart the API after changing server environment values. Full-stack generation may make one additional, bounded repair request only after the initial model response completes but fails validation; a timeout is not retried. On timeout, retry once, then reduce the blueprint's pages, entities, or detail if it recurs. Ollama connection failures, upstream disconnects, HTTP errors, and generation timeouts are reported separately. Authenticated chat requests identify the app and selected page; the server verifies workspace read access and supplies a bounded context of app pages, component types, entity fields, relationships, and the current AST. Ollama content streams as `ready`, `token`, `done`, and `error` SSE events.

The dashboard's **Generate BBP** flow accepts a short app description and asks Ollama for schema-constrained structured requirements; the server deterministically formats and validates those requirements as an implementation-ready Markdown `.bbp` file with consistent page grants, entity fields, relationships, and supported page components. If essential product or access semantics are unclear, generation returns a clarification instead of inventing grants. Download the BBP from the result panel, then upload it through **Build with AI → Upload BBP** to generate the full application. The upload flow also supports `.txt`, `.md`, and Word `.docx`; Kritix extracts text locally in the browser. PDF extraction is not included. The alternative manual mode collects the app name and description, target audience, requested pages and features, backend data requirements, optional roles, and theme. Each path produces a schema-validated plan for entity fields, primary keys, auto-number fields, entity relationships, role-to-page access, and frontend page ASTs using the existing 50-component registry. Data pages include entity-bound Repeaters and CRUD forms. Review the plan before provisioning; Kritix creates the app, entities, relationship metadata, roles, page permissions, pages, and initial version snapshot in the existing models. Generated REST integrations are not activated automatically because their URLs and secrets must be supplied by the app creator; configure those in **Backend → REST APIs** after generation.

The studio co-pilot renders streamed Markdown without interpreting raw HTML. It accepts an AST proposal only after parsing and validating it with the shared `appAstSchema`. Applying a proposal compares it with the AST snapshot sent for that generation, merges new nodes and changed fields by node ID into the current canvas, and preserves nodes the model omitted so a delayed response does not silently remove later canvas work.

Select an `Image` component to paste a source URL or upload an image. Uploads are workspace-authorized, rate-limited, stored in MongoDB GridFS, and served from an immutable asset URL. SVG is not accepted; the upload limit is 5 MB per image. To compose a page, select a Section, Grid, Stack, Card, or other container before clicking a component to add it inside. You can also drag a component onto a container.

Add a `Carousel` from the Media group to create a slide area. Select it, then add an Image or any other component from the drawer; each child becomes one slide. Drag components onto the carousel to add slides as well. The Inspector lets you show arrows and slide indicators, and optionally enable automatic advance on the published app. Automatic advance pauses when reduced motion is enabled.

To collect form data, add a `Form`, then add `Input`, `Textarea`, and `Button` components inside it. The Inspector lets you configure field labels, unique names, input types, dropdown options, defaults, and required validation. Set the button action to `Submit form`, then open the Form's Data tab and connect it to a collection. After publishing, each response is saved as a record and the form displays its success or error state. `Grid` and Form layouts adapt their configured column count to narrower screens; Grid also has separate row and column spacing controls.

The component drawer contains 50 components across Structure, Layout, Content, Actions, Media, Interactive, Forms, Charts, Data, and Utilities. Structure stays in order: a `Container` can contain `Section` or `Hero` components, but a `Section` cannot contain another `Container` or `Section`; use Grid, Stack, or Box for its inner layout. Available drawer items follow the selected parent's allowed child types, and the same rules validate saved and AI-generated ASTs. Existing invalid children are lifted to the canvas root on editor load so their content is preserved.

Open an app in the editor and choose **Backend** beside the page tabs to open its data workspace. Entity creation asks for a primary-key property name and type. You can edit that field later or mark another scalar property as the primary key; primary-key values are required and unique, and existing values are migrated when its name or type changes. Kritix keeps a separate internal record ID so links remain stable. Fields support defaults, required/unique rules, type-specific validation, and auto numbering. Auto-number fields can use a prefix and suffix on String fields, a starting point, and an atomic sequence that continues across server restarts. The Relationships screen visualizes connections and supports one-to-one, one-to-many, and many-to-many relationships; self-relations are rejected, and many-to-many record links are stored in a separate junction collection. The Data Records screen generates forms and columns from entity fields and provides search, one-field filtering, sorting, and pagination.

Entity metadata is stored separately from apps. Entity records share the existing centralized `AppRecord` MongoDB collection and are distinguished by `entityId`; legacy collection-based runtime records keep a null `entityId` and remain isolated from private entity records. Authenticated workspace editors can manage app roles, end-user accounts, and role-to-page permission records; passwords are stored as hashes, and role/page references are validated against the same app. Creator-only middleware protects app editing and backend design. Published page permissions and entity data permissions are enforced by the runtime API. Relationship fields store ObjectId references; many-to-many links use `EntityRelationLink` documents. The component renderer binds Repeater, Table, Chart, forms, and other components to entity queries and actions.

The component library includes reusable navigation, footer, form, media, commerce, content, data display, and utility blocks. The editor's dark/light appearance preference is stored separately from each app's theme preset.

Hero sections have Aurora, Centered, Split with Media, Compact Banner, and Minimal designs. Edit the headline, description, eyebrow, and action link in the Inspector; add an Image inside a split hero for its media column. Add a `Chart` from the Charts group to create bar, line, area, or donut charts. Enter manual data as one `label, value` pair per line, or connect a collection and map the numeric value and label fields.

Every API error uses `{ "error": { "code": string, "message": string, "details"?: unknown } }`. Authentication uses `Authorization: Bearer <token>`.

The client uses Tailwind CSS through its Vite plugin and Framer Motion for AST entrance and hover presets. `ASTRenderer` supports the shared component union, sanitizes links and inline styles, honors reduced-motion preferences, reads collection and record bindings from the published runtime API, and submits bound forms to create records. Text props resolve `{{field}}` and dotted paths such as `{{customer.name}}` from the current record context; a collection-bound `Repeater` renders its children once per record.
