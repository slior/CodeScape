# Plan

```adr-fitness
removeImports:
  - from: src/a.ts
    specifier: fs
setTopLevelStatements:
  - module: src/a.ts
    kinds: [declaration]
```
