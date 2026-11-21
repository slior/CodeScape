# Plan

```adr-fitness
addModules:
  - path: src/added.ts
addImports:
  - from: src/added.ts
    specifier: fs
setTopLevelStatements:
  - module: src/added.ts
    kinds: [import]
```
