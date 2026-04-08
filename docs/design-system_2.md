```markdown
# Design System Document: The Artisanal Tabletop

## 1. Overview & Creative North Star
**Creative North Star: "The Curated Collector"**
This design system moves away from the sterile, plastic-wrapped feel of mass-market e-commerce. Instead, it draws inspiration from the atmosphere of a private library or a high-end atelier. We are not just selling "products"; we are curating "artifacts."

To achieve this, the design system rejects the rigid, boxy constraints of standard web grids. We embrace **intentional asymmetry**, where imagery may bleed off the edge of a container, and **editorial layering**, where high-contrast typography overlaps subtle textures. The goal is a digital experience that feels as tactile and weighted as a linen-finish game board or a hand-carved wooden meeple.

---

## 2. Colors & Surface Philosophy
The palette is rooted in nature and prestige—deep forest greens provide the foundation, while burnished golds and warm earth tones provide the "light."

### The "No-Line" Rule
**Borders are forbidden for structural sectioning.** We define boundaries through tonal shifts. A section should end and another begin because the background transitions from `surface` to `surface-container-low`, not because a 1px line tells the user to stop.

### Surface Hierarchy & Nesting
Treat the UI as a physical tabletop. 
- **Base Layer:** Use `surface` (#121412) for the primary background.
- **Sectioning:** Use `surface-container-low` (#1a1c1a) to define large content areas.
- **Focus Elements:** Use `surface-container-high` (#292a28) for nested elements like cards or sidebars.
- **The "Glass & Gradient" Rule:** For floating navigation or modal overlays, use `surface_variant` (#333533) at 80% opacity with a `24px` backdrop blur. Apply a subtle linear gradient from `primary_container` to `surface` to give the "glass" a deep, mossy tint.

### Signature Textures
To evoke "wood and paper," apply a low-opacity (2-3%) grain texture overlay across the entire site. Use `secondary` (#e9c176) sparingly for gold-leaf accents on CTA states or decorative icons.

---

## 3. Typography
Our typography is a dialogue between the tradition of the board game (Serif) and the precision of the rules (Sans-Serif).

- **Display & Headlines (Noto Serif):** These are our "title cards." Use `display-lg` for hero moments with tight letter-spacing (-0.02em). The high contrast of Noto Serif conveys luxury and heritage.
- **Body & Titles (Manrope):** A modern, technical sans-serif that ensures clarity. Use `body-lg` for descriptions, ensuring a line-height of 1.6 for maximum readability against dark backgrounds.
- **Labels (Manrope):** Use `label-md` in all-caps with increased letter-spacing (0.1em) for metadata like "Player Count" or "Difficulty Level" to create an editorial, "museum-label" feel.

---

## 4. Elevation & Depth
In this design system, depth is "felt," not "seen."

- **The Layering Principle:** Instead of shadows, use color. To lift a card from the background, place a `surface-container-highest` card on top of a `surface-container-low` background. The subtle shift from #333533 to #1a1c1a creates a sophisticated, natural lift.
- **Ambient Shadows:** If an element must float (e.g., a "Buy Now" fab), use a shadow color tinted with `on-surface` at 5% opacity. The blur should be expansive (`blur: 40px`, `y: 20px`) to mimic the soft glow of a desk lamp over a board.
- **The "Ghost Border" Fallback:** If accessibility requires a border, use the `outline-variant` token at 15% opacity. It should be barely perceptible, acting more as a hint of an edge than a hard stop.

---

## 5. Components

### Buttons
- **Primary:** Background `secondary` (#e9c176), text `on-secondary` (#412d00). Use the `md` (0.375rem) roundedness. No shadow; instead, use a subtle inner-glow (border-top: 1px solid white at 10% opacity).
- **Secondary:** Ghost-style with a `primary` (#b4cdb8) text color. On hover, the background transitions to `primary_container` (#1b3022).

### Cards & Lists
- **Rule of No Dividers:** Never use a horizontal line to separate list items. Use 24px of vertical space or a `surface-container-lowest` background on alternating items.
- **The "Linen" Card:** Game cards should use `surface-container-high`, the `lg` (0.5rem) corner radius, and a subtle inner-stroke of `outline-variant` at 10% to mimic the edge of a physical card.

### Input Fields
- **Styling:** Use a "Bottom Line" only approach or a fully enclosed `surface-container-highest` box.
- **Focus State:** The label (using `label-md`) should shift to the `secondary` (gold) color, and the bottom border should animate from `outline` to `secondary`.

### New Component: The "Artifact Carousel"
A bespoke component for browsing games. Images are not contained in boxes but are "cut-outs" that overlap the typography of the next slide, creating a sense of three-dimensional space on the "tabletop."

---

## 6. Do’s and Don’ts

### Do:
- **Do** use `tertiary` (#e7bdb1) for "Warm Wood" accents, such as price tags or category chips.
- **Do** utilize "Dead Space." High-end design breathes. Allow for generous margins between sections (e.g., 120px+).
- **Do** use `primary_fixed_dim` for icons to keep them from being too jarringly bright against the dark wood tones.

### Don’t:
- **Don’t** use pure white (#FFFFFF). All "white" text should use `on-surface` (#e2e3df) to maintain the warm, aged-paper aesthetic.
- **Don’t** use the `full` (pill) roundedness for buttons. We want the "artisanal" feel of cut wood, which favors the `md` or `lg` corners.
- **Don’t** use standard "Slide-in" animations. Use "Fade-and-Scale" transitions to mimic the deliberate movement of placing a game piece on a board.