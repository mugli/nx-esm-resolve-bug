# Nx 23 ESM Resolve Bug — Minimum Reproduction

Demonstrates a bug in Nx 23.1.1 where the daemon's sync generator loading cannot resolve `.js` → `.ts` imports when workspace packages are loaded from TypeScript source via `customConditions`.

## The Bug

Nx passes `customConditions` from `tsconfig.base.json` as `--conditions` to the daemon process, causing `import()` to resolve workspace packages to their TypeScript source. Node's ESM resolver cannot map `.js` → `.ts` without a resolve hook. Nx has this hook internally ([`nodeNextEsmResolveHook`](https://github.com/nrwl/nx/blob/23.1.1/packages/nx/src/plugins/js/utils/register.ts#L146-L181)) but never registers it in the daemon's sync generator loading path.

## Prerequisites

- Node.js 24+ (tested with 24.19.0 — see `.nvmrc`)
- pnpm 10+

## Reproduction Steps

```bash
# 1. Install dependencies (lockfile ensures deterministic versions)
pnpm install --frozen-lockfile

# 2. Build both packages (sync generator needs dist to exist)
pnpm exec tsc -p packages/utils/tsconfig.json
pnpm exec tsc -p packages/nx-plugin/tsconfig.json

# 3. Run nx sync — this triggers the sync generator and FAILS
pnpm exec nx reset
pnpm exec nx sync
```

### Confirming it's a hook registration issue

Disabling the daemon forces in-process execution where the hook gets registered through a different startup path:

```bash
# Succeeds — proving the hook works when registered in time
NX_DAEMON=false pnpm exec nx sync
```

### Confirming the suggested fix works

The included `resolve-hook.mjs` implements the same logic Nx already has internally. Passing it via `NODE_OPTIONS` (which the daemon inherits) ensures it's registered at process startup:

```bash
# Succeeds WITH the daemon enabled
pnpm exec nx reset
NODE_OPTIONS="--import=file://$(pwd)/resolve-hook.mjs" pnpm exec nx sync
```

## Expected

The sync generator loads successfully, importing `@example/utils` from source (via the `source` custom condition in `tsconfig.base.json`).

## Actual

```text
NX   The workspace is probably out of sync because a sync generator failed to run

[@example/nx-plugin:sync]: Cannot find module '.../packages/utils/src/lib/greet.js'
imported from .../packages/utils/src/index.ts
```

Node's ESM resolver cannot map `./lib/greet.js` → `./lib/greet.ts` because Nx's internal resolve hook is never registered in the daemon process for this code path.

## Root Cause

The daemon's sync generator loading path does not register [`nodeNextEsmResolveHook`](https://github.com/nrwl/nx/blob/23.1.1/packages/nx/src/plugins/js/utils/register.ts#L146-L181) before executing `import()` on the generator module. The hook exists in Nx's codebase and works correctly (proven by the `NX_DAEMON=false` and `NODE_OPTIONS` tests above), but is never activated in the daemon process for this flow.

The [daemon spawn](https://github.com/nrwl/nx/blob/23.1.1/packages/nx/src/daemon/client/client.ts#L1334-L1341) already passes `--conditions` args but does not pass `--import` with the resolve hook:

```typescript
const backgroundProcess = spawn(
  process.execPath,
  [
    ...getPluginResolveConditionNodeArgs(), // passes --conditions
    join(__dirname, `../server/start.js`),
  ],
  // ...
);
```

## Suggested Fix

Pass `--import` with a preload module that registers the resolve hook at daemon startup — before any sync generator loading occurs. This requires creating a new `.mjs` file that wraps the existing `nodeNextEsmResolveHook` logic:

```diff
--- a/packages/nx/src/daemon/client/client.ts
+++ b/packages/nx/src/daemon/client/client.ts
@@ -1334,6 +1334,8 @@
     const backgroundProcess = spawn(
       process.execPath,
       [
+        '--import',
+        join(__dirname, '../../plugins/js/utils/nodenext-esm-resolve-preload.mjs'),
         // Spawn with the same resolve conditions Nx uses for plugin entries so a
         // source-loaded plugin's transitive workspace imports resolve to source.
         ...getPluginResolveConditionNodeArgs(),
```

The new `nodenext-esm-resolve-preload.mjs` file would call `module.registerHooks({ resolve: nodeNextEsmResolveHook })` at import time — identical logic to what `ensureNodeNextEsmResolverRegistered()` already does, but packaged as an ESM preload module that Node executes at process startup.

## Structure

```text
packages/
  utils/              # ESM library with .js extension imports in source
    src/index.ts      # exports from './lib/greet.js' (NodeNext convention)
    src/lib/greet.ts
  nx-plugin/          # ESM Nx plugin that depends on @example/utils
    src/index.ts      # createNodesV2 plugin entry (minimal no-op)
    src/generators/   # sync generator that imports @example/utils
    generators.json   # registers the sync generator

tsconfig.base.json    # customConditions: ["source"] → resolve to TS source
nx.json               # registers plugin + global sync generator
resolve-hook.mjs      # standalone hook for verifying the fix via NODE_OPTIONS
```
