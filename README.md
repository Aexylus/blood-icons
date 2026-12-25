# blood-icons

Popular open-source SVG icon packs packaged for [Blood](https://github.com/anomalyco/blood) (`0.0.23+`), with **sub-package isolation**, **100% tree-shakeable binary output**, **zero-texture-slot GPU vector rendering** for `pkg/ui`, and **analytic SVG 1.1 rasterization** via `pkg/svg`.

**31 icon packs · 56,621 icons** — updated to each pack's latest upstream release / commit.

> **Acknowledgments:** `blood-icons` is directly inspired by and modeled after [`react-icons`](https://github.com/react-icons/react-icons) by Goran Gajic, kamijin_fanta, and the `react-icons` contributors. Many thanks to `react-icons` for curating the pack lineup and conventions, and to the authors of every upstream icon set listed below. Each icon pack remains subject to its own upstream license.

## Icon Explorer & Draw-to-Search Website

A static, zero-AI, pure-math icon explorer lives in [`website/`](website/) built with **TanStack Start**, **Tailwind CSS**, and **shadcn/ui**, configured to deploy to GitHub Pages via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml):

- **Live URL (once GitHub Pages is enabled):** `https://aexylus.github.io/blood-icons/`
- **Draw-to-search:** At build time, `website/scripts/build-icon-index.mjs` rasterizes all 56,621 icons with `@resvg/resvg-js` into a compact `4×4×8` unsigned-orientation spatial HOG + `8×8` contour occupancy index (`shapes.bin.gz`). An in-browser Web Worker scores cosine similarity across all 56,621 icons with zero backend or ML models, including live stroke matching, undo/redo/clear, and cross-pack **Find Similar Shapes**.
- **Run locally:**

```sh
cd website
npm install
npm run dev
```

## Why this architecture works in Blood

1. **Per-pack sub-package isolation (`pkg/<pack>`):** Like importing `react-icons/lu` instead of all of `react-icons`, each pack lives in its own Blood workspace sub-package (`pkg/lu` -> `blood_icons.lu`, `pkg/tb` -> `blood_icons.tb`, ...) depending only on the tiny zero-dependency `pkg/blood_icons` core. Apps only parse and typecheck the pack(s) they add.
2. **Tree-shakeable binaries:** Every icon is exported as an individual standalone `pub fn <name>() -> blood_icons.Icon` (never a global slice or map registry). Blood's reachability lowering plus LLVM/LLD dead-code elimination (`/OPT:REF` / `--gc-sections`) strips every unreferenced icon function and string literal.
3. **Zero-texture-slot GPU vector drawing (`blood_icons.ui.draw`):** Renders SVG paths, elliptical arcs, curves, circles, ellipses, rounded rects, lines, and filled polygons directly through `ui.View.canvas_static` (`ui.canvas.Ctx` GPU strokes & triangles) — consuming **0** D3D12/Metal/Vulkan `ImageId` slots (important because `pkg/ui`'s D3D12 backend caps `MAX_IMAGES` at `256` per window).
4. **Full SVG 1.1 fallback (`render_rgba` / `IconTexCache`):** Multicolor, gradient, or high-segment icons render through Blood's pure-Blood `pkg/svg` anti-aliased renderer with bounded LRU `ImageId` caching.

## Installation

Add only the core, optional UI helper, and the icon pack(s) you need to `package.blood`:

```blood
deps: [
    Dep { name: "blood_icons", source: .Git { url: "https://github.com/Aexylus/blood-icons.git", tag: "v0.1.0", path: "pkg/blood_icons" } }
    Dep { name: "blood_icons.ui", source: .Git { url: "https://github.com/Aexylus/blood-icons.git", tag: "v0.1.0", path: "pkg/blood_icons_ui" } }
    Dep { name: "blood_icons.lu", source: .Git { url: "https://github.com/Aexylus/blood-icons.git", tag: "v0.1.0", path: "pkg/lu" } }
]
```

*(Or via CLI: `blood pkg add github:Aexylus/blood-icons@v0.1.0 --path=pkg/lu`)*

> **Note:** This repository is currently private while being finalized; once made public, the GitHub URLs above work directly for any Blood project.

## Usage

### Stateless GPU vector icon in `pkg/ui` (0 texture slots)

```blood
blood_icons.ui.draw(mut v, "icon_cam", blood_icons.lu.camera(), 18.0, ui.Color.from_rgb(0x1E232Eu32, 1.0))
blood_icons.ui.draw_stroke(mut v, "icon_search", blood_icons.lu.search(), 16.0, 1.75, ui.Color.from_rgb(0x5A6376u32, 1.0))
blood_icons.ui.draw_filled(mut v, "icon_star", blood_icons.lu.star(), 14.0, ui.Color.from_rgb(0xEAA032u32, 1.0))
```

### Standalone SVG string (CLI, web, exports)

```blood
let svg_markup = blood_icons.to_svg(blood_icons.lu.folder_open(), 24u32, "#E57A3B")
```

### Analytic RGBA8 rasterization (`pkg/svg`, ideal for multicolor packs like `fc` / `di`)

```blood
let surface = blood_icons.ui.render_rgba(blood_icons.fc.approval(), 32u32, "currentColor")?
```

For repeated textured icons in a `pkg/ui` window, use `blood_icons.ui.IconTexCache.new(64u64)`.

## Naming Conventions

- Function names are deterministic lowercase `snake_case` matching upstream icon names (e.g., `arrow-left` -> `arrow_left()`, `layout-grid` -> `layout_grid()`, `folder-open` -> `folder_open()`).
- Names starting with a digit are prefixed with `icon_` (e.g., `500px` -> `icon_500px()`).
- Names colliding with Blood keywords or prelude identifiers are suffixed with `_icon` (e.g., `copy` -> `copy_icon()`, `move` -> `move_icon()`, `type` -> `type_icon()`).
- Multi-variant packs keep clear prefixes/suffixes matching `react-icons` (e.g., `fa6`: `reg_*`, `md`: `outline_*`, `hi2`: `outline_*` / `mini_*`, `tb`: `*_filled`, `bi`: `solid_*` / `logo_*`, `ai`: `fill_*` / `outline_*` / `twotone_*`).

## Included Icon Packs (31 packs · 56,621 icons)

| ID | Pack | Namespace | Sub-package | Icons | Upstream Version/Commit | License | Project |
|---|---|---|---|---:|---|---|---|
| `ai` | Ant Design Icons | `blood_icons.ai` | `pkg/ai` | 848 | `7f2516ac9122` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://github.com/ant-design/ant-design-icons) |
| `bi` | BoxIcons | `blood_icons.bi` | `pkg/bi` | 4,063 | `3.0.0` | [MIT](https://github.com/atisawd/boxicons/blob/main/LICENSE) | [Link](https://github.com/atisawd/boxicons) |
| `bs` | Bootstrap Icons | `blood_icons.bs` | `pkg/bs` | 2,078 | `6cfbca311874` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://github.com/twbs/icons) |
| `cg` | css.gg | `blood_icons.cg` | `pkg/cg` | 704 | `ad0428df5491` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://github.com/astrit/css.gg) |
| `ci` | Circum Icons | `blood_icons.ci` | `pkg/ci` | 288 | `cec1364b5199` | [MPL-2.0](https://github.com/Klarr-Agency/Circum-Icons/blob/main/LICENSE) | [Link](https://circumicons.com/) |
| `di` | Devicons | `blood_icons.di` | `pkg/di` | 1,972 | `9a4bc2db2092` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://vorillaz.github.io/devicons/) |
| `fa` | Font Awesome 5 | `blood_icons.fa` | `pkg/fa` | 1,612 | `afecf2af5d89` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Link](https://fontawesome.com/) |
| `fa6` | Font Awesome 6 | `blood_icons.fa6` | `pkg/fa6` | 2,060 | `840c215f894f` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Link](https://fontawesome.com/) |
| `fc` | Flat Color Icons | `blood_icons.fc` | `pkg/fc` | 329 | `1bf90d5ff118` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://github.com/icons8/flat-color-icons) |
| `fi` | Feather | `blood_icons.fi` | `pkg/fi` | 287 | `4.29.2` | [MIT](https://github.com/feathericons/feather/blob/master/LICENSE) | [Link](https://feathericons.com/) |
| `gi` | Game Icons | `blood_icons.gi` | `pkg/gi` | 4,040 | `12920d656558` | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Link](https://game-icons.net/) |
| `go` | GitHub Octicons | `blood_icons.go` | `pkg/go` | 368 | `19.44.0` | [MIT](https://github.com/primer/octicons/blob/main/LICENSE) | [Link](https://octicons.github.com/) |
| `gr` | Grommet Icons | `blood_icons.gr` | `pkg/gr` | 637 | `e938b2ebe214` | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) | [Link](https://github.com/grommet/grommet-icons) |
| `hi` | Heroicons v1 | `blood_icons.hi` | `pkg/hi` | 460 | `b6de5792d3d5` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://github.com/tailwindlabs/heroicons) |
| `hi2` | Heroicons 2 | `blood_icons.hi2` | `pkg/hi2` | 972 | `616b7a4dbbf3` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://github.com/tailwindlabs/heroicons) |
| `im` | IcoMoon Free | `blood_icons.im` | `pkg/im` | 491 | `d006795ede82` | [CC BY 4.0](https://github.com/Keyamoon/IcoMoon-Free/blob/master/License.txt) | [Link](https://github.com/Keyamoon/IcoMoon-Free) |
| `io` | Ionicons 4 | `blood_icons.io` | `pkg/io` | 696 | `4.6.3` | [MIT](https://github.com/ionic-team/ionicons/blob/main/LICENSE) | [Link](https://ionicons.com/) |
| `io5` | Ionicons 5+ | `blood_icons.io5` | `pkg/io5` | 1,357 | `8.1.1` | [MIT](https://github.com/ionic-team/ionicons/blob/main/LICENSE) | [Link](https://ionicons.com/) |
| `lia` | Icons8 Line Awesome | `blood_icons.lia` | `pkg/lia` | 1,555 | `e07cf1bd2631` | [MIT](https://github.com/icons8/line-awesome/blob/master/LICENSE.md) | [Link](https://icons8.com/line-awesome) |
| `lu` | Lucide | `blood_icons.lu` | `pkg/lu` | 2,537 | `1.96.0` | [ISC](https://github.com/lucide-icons/lucide/blob/main/LICENSE) | [Link](https://lucide.dev/) |
| `md` | Material Design Icons | `blood_icons.md` | `pkg/md` | 4,341 | `10ecc1479061` | [Apache-2.0](https://github.com/google/material-design-icons/blob/master/LICENSE) | [Link](https://github.com/google/material-design-icons) |
| `pi` | Phosphor Icons | `blood_icons.pi` | `pkg/pi` | 9,072 | `2b75f3ad12b4` | [MIT](https://github.com/phosphor-icons/core/blob/main/LICENSE) | [Link](https://github.com/phosphor-icons/core) |
| `ri` | Remix Icon | `blood_icons.ri` | `pkg/ri` | 3,229 | `9fb7967c0a4c` | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) | [Link](https://github.com/Remix-Design/RemixIcon) |
| `rx` | Radix Icons | `blood_icons.rx` | `pkg/rx` | 332 | `112af91ad275` | [MIT](https://github.com/radix-ui/icons/blob/master/LICENSE) | [Link](https://icons.radix-ui.com/) |
| `si` | Simple Icons | `blood_icons.si` | `pkg/si` | 3,479 | `8bfa5320cbdd` | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [Link](https://simpleicons.org/) |
| `sl` | Simple Line Icons | `blood_icons.sl` | `pkg/sl` | 189 | `f3ed94dd797b` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://thesabbir.github.io/simple-line-icons/) |
| `tb` | Tabler Icons | `blood_icons.tb` | `pkg/tb` | 7,056 | `169bd1f5f60e` | [MIT](https://opensource.org/licenses/MIT) | [Link](https://github.com/tabler/tabler-icons) |
| `tfi` | Themify Icons | `blood_icons.tfi` | `pkg/tfi` | 352 | `9600186b24a7` | [MIT](https://github.com/thecreation/standard-icons/blob/master/modules/themify-icons/LICENSE) | [Link](https://github.com/lykmapipo/themify-icons) |
| `ti` | Typicons | `blood_icons.ti` | `pkg/ti` | 336 | `0aa64f6ce8b8` | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | [Link](https://www.s-ings.com/typicons/) |
| `vsc` | VS Code Codicons | `blood_icons.vsc` | `pkg/vsc` | 662 | `43b423c3ded3` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Link](https://github.com/microsoft/vscode-codicons) |
| `wi` | Weather Icons | `blood_icons.wi` | `pkg/wi` | 219 | `bb80982bf1f4` | [SIL OFL 1.1](https://scripts.sil.org/OFL) | [Link](https://erikflowers.github.io/weather-icons/) |

## Regenerating / Updating Icons

Requires Node.js and `git` (no npm dependencies needed):

```sh
node scripts/generate_icons.mjs
# Or update specific packs only (merges into icons_manifest.json):
node scripts/generate_icons.mjs --packs lu,tb
```

## Tree-Shaking Verification

Measured on Windows 11 x86_64 with Blood `0.0.23` (`blood build --release`) against `pkg/lu` (**2,537 Lucide icons**, **`971,897` bytes** / `949.1 KiB` raw source across `pkg/lu/src/*.blood`, of which `971,544` bytes are the 7 generated icon modules `icons_00.blood`–`icons_06.blood`). All three apps depend on both `blood_icons` and `blood_icons.lu`:

| Binary | Lucide Icons Called | Output | Exact Size (bytes) | Size (KiB) | Delta vs. Previous | Unused Icon Strings in `.exe` |
|---|---|---|---:|---:|---:|---|
| `zero.exe` | `0` (prints `"ok"`) | `ok` | `102,912` | `100.5 KiB` | — | None (`0`) |
| `one.exe` | `1` (`camera` + `to_svg`) | `camera:421` | `145,408` | `142.0 KiB` | `+42,496 B` *(adds `to_svg` + formatting + 1 icon)* | None (`camera` only; `folder`, `star`, `a-arrow-down`, `zoom-out` absent) |
| `three.exe` | `3` (`camera`, `folder`, `star` + `to_svg`) | `camera:421 folder:329 star:565` | `149,504` | `146.0 KiB` | `+4,096 B` *(1 PE 4 KiB page for 2 extra icons)* | None (`camera`, `folder`, `star` only; `a-arrow-down`, `zoom-out` absent) |

Even when importing the entire 2,537-icon Lucide package (`971.9 KB` of source), the release executable calling 1 icon is `145,408` bytes and adding 2 more icons adds only `4,096` bytes — confirming that all unreferenced icon functions and SVG path literals are completely dead-code-eliminated.

## License

The `blood-icons` generator script, `pkg/blood_icons`, and `pkg/blood_icons_ui` are licensed under the **MIT License** (see [LICENSE](LICENSE)).

Individual icon packs retain the licenses of their respective upstream projects listed in the table above.
