# Dashboard Smoked Glass QA

source visual truth:
E:/UserData/ChatFiles/xwechat_files/wxid_006rwi0ndmmf22_fe04/temp/RWTemp/2026-08/491021bed2116cf5f09eef9cd2ee34f0/a6e6ebaad7ee196d73808cb1bd0b28de.jpg

implementation:
http://127.0.0.1:8766/index.html

implementation screenshots:

- D:/CODEX_NEWWORLD/Codex-Dream-Skin/qa-dashboard-fixed.png
- D:/CODEX_NEWWORLD/Codex-Dream-Skin/qa-dashboard-7d.png
- D:/CODEX_NEWWORLD/Codex-Dream-Skin/qa-dashboard-theme-menu.png

viewport: 1191 x 728 CSS px, device scale factor 1
source pixels: 1191 x 730
implementation pixels: 1176 x 719 (browser capture excludes the vertical scrollbar)
density normalization: none; both captures are 1x desktop screenshots, with the 2px source-height and scrollbar-width difference recorded rather than scaled away
states: default 24h empty state, 7d empty state, theme menu open
console errors: none (browser error/warn log empty)

## Full-view comparison

The final implementation preserves the reference's broad visual language: cool grey-blue translucent outer glass, darker translucent inner panels, high-contrast numeric hierarchy, a compact two-column layout, and blue/purple/orange data accents. The Codex-specific tilted account cards remain visible on the left, while the right panel contains summary KPIs and the trend chart.

The source image contains populated provider/model data and the implementation preview is intentionally disconnected from live usage endpoints, so the implementation shows the tested empty-data state (--, No usage data yet, and No model data yet). This is an expected preview-state difference, not a styling failure.

## Focused-region comparison

The left account region and the right chart region were compared together with the full view because the supplied reference does not provide separate crops. The focused checks covered:

- translucent outer window and nested panel contrast;
- balance-card rotation, overlap, border highlights, and readable values;
- summary-card spacing and numeric alignment;
- chart background, axis placement, legend placement, and empty-state centering;
- theme-menu contrast over the title bar and range controls.

## Findings

No actionable P0, P1, or P2 differences remain after the correction pass.

The first browser capture exposed a P2 layout defect: .plot > :not(.cc-tooltip) overrode the absolute positioning of chart children, pushing the empty-state message into the legend/footer area. The fix removed that position: relative override and constrained the desktop window/chart heights to the viewport. The final capture shows the empty message centered inside the plot, with the legend and footnote separated below it.

The follow-up 7d empty-state check exposed a smaller stale-label issue: switching ranges without daily data left the 24h labels in the x-axis. `renderDailyAxis()` now clears the axis when the daily dataset is empty, so the empty chart no longer presents hourly labels as daily data.

The live Windows Dashboard service was also checked against the local session store. It populated the real model list, Requests/Tokens totals, hourly line chart, and 7-day model bars. A `null` third-party balance now remains `--` with its read-only status instead of being coerced to a false `0.00` value. The root page margin is reset so the software window fits the desktop viewport without an extra scrollbar.

The final live pass reads the current Codex provider label from CC-Switch only when its read-only `base_url` matches the Codex config; the tested provider now renders as `Kuapi` instead of the generic `custom`. The inner panel/card alpha was reduced one step and the model list expanded to show the available four-model dataset without relying on scrolling.

## Interaction checks

- 24h remains selected by default and renders the hourly chart state.
- Clicking 7d changes the heading to Recent 7 days and applies the is-bars chart state.
- Empty 7d data clears the previous hourly x-axis labels instead of showing a misleading time scale.
- The skin switcher opens a readable translucent menu and reports aria-expanded=true.
- The browser console has no error or warning entries.
- Full Windows regression tests pass, including renderer injection, dashboard server, usage aggregation, Dashboard UI, and Liquid Glass preview contracts.

## Follow-up polish

- Live usage data will populate the model rows, KPI values, line/area series, and 7d grouped bars when the host connects its local session logs.
- The source image has a populated monitor-specific header and additional model detail; those are intentionally not copied into Codex-specific copy or data contracts.

final result: passed
