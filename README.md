# sw3d

sw3d reads a source folder and writes a city you can walk in a browser. Packages are districts, folders are buildings, and classes or classless files are boxes. Roads point from the importer to the imported. External packages sit on the courtyard rim as portals.

Requires Node.js 18 or newer.

## Usage

Install dependencies, then build. The analyze build also builds the viewer, which `snapshot` copies into the output directory.

```bash
npm install
npx nx build analyze
```

The command is `codescape`. Install it once with the steps in [Installing the command](#installing-the-command), then:

```bash
codescape snapshot ~/dev/dialectic --out /tmp/sw3d-dialectic
codescape view /tmp/sw3d-dialectic
```

`view` prints a URL such as `http://127.0.0.1:54610/` and serves until you stop it with Ctrl-C. Open that URL in a browser.

`--out` must sit outside the folder you analyze. Publishing `assets/`, `index.html`, or `world.json` on top of that folder is refused.

`snapshot` accepts `--config <file>`, repeated `--ignore <glob>`, and `--open`. `--open` starts the viewer on the new snapshot, so you can skip the separate `view` command.

```
codescape snapshot <folder> --out <dir> [--config <file>] [--ignore <glob>]... [--open]
codescape view <dir>
```

### Controls

Click the view to capture the mouse. While the mouse is captured, the aim mark stays at the center of the view and moving the mouse looks around. Otherwise the mark follows the pointer. The name sits above the mark. A circle means the district or building under the mark can be entered. Clicking selects the block under the mark. The side panel shows its name, kind, path, what it depends on, and what uses it.

| Input | Action |
| --- | --- |
| W / S | Walk forward / back along the look direction |
| A / D | Strafe |
| Shift | Walk faster |
| V | Toggle a top-down view of the courtyard. The first press releases the mouse. Press V again to return to where you were; the mouse is captured again only if it was captured before |
| Enter, or scroll up | Step into the district or building under the aim mark |
| Escape, or scroll down | Step back out to the parent courtyard |
| Breadcrumb | Jump straight to that ancestor |

You can only enter a district or building in the current courtyard. Boxes and portals stay put. Walking stays on the courtyard floor. Look, walking, and scrolling pause while the camera eases between courtyards. Look and walking also pause in the top-down view.

## Installing the command

`@sw3d/analyze` publishes an npm bin named `codescape`. It runs `packages/analyze/dist/bin.js`, which starts with `#!/usr/bin/env node`. npm writes the platform shim: a symlink on macOS and Linux, and `codescape.cmd` on Windows.

From the repository root, after `npx nx build analyze`:

```bash
npm link -w @sw3d/analyze
```

Run that once for this clone and this Node version. A later analyze build overwrites `dist/bin.js`, and the linked `codescape` command uses that file.

Link again when you change the bin entry, switch Node versions, move or reclone the repository, or after `npm unlink`. The global npm bin directory has to be on `PATH`. nvm, Homebrew, and the Node.js installers add it.
