/**
 * dashboardUI.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The admin home page's visual design system.
 *
 * This mirrors the design language used by the sibling "Speed Expert" app's
 * backend home page, so the two admin surfaces read as one product family:
 *
 *   • a flat #f6f6f7 canvas with white, 12px-radius, 1px-bordered cards
 *   • a card header row: inline-SVG icon + 15/700 title + optional status pill
 *   • setup/explore content as full-width rows separated by hairline borders
 *   • pill-shaped dark primary buttons, bordered white secondary buttons
 *   • inline line icons only — NO emoji and NO icon font, so every card title
 *     and action link reads at a glance without a webfont round-trip
 *
 * ── Where this applies, and where Polaris still owns the screen ──────────
 *
 * The rule, so the two systems stop competing on one page:
 *
 *   dashboardUI owns PAGE CHROME — the cards, headers, status pills, rows
 *   and buttons that make up the dashboard surface.
 *
 *   Polaris owns FORMS AND MODALS — every input, Select, Checkbox,
 *   RangeSlider, ProgressBar and Modal, wherever it appears.
 *
 * The split is not a compromise, it is the point. Polaris' form controls
 * carry accessibility work (labelling, focus handling, error association,
 * keyboard behaviour) that hand-rolled inline-styled inputs would silently
 * drop, and a modal re-implemented here would lose focus trapping. Chrome
 * has no such burden, which is why it is cheap to own and worth owning: it
 * is what makes this app look like its sibling.
 *
 * Concretely, in app/routes/app._index.jsx: the dashboard shell contains no
 * Polaris Card and no Polaris Badge. The configurator and the modals below
 * it are Polaris throughout. If you find yourself reaching for Badge in the
 * shell, use Pill; if you find yourself hand-building a labelled input
 * here, use Polaris instead.
 *
 * Why plain objects and inline styles instead of Polaris components:
 * the rest of this route is React Polaris, and Polaris cards cannot express
 * this header/row rhythm without fighting its padding tokens. Keeping the
 * design system in one module means the look is defined in exactly one place,
 * and Polaris still owns everything inside the configurator.
 */

/* ── Canvas ─────────────────────────────────────────────────────────────── */

export const CANVAS_BG = "#f6f6f7";

/* ── Cards ──────────────────────────────────────────────────────────────── */

export const cardStyle = {
  background: "#ffffff",
  border: "1px solid #e3e3e3",
  borderRadius: 12,
};

export const cardHeaderRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "16px 20px",
  flexWrap: "wrap",
  gap: 10,
};

export const cardTitleStyle = {
  fontSize: 15,
  fontWeight: 700,
  color: "#1a1a1a",
  display: "flex",
  alignItems: "center",
  gap: 8,
};

export const cardBodyStyle = {
  padding: "0 20px 16px",
  fontSize: 13,
  color: "#4b5563",
  lineHeight: 1.5,
};

/* ── Pills ──────────────────────────────────────────────────────────────── */

export const pillStyle = {
  fontSize: 12,
  fontWeight: 600,
  color: "#55575c",
  background: "#f1f2f4",
  padding: "2px 10px",
  borderRadius: 9999,
  whiteSpace: "nowrap",
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
};

export const pillTone = {
  neutral: { background: "#f1f2f4", color: "#55575c" },
  success: { background: "#f0fdf4", color: "#166534" },
  warning: { background: "#fffbeb", color: "#92400e" },
  critical: { background: "#fef2f2", color: "#b91c1c" },
};

/* ── Rows ───────────────────────────────────────────────────────────────── */

export const rowStyle = (first) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 16,
  padding: "14px 20px",
  borderTop: first ? "none" : "1px solid #e3e3e3",
  flexWrap: "wrap",
});

export const rowTitleStyle = { fontSize: 14, fontWeight: 600, color: "#1a1a1a" };
export const rowDescStyle = { fontSize: 13, color: "#6b7280", marginTop: 2 };

export const sectionLabelStyle = {
  padding: "12px 20px 4px",
  fontSize: 12,
  fontWeight: 700,
  color: "#6b7280",
  textTransform: "uppercase",
  letterSpacing: "0.02em",
};

/* ── Buttons ────────────────────────────────────────────────────────────── */

