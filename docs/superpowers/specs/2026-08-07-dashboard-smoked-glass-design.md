# Dashboard Smoked Glass Visual Design

## Goal

Refine the Windows Dashboard so it has the transparency and typographic clarity of the supplied DeepSeek Monitor reference, while preserving the existing Codex dashboard behavior: left-side account/model cards, right-side usage trends, tilted layered balance cards, theme switching, and 24h/7d chart modes.

Reference image:
`E:/UserData/ChatFiles/xwechat_files/wxid_006rwi0ndmmf22_fe04/temp/RWTemp/2026-08/491021bed2116cf5f09eef9cd2ee34f0/a6e6ebaad7ee196d73808cb1bd0b28de.jpg`

## Visual Direction

Use a layered smoked-glass treatment rather than a black dashboard or a fully transparent pane.

- The window is a cool grey-blue translucent surface. The underlying Codex background remains faintly visible but does not compete with data.
- Content panels are darker than the window but remain translucent; no large region uses opaque pure black.
- Account and model cards use the highest local opacity for readability, with restrained inner highlights, thin borders, soft blur, and low-contrast shadows.
- Keep the existing balance-card tilt and offset layering. The overlap must remain intentional and must not obscure labels or values.
- Use blue as the primary accent, purple for secondary model data, and orange for cost/secondary metrics.

## Layout

- Preserve the two-column dashboard: accounts/models on the left and usage analytics on the right.
- The left column contains official quota, third-party balance, and model usage. Account cards remain visually dominant and aligned within the accounts panel.
- The right column contains compact KPI values followed by the usage chart. The chart must fit the available window without clipping its labels or tooltip.
- At the existing non-fullscreen window size, all primary values, labels, controls, and chart axes must remain inside their cards. Model lists may scroll when real model data exceeds the available height.

## Typography and Content Hierarchy

- Use a thin Windows-native sans-serif stack for labels and headings, with a stronger weight only for section titles and key values.
- Increase the visual size of balance, quota, request, token, and cost values without increasing card height enough to cause overflow.
- Use consistent numeric alignment and compact secondary labels. Avoid duplicate account/provider labels and avoid long Chinese explanatory text in the main surface.
- Preserve accessible focus states and readable contrast for both dark and light Codex skins.

## Behavior

- Theme switching continues to change Codex skin accents without changing account configuration.
- The 24h view remains a line/area trend with input/output/cost tooltip details.
- The 7d view remains a grouped model-colored bar chart, with a legend derived from actual model data.
- Empty or unavailable data uses compact placeholders and never changes the surrounding layout dimensions.
- Tooltips and chart labels are allowed to render outside the plot's clipping box while remaining within the dashboard window.

## Implementation Boundaries

- Scope the change to `windows/dashboard/index.html` and the focused dashboard UI tests unless a test fixture or token helper requires a small adjacent edit.
- Do not change authentication, CC-Switch configuration, API keys, provider switching, or real usage-data collection in this visual pass.
- Reuse the existing liquid-glass token system and theme variables; tune their values and component application rather than introducing a second styling system.

## Verification Criteria

1. The supplied reference and the updated Dashboard show the same visual state at a comparable viewport.
2. The background is faintly visible through the window and panel surfaces, while text and numbers remain clearly readable.
3. Tilted account cards remain layered without text overlap or clipping.
4. Both chart modes render within their card, and tooltip/axis content is not clipped.
5. Existing dashboard tests and visual smoke tests pass, including the empty-data state.
