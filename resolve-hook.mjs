import module from 'node:module';
if (typeof module.registerHooks === 'function') {
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      try { return nextResolve(specifier, context); }
      catch (err) {
        if (err?.code !== 'ERR_MODULE_NOT_FOUND') throw err;
        if (!/\.(?:ts|tsx|mts|cts)(?:$|\?)/.test(context.parentURL ?? '')) throw err;
        if (!/^\.\.?\//.test(specifier)) throw err;
        const m = specifier.match(/(\.(?:js|mjs|cjs))($|\?)/);
        if (!m) throw err;
        const fallbacks = { '.js': ['.ts', '.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
        for (const ext of fallbacks[m[1]] ?? []) {
          try { return nextResolve(specifier.slice(0, m.index) + ext + specifier.slice(m.index + m[1].length), context); } catch {}
        }
        throw err;
      }
    },
  });
}