export const primaryButtonStyle = {
  background: "#1a1a1a",
  color: "#fff",
  border: "none",
  borderRadius: 9999,
  padding: "7px 18px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

export const secondaryButtonStyle = {
  background: "#fff",
  color: "#1a1a1a",
  border: "1px solid #c9c9c9",
  borderRadius: 8,
  padding: "7px 16px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

export const linkButtonStyle = {
  background: "none",
  border: "none",
  padding: 0,
  color: "#1a1a1a",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  textDecoration: "underline",
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
};

/* ── Alerts ─────────────────────────────────────────────────────────────── */

export const alertStyle = {
  backgroundColor: "#fef2f2",
  border: "1px solid #fecaca",
  borderRadius: 8,
  padding: 12,
  color: "#dc2626",
  fontSize: 14,
  fontWeight: 500,
};

/* ── Icons ──────────────────────────────────────────────────────────────── */
/**
 * Small inline line icons used next to card titles and action links so the
 * purpose of each section and action reads at a glance.
 *
 * Deliberately NOT emoji and NOT an icon font: emoji render differently per
 * platform (and read as decoration rather than UI), and an icon font is an
 * extra blocking request on an admin page that already loads Polaris.
 *
 * @param {{ name: string, size?: number }} props
 */
export function Icon({ name, size = 16 }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    focusable: "false",
    style: { flexShrink: 0 },
  };

  switch (name) {
    case "checklist":
      return (
        <svg {...common}>
          <path d="M8 6h12M8 12h12M8 18h12M3 6h.01M3 12h.01M3 18h.01" />
        </svg>
      );
    case "instagram":
      return (
        <svg {...common}>
          <rect x="2" y="2" width="20" height="20" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
        </svg>
      );
    case "bolt":
      return (
        <svg {...common}>
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      );
    case "grid":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
        </svg>
      );
    case "trendUp":
      return (
        <svg {...common}>
          <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
          <polyline points="17 6 23 6 23 12" />
        </svg>
      );
    case "chart":
      return (
        <svg {...common}>
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case "tag":
      return (
        <svg {...common}>
          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <line x1="7" y1="7" x2="7.01" y2="7" />
        </svg>
      );
    case "palette":
      return (
        <svg {...common}>
          <circle cx="13.5" cy="6.5" r=".5" />
          <circle cx="17.5" cy="10.5" r=".5" />
          <circle cx="8.5" cy="7.5" r=".5" />
          <circle cx="6.5" cy="12.5" r=".5" />
          <path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 0-4 6 6 0 0 1 0-12 10 10 0 0 0 0-4z" />
        </svg>
      );
    case "image":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
      );
    case "eye":
      return (
        <svg {...common}>
          <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case "cursor":
      return (
        <svg {...common}>
          <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
          <path d="M13 13l6 6" />
        </svg>
      );
    case "chat":
      return (
        <svg {...common}>
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        </svg>
      );
    case "info":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="16" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
      );
    case "help":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case "externalLink":
      return (
        <svg {...common}>
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          <polyline points="15 3 21 3 21 9" />
          <line x1="10" y1="14" x2="21" y2="3" />
        </svg>
      );
    case "check":
      return (
        <svg {...common} strokeWidth={2.25}>
          <polyline points="20 6 9 17 4 12" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...common}>
          <polyline points="23 4 23 10 17 10" />
          <polyline points="1 20 1 14 7 14" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </svg>
      );
    case "sparkle":
      return (
        <svg {...common}>
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
          <path d="M19 17l.7 1.8L21.5 19.5l-1.8.7L19 22l-.7-1.8L16.5 19.5l1.8-.7L19 17z" />
        </svg>
      );
    case "layers":
      return (
        <svg {...common}>
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 17 12 22 22 17" />
          <polyline points="2 12 12 17 22 12" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="3" y="11" width="18" height="11" rx="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    default:
      return null;
  }
}

/* ── Composed primitives ────────────────────────────────────────────────── */

/**
 * A pill-shaped status chip.
 * @param {{ tone?: "neutral"|"success"|"warning"|"critical", icon?: string, children: any }} props
 */
export function Pill({ tone = "neutral", icon, children }) {
  return (
    <span style={{ ...pillStyle, ...(pillTone[tone] ?? pillTone.neutral) }}>
      {icon ? <Icon name={icon} size={12} /> : null}
      {children}
    </span>
  );
}

/**
 * A dashboard card: icon + title + optional status pill in the header row,
 * optional right-hand actions, and arbitrary children beneath.
 */
