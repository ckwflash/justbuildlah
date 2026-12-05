// Flatten dist layout after tsc (rootDir=..): keep only dist/src.
// tsc emits dist/hdb-app/src + dist/hdb-classifier; runtime resolves sibling
// classifier TS via tsx, so the classifier JS copies are removed.
const fs = require("node:fs");

const dist = path => `dist/${path}`;
fs.rmSync(dist("src"), { recursive: true, force: true });
fs.rmSync(dist("src-tmp"), { recursive: true, force: true });
fs.rmSync(dist("hdb-app/scripts"), { recursive: true, force: true });
fs.renameSync(dist("hdb-app/src"), dist("src-tmp"));
fs.rmSync(dist("hdb-classifier"), { recursive: true, force: true });
fs.rmSync(dist("hdb-app"), { recursive: true, force: true });
fs.renameSync(dist("src-tmp"), dist("src"));
console.log("postbuild: dist flattened to dist/src");
