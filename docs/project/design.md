# Design charter

![S3aled](../assets/en/banner.svg)

Before drawing something, look here for what exists. A new reusable part goes in `apps/web/src/design/` and in this page.

## Colours and type

| | Hex | Use |
| --- | --- | --- |
| Paper, card | `#f4f1e9`, `#fbfaf5` | Backgrounds |
| Ink, soft ink | `#26312d`, `#626b66` | Text |
| Blue | `#7890bb`, `#566f9a` | Action, transfer |
| Sage | `#b8c9ad`, `#647c60` | On, done |
| Rose | `#e3c3c0`, `#a8706b` | Off, danger |
| Peach, mist | `#e9cfb0`, `#cad8e7` | Attention, information |

In the application, use the variables (`--ink`, `--paper`, `--accent`, `--tone-danger`…), never a hex value: each theme has its own.

- Titles in a serif, the interface in a sans-serif. Never under 11 px.
- Radii: 10, 14, 22, or a full pill.
- Movements: 0.16 s, 0.32 s or 0.55 s.

## Principles

1. **One part per need.** An on/off option is a `SettingToggleCard`, a list of choices has a `GooeyPill`, a transfer uses `TransferProgressView`.
2. **The melting effect is decoration.** Never on text, nor on the parent of a fixed element.
3. **Move `transform` and `opacity`**, not the layout.
4. **`prefers-reduced-motion`**: every movement has a still version.
5. **An impossible option is not shown.** An imposed one stays visible, with who imposes it.
6. **No confirmation window.** The button arms at the first click, acts at the second.
7. **Units inside the field**, on the right, in grey.
8. **Icons come from `Icon`**, never from a text character.
9. **A setting tells where its value comes from**: default, inherited, own.

## Parts

| Part | File | For |
| --- | --- | --- |
| `SettingToggleCard`, `ConfirmButton`, `ChoiceCards`, `EmptyState` | `design/components.tsx` | Options, actions, empty lists |
| `RoundedSwitch`, `TextField` | `control-fields.tsx` | Fields |
| `GooeyPill`, `GooeyBrandMark` | `design/gooey.tsx` | Choices, logo |
| `TransferProgressView`, `TransferScene` | `upload-flow.tsx`, `design/transfer-journey.tsx` | Sending and downloading |
| `Timeline` | `design/timeline.tsx` | Log and operations |
| `SettingSearch` | administration | `Ctrl K` |
| Shortcuts | `design/shortcuts.tsx`, `design/keyboard.ts` | Letters follow the real keyboard |
| Tokens and styles | `design/system.css` | Loaded last |

Buttons: `ds-button` (`primary`, once per area, `secondary`, `danger`) and `ds-icon-button`.

## The cursor

`GlobalCursor`, in `app-shell.tsx`, says what a click will do. An element describes itself with `data-cursor`, `data-cursor-icon` and `data-cursor-label`; one nested inside, with the same action, carries the same values.

- Its position is written straight to the page, with `transform`, outside React.
- The page is measured only when the target changes, never at each frame.
- It is off on touch screens, and still when less motion is asked for.
- A change on the same element transforms the icon in place, without a jump.

## The logo

Three dots, apart at rest. They melt together while something loads, and when the pointer is on them. The tab icon shows a ring during a transfer.

## Pictures of the documentation

Drawn by `scripts/visuals/build.mjs`, in each language. A sheet of paper with transparent margins, so that things can come out of it. Readable in the light and dark themes of GitHub, still when less motion is asked for, and never the only place where something is said.