export function DashCard({ icon, title, pill, actions, description, children, id, style }) {
  return (
    <div id={id} style={{ ...cardStyle, ...style }}>
      <div style={cardHeaderRowStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={cardTitleStyle}>
            {icon ? <Icon name={icon} /> : null} {title}
          </span>
          {pill}
        </div>
        {actions ? (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>{actions}</div>
        ) : null}
      </div>
      {description ? <div style={cardBodyStyle}>{description}</div> : null}
      {children}
    </div>
  );
}

/**
 * A hairline-separated row inside a DashCard: title + description on the left,
 * an action on the right.
 */
export function DashRow({ first = false, title, description, action, children }) {
  return (
    <div style={rowStyle(first)}>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={rowTitleStyle}>{title}</div>
        {description ? <div style={rowDescStyle}>{description}</div> : null}
        {children}
      </div>
      {action}
    </div>
  );
}

/**
 * A before → after comparison tile strip, as used on the Speed Expert home
 * page to make the app's effect legible without a chart.
 *
 * @param {{ tiles: {label: string, before: string, after: string}[] }} props
 */
export function DeltaTiles({ tiles }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
        gap: 12,
        padding: "0 20px 20px",
      }}
    >
      {tiles.map((tile) => (
        <div
          key={tile.label}
          style={{
            border: "1px solid #e3e3e3",
            borderRadius: 10,
            padding: 14,
            background: "#fcfcfd",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: "#6b7280", textTransform: "uppercase", letterSpacing: "0.02em" }}>
            {tile.label}
          </div>
          <div style={{ fontSize: 13, color: "#9ca3af", marginTop: 8, textDecoration: "line-through" }}>
            {tile.before}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4, color: "#166534" }}>
            <Icon name="check" size={13} />
            <span style={{ fontSize: 13, fontWeight: 600 }}>{tile.after}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The capability grid — one tile per thing the app does, so a merchant who
 * just installed can see the scope of the feature set at a glance.
 *
 * @param {{ items: {name: string, desc: string, icon: string}[] }} props
 */
export function CapabilityGrid({ items }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
        gap: 12,
        padding: "0 20px 20px",
      }}
    >
      {items.map((item) => (
        <div
          key={item.name}
          style={{
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            border: "1px solid #e3e3e3",
            borderRadius: 10,
            padding: 12,
            background: "#fcfcfd",
          }}
        >
          <span style={{ color: "#1a1a1a", marginTop: 1 }}>
            <Icon name={item.icon} size={15} />
          </span>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#1a1a1a" }}>{item.name}</div>
            <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2, lineHeight: 1.45 }}>{item.desc}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Keyboard access for clickable surfaces ─────────────────────────────── */

/**
 * onKeyDown handler that makes a non-button element operable by keyboard.
 *
 * Pair it with role="button" and tabIndex={0}:
 *
 *   <div role="button" tabIndex={0} onKeyDown={keyActivates} onClick={...}>
 *
 * Why not a real <button>? Several clickable surfaces here are layout
 * containers — a template tile, a media card, a colour swatch — whose
 * children include images and absolutely positioned overlays. Wrapping those
 * in a <button> either fights its box model or nests interactive elements,
 * which is its own accessibility fault. Use a real <button> whenever the
 * element is genuinely just a control; that is always the better answer.
 * This is for the cases where it is not.
 *
 * It dispatches a click on the element rather than calling a handler, so it
 * can be retrofitted to an existing onClick of any shape without touching
 * it — there is no second copy of the behaviour to drift.
 *
 * Space is preventDefault-ed because its default action scrolls the page.
 *
 * @param {KeyboardEvent} event
 */
export function keyActivates(event) {
  if (event.key !== "Enter" && event.key !== " ") return;
  // Ignore keys that bubbled up from a control inside this surface, or Enter
  // inside a text field would also trigger the surrounding card.
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  event.currentTarget.click();
}

/* ── Setup checklist ───────────────────────────────────────────────────── */

/**
 * The circular step marker: a number while the step is outstanding, a tick
 * once it is done, a padlock while it is still blocked by an earlier step.
 *
 * Three states, three colours, and nothing else — the colour is never the
 * only signal, because the glyph changes too.
 *
 * @param {{ step: number, state: "done"|"locked"|"active" }} props
 */
export function StepMarker({ step, state }) {
  const background =
    state === "done" ? "#10b981" : state === "locked" ? "#9ca3af" : "#1a1a1a";
  return (
    <span
      style={{
        width: 22,
        height: 22,
        flexShrink: 0,
        borderRadius: "50%",
        background,
        color: "#ffffff",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        fontSize: 11,
        lineHeight: 1,
      }}
    >
      {state === "done" ? (
        <Icon name="check" size={13} />
      ) : state === "locked" ? (
        <Icon name="lock" size={12} />
      ) : (
        step
      )}
    </span>
  );
}

/**
 * One row of the setup checklist.
 *
 * The five steps used to be five bordered, rounded Boxes stacked with a gap,
 * each repeating its own marker/title/status/actions markup. That made the
 * card read as five cards inside a card, and every step restated the layout,
 * so they had already drifted apart in padding and button variants. As
 * hairline-separated rows the remaining work reads top-to-bottom in one
 * column, which is the point of the row idiom.
 *
 * `status` is the step's own summary — the connected handle, the layout name,
 * how many posts are tagged. It belongs on the row, not in a tooltip.
 *
 * @param {object}  props
 * @param {boolean} [props.first]  omit the top border on the first row
 * @param {number}  props.step
 * @param {"done"|"locked"|"active"} props.state
 * @param {string}  props.title
 * @param {any}     [props.status]   short status text, shown beside the title
 * @param {any}     [props.actions]  right-aligned controls
 * @param {any}     [props.children] extra content below the row, e.g. an error
 */
export function StepRow({ first = false, step, state, title, status, actions, children }) {
  return (
    <div style={{ borderTop: first ? "none" : "1px solid #e3e3e3" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          padding: "13px 20px",
          flexWrap: "wrap",
          // A done step recedes; an outstanding one keeps a white surface.
          background: state === "done" ? "#fcfcfd" : "#ffffff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <StepMarker step={step} state={state} />
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: state === "locked" ? "#6b7280" : "#1a1a1a",
            }}
          >
            {title}
          </span>
          {status ? (
            <span style={{ fontSize: 13, color: "#6b7280" }}>{status}</span>
          ) : null}
        </div>
        {actions ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {actions}
          </div>
        ) : null}
      </div>
      {children ? <div style={{ padding: "0 20px 13px" }}>{children}</div> : null}
    </div>
  );
}
