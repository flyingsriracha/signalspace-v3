# SignalSpace — GUI Redesign v3.0

This is the **full SignalSpace application** rebuilt under `signalspace-v3/` (separate from `signalspace/`). It includes the same **protocol stack, workers, stores, and panels** as the legacy app, with v3-focused enhancements:

- **Dockview** workspace with **theme-aware** classes (`dockview-theme-light` / `dockview-theme-abyss`).
- **Real panels** wired for catalog types: Message Window, Visualization, Signal Watch, Bus Statistics, Hardware, Filter, Recording, Replay, Project, Database, Virtual Bus Config, Hardware Onboarding, Browser Compatibility (inline), DTC, XCP, Flash, Script Editor, Signal Discovery, AI Copilot (dev client).
- **Toast stack** (`ToastHost` + `useToastStore`) for command bar / theme feedback.
- **Design tokens** for v3 panel chrome: `.ss-panel-container` (container queries), `.ss-panel-header`, `.ss-panel-body`, density variables.
- **Welcome overlay** and **layout** metadata branded as v3.

## Specs

[`.kiro/specs/gui-redesign-v3/`](../.kiro/specs/gui-redesign-v3/)

## Commands

```bash
cd signalspace-v3
npm install
npm run dev              # default :3000
npx next dev -p 3001     # if signalspace/ uses 3000
npm run build
npm run test             # Vitest (when tests are added)
```

## Porting note

Core code was **copied** from `signalspace/` so v3 runs standalone. To fix bugs in shared logic long-term, consider a **shared package** or **sync policy** between the two trees.
