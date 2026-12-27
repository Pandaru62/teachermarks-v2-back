// Jest 29 runs CommonJS. Convert the ESM dependencies of sanitize-html for tests only.
const ts = require('typescript');
module.exports = {
  process(source) {
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
    });
    return { code: outputText };
  },
};
