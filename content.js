const adSelectorsList = [
  "div.s-result-item.AdHolder",
  "div.s-result-item.s-widget-oam-asins",
  'div.s-result-item:has(a[href*="/sspa/click"])',
  "div.s-result-item:has(.puis-sponsored-label-text)",
  'div.s-result-item:has(a[href*="sponsored-ads.amazon."])',
  'div.s-result-item:has([data-card-metrics-id*="sb-themed-collection"])',
  "div.s-result-item:has(.sb-video-creative)",
  'div.s-result-item:has([data-card-metrics-id*="loom-desktop-inline-slot"])',
  'div.s-result-item:has(a[href*="-retail-direct.amazon."])',
  'div.s-result-item:has(video[aria-label*="Sponsored video"])',
  'div.s-result-item:has([cel_widget_id*="HAUL_ASIN_RECOMMENDATION"])',
  'div.s-result-item:has(span[data-component-type="haul-asin-recommendation-widget"])',
  'div.s-result-item:has(a[href*="/haul/store"])',
  "div.s-result-item:has(.haul-asin-recommendation-styled-title)",
  'div.s-result-item:has([template="ZUMA_OAM_ASINS"])',
  'div.s-result-item:has([cel_widget_id*="featured-brands-search-top"])',
  'div.s-result-item:has([data-card-metrics-id*="featured-brands-search-top"])',
];

const adSelectors = adSelectorsList.join(",");

const style = document.createElement("style");
style.textContent = `
${adSelectorsList.map((s) => `.amazon-clear-enabled ${s},`).join("\n")}
.amazon-clear-hidden {
	display: none !important;
}

.amazon-clear-enabled #nav-logo-sprites .nav-logo-base,
.amazon-clear-enabled #nav-logo-sprites #logo-ext,
.amazon-clear-enabled #nav-logo-sprites .nav-logo-locale,
.amazon-clear-enabled #nav-tagline {
	display: none !important;
}

.amazon-clear-enabled #nav-logo-sprites {
	background: none !important;
	display: flex !important;
	align-items: center !important;
	text-decoration: none !important;
	height: 100% !important;
}

.amazon-clear-enabled #nav-logo-sprites::before {
	content: 'amazon';
	color: #ffffff;
	font-family: 'Amazon Ember', Arial, sans-serif;
	font-size: 18px;
	font-weight: 700;
	letter-spacing: -0.5px;
}

.amazon-clear-enabled #nav-logo-sprites::after {
	content: 'clear';
	color: #febd69;
	font-family: 'Amazon Ember', Arial, sans-serif;
	font-size: 18px;
	font-weight: 400;
	margin-left: 3px;
}
`;
document.documentElement.append(style);

function hideInlineAds() {
  const ads = document.querySelectorAll(adSelectors);
  ads.forEach((ad) => ad.classList.add("amazon-clear-hidden"));
}

const observer = new MutationObserver(hideInlineAds);

function setEnabled(enabled) {
  document.documentElement.classList.toggle("amazon-clear-enabled", enabled);
  if (enabled) {
    hideInlineAds();
  } else {
    stopPicker();
  }
}

chrome.storage.local.get({ enabled: true }).then(({ enabled }) => {
  setEnabled(enabled);
  if (enabled) {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.enabled) {
    return;
  }

  setEnabled(changes.enabled.newValue);
  if (changes.enabled.newValue) {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  } else {
    document.querySelectorAll(".amazon-clear-hidden").forEach((ad) => {
      ad.classList.remove("amazon-clear-hidden");
    });
    observer.disconnect();
  }
});

// ---------------- Element Picker & Sanitized Reporting ----------------

const UI_ROOT_ID = "amazon-clear-ui-root";
const MAX_PRUNED_HTML = 6000;
const NOISE_CLASS_RE =
  /^(sg-col.*|sg-row|sg-col-inner|a-section|a-spacing.*|a-padding.*|a-row|a-col.*|a-link-normal|a-size.*|a-color.*|a-text.*|aok-.*|a-button.*|a-icon.*|a-declarative|rush-component|a-carousel.*|a-begin|a-end|s-no-outline|s-ellipsis.*|s-justify.*)$/;

let pickerActive = false;
let currentHoverEl = null;
let uiHost = null;
let shadowRoot = null;
let highlightEl = null;
let bannerEl = null;
let toastTimer = null;

function ensureShadowUI() {
  if (uiHost && uiHost.isConnected) {
    return shadowRoot;
  }

  uiHost = document.createElement("div");
  uiHost.id = UI_ROOT_ID;
  shadowRoot = uiHost.attachShadow({ mode: "open" });

  const uiStyle = document.createElement("style");
  uiStyle.textContent = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .highlight {
      position: fixed;
      pointer-events: none;
      z-index: 2147483645;
      border: 2px solid #f59e0b;
      background: rgba(254, 189, 105, 0.16);
      border-radius: 6px;
      box-sizing: border-box;
      display: none;
    }
    .banner {
      position: fixed;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483646;
      background: #131921;
      color: #ffffff;
      padding: 9px 14px;
      border-radius: 999px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 13px;
      border: 1px solid #334155;
    }
    .banner strong {
      color: #febd69;
    }
    .banner button {
      background: #334155;
      color: #ffffff;
      border: none;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 12px;
      cursor: pointer;
    }
    .banner button:hover {
      background: #475569;
    }
    .toast {
      position: fixed;
      bottom: 20px;
      right: 20px;
      z-index: 2147483647;
      background: #131921;
      color: #ffffff;
      border-left: 4px solid #22c55e;
      padding: 10px 14px;
      border-radius: 6px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
      font-size: 13px;
      max-width: 320px;
    }
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      background: rgba(15, 23, 42, 0.58);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .modal {
      width: min(520px, 100%);
      max-height: 90vh;
      background: #ffffff;
      color: #1e293b;
      border-radius: 10px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .modal-header {
      background: #131921;
      color: #ffffff;
      padding: 12px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 14px;
      font-weight: 600;
    }
    .modal-header span.accent {
      color: #febd69;
    }
    .modal-body {
      padding: 14px 16px;
      overflow-y: auto;
      font-size: 13px;
      line-height: 1.45;
    }
    .modal-body p {
      margin: 0 0 10px;
    }
    .warn {
      background: #fef3c7;
      border: 1px solid #f59e0b;
      color: #92400e;
      padding: 8px 10px;
      border-radius: 6px;
      margin-bottom: 10px;
      font-size: 12px;
    }
    .meta {
      background: #f1f5f9;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
      font-size: 12px;
      color: #334155;
      word-break: break-word;
    }
    .field-label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 4px;
    }
    .note-input {
      width: 100%;
      box-sizing: border-box;
      padding: 7px 9px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 13px;
      margin-bottom: 10px;
    }
    .checkbox-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      margin-bottom: 10px;
      cursor: pointer;
    }
    details {
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 6px 8px;
      background: #f8fafc;
    }
    summary {
      cursor: pointer;
      font-size: 12px;
      font-weight: 600;
      color: #334155;
    }
    pre {
      margin: 8px 0 0;
      max-height: 180px;
      overflow: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      white-space: pre-wrap;
      word-break: break-word;
      color: #0f172a;
    }
    .error {
      color: #b91c1c;
      background: #fee2e2;
      border: 1px solid #fca5a5;
      border-radius: 6px;
      padding: 7px 9px;
      font-size: 12px;
      margin-top: 10px;
      display: none;
    }
    .modal-footer {
      padding: 12px 16px;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .btn {
      border: none;
      border-radius: 6px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-secondary {
      background: #e2e8f0;
      color: #1e293b;
    }
    .btn-secondary:hover:not(:disabled) {
      background: #cbd5e1;
    }
    .btn-primary {
      background: #febd69;
      color: #131921;
      border: 1px solid #e5a44d;
    }
    .btn-primary:hover:not(:disabled) {
      background: #f7b052;
    }
    .btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
  `;
  shadowRoot.append(uiStyle);

  (document.body || document.documentElement).append(uiHost);
  return shadowRoot;
}

function showToast(text) {
  const root = ensureShadowUI();
  root.querySelectorAll(".toast").forEach((n) => n.remove());
  clearTimeout(toastTimer);

  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = text;
  root.append(toast);

  toastTimer = setTimeout(() => {
    toast.remove();
  }, 4000);
}

function isFromOurUI(event) {
  return uiHost && event.composedPath().includes(uiHost);
}

function isMainSlotOrPageWrapper(el) {
  if (!el || el === document.body || el === document.documentElement) {
    return true;
  }
  if (
    el.id === "search" ||
    el.id === "a-page" ||
    el.classList?.contains("s-main-slot")
  ) {
    return true;
  }
  if (el.querySelector?.(".s-main-slot")) {
    return true;
  }
  return false;
}

function findSuspectContainer(node) {
  if (!(node instanceof Element)) {
    return null;
  }

  // Prefer the outermost div.s-result-item so clicking a card inside a carousel selects the whole carousel
  let outermostResultItem = null;
  let outermostWidget = null;
  let el = node;

  while (el && !isMainSlotOrPageWrapper(el)) {
    if (el.matches("div.s-result-item")) {
      outermostResultItem = el;
    }
    if (
      el.hasAttribute("data-card-metrics-id") ||
      el.hasAttribute("cel_widget_id")
    ) {
      const celId = el.getAttribute("cel_widget_id") || "";
      if (!/^MAIN-SEARCH_RESULTS/i.test(celId)) {
        outermostWidget = el;
      }
    }
    el = el.parentElement;
  }

  return outermostResultItem || outermostWidget;
}

function updateHighlight(el) {
  if (!highlightEl) {
    return;
  }
  if (!el) {
    highlightEl.style.display = "none";
    return;
  }
  const rect = el.getBoundingClientRect();
  highlightEl.style.display = "block";
  highlightEl.style.top = `${rect.top}px`;
  highlightEl.style.left = `${rect.left}px`;
  highlightEl.style.width = `${rect.width}px`;
  highlightEl.style.height = `${rect.height}px`;
}

function handleMouseMove(e) {
  if (!pickerActive || isFromOurUI(e)) {
    return;
  }
  const candidate = findSuspectContainer(e.target);
  if (candidate !== currentHoverEl) {
    currentHoverEl = candidate;
    updateHighlight(currentHoverEl);
  }
}

function handleScrollOrResize() {
  if (pickerActive && currentHoverEl) {
    updateHighlight(currentHoverEl);
  }
}

function handleClick(e) {
  if (!pickerActive || isFromOurUI(e)) {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();

  const chosen = findSuspectContainer(e.target);
  stopPicker();

  if (!chosen) {
    showToast(
      "Couldn't find a widget wrapper there. Try clicking inside the banner or carousel.",
    );
    return;
  }

  openPreviewModal(chosen);
}

function handleKeyDown(e) {
  if (pickerActive && e.key === "Escape") {
    e.preventDefault();
    stopPicker();
    showToast("Ad picker cancelled.");
  }
}

function startPicker() {
  if (pickerActive) {
    return;
  }
  pickerActive = true;
  currentHoverEl = null;

  const root = ensureShadowUI();
  root.querySelectorAll(".backdrop").forEach((n) => n.remove());

  highlightEl = document.createElement("div");
  highlightEl.className = "highlight";

  bannerEl = document.createElement("div");
  bannerEl.className = "banner";
  const label = document.createElement("span");
  const strong = document.createElement("strong");
  strong.textContent = "Amazon Clear:";
  label.append(
    strong,
    " Hover and click the uncaught ad block • Esc to cancel",
  );
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", () => {
    stopPicker();
    showToast("Ad picker cancelled.");
  });
  bannerEl.append(label, cancelBtn);

  root.append(highlightEl, bannerEl);

  document.addEventListener("mousemove", handleMouseMove, true);
  document.addEventListener("click", handleClick, true);
  document.addEventListener("keydown", handleKeyDown, true);
  window.addEventListener("scroll", handleScrollOrResize, true);
  window.addEventListener("resize", handleScrollOrResize, true);
}

function stopPicker() {
  if (!pickerActive) {
    return;
  }
  pickerActive = false;
  currentHoverEl = null;

  document.removeEventListener("mousemove", handleMouseMove, true);
  document.removeEventListener("click", handleClick, true);
  document.removeEventListener("keydown", handleKeyDown, true);
  window.removeEventListener("scroll", handleScrollOrResize, true);
  window.removeEventListener("resize", handleScrollOrResize, true);

  highlightEl?.remove();
  bannerEl?.remove();
  highlightEl = null;
  bannerEl = null;
}

// ---------------- Sanitizer ----------------

function addUnique(set, value, maxItems) {
  if (!value || set.size >= maxItems) {
    return;
  }
  const trimmed = String(value).replace(/\s+/g, " ").trim();
  if (trimmed) {
    set.add(trimmed);
  }
}

function sanitizeUrl(rawHref) {
  if (!rawHref || rawHref.startsWith("#") || /^javascript:/i.test(rawHref)) {
    return null;
  }
  try {
    const url = new URL(rawHref, window.location.origin);
    if (url.hostname === window.location.hostname) {
      let path = url.pathname
        .replace(/\/ref=[^/]*/gi, "")
        .replace(/&.*$/, "") // Strip malformed &terms=... embedded in Amazon store paths
        .replace(/\/[^/]+\/dp\/[^/]+/i, "/[product]/dp/[ASIN]")
        .replace(/\/dp\/[^/]+/i, "/dp/[ASIN]");
      if (!path) path = "/";
      return `${path.slice(0, 80)}`;
    }
    if (/amazon\./i.test(url.hostname)) {
      const path = url.pathname.replace(/&.*$/, "").slice(0, 60);
      return `${url.hostname}${path}`;
    }
    const firstSeg = url.pathname.split("/").filter(Boolean)[0] || "";
    return firstSeg ? `${url.hostname}/${firstSeg}` : url.hostname;
  } catch {
    return null;
  }
}

function isInsideCarouselCard(node, rootEl) {
  let el = node;
  while (el && el !== rootEl) {
    if (el.matches?.("li.a-carousel-card")) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function buildPrunedHtml(el) {
  const clone = el.cloneNode(true);

  clone
    .querySelectorAll(
      "script, style, meta, input, noscript, svg, iframe, img, picture, source",
    )
    .forEach((n) => n.remove());

  // Collapse repeated carousel cards down to the first item only
  clone.querySelectorAll("ol.a-carousel").forEach((ol) => {
    const cards = Array.from(ol.children);
    if (cards.length > 1) {
      for (let i = 1; i < cards.length; i++) {
        cards[i].remove();
      }
      ol.append(
        document.createComment(
          ` ${cards.length - 1} more carousel items omitted `,
        ),
      );
    }
  });

  // Remove text inside product cards to avoid leaking specific items searched
  clone.querySelectorAll("li.a-carousel-card").forEach((card) => {
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) {
      textNodes.push(walker.currentNode);
    }
    textNodes.forEach((t) => {
      t.nodeValue = "";
    });
  });

  const allowedAttrs = new Set([
    "class",
    "data-component-type",
    "cel_widget_id",
    "data-cel-widget",
    "data-card-metrics-id",
    "data-cy",
    "role",
    "href",
    "data-asin",
    "aria-label",
  ]);

  const allNodes = [clone, ...clone.querySelectorAll("*")];
  allNodes.forEach((node) => {
    const inCard = isInsideCarouselCard(node, clone);
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      if (!allowedAttrs.has(name)) {
        node.removeAttribute(attr.name);
        continue;
      }

      if (name === "href") {
        const clean = sanitizeUrl(attr.value);
        if (clean) node.setAttribute("href", clean);
        else node.removeAttribute("href");
      } else if (name === "data-asin") {
        node.setAttribute("data-asin", attr.value ? "[REDACTED]" : "");
      } else if (name === "data-cy") {
        if (/^qid=/i.test(attr.value) || attr.value.length > 60) {
          node.removeAttribute("data-cy");
        }
      } else if (name === "aria-label") {
        if (inCard) {
          node.removeAttribute("aria-label");
        } else {
          node.setAttribute("aria-label", attr.value.slice(0, 60));
        }
      } else if (name === "class") {
        const kept = attr.value
          .split(/\s+/)
          .filter((c) => c && !NOISE_CLASS_RE.test(c))
          .slice(0, 20)
          .join(" ");
        if (kept) node.setAttribute("class", kept);
        else node.removeAttribute("class");
      }
    }
  });

  let html = clone.outerHTML.replace(/>\s+</g, "><").replace(/\s{2,}/g, " ");
  if (html.length > MAX_PRUNED_HTML) {
    html = html.slice(0, MAX_PRUNED_HTML) + "…[truncated]";
  }
  return html;
}

function buildReportPayload(el) {
  const celWidgetIds = new Set();
  const cardMetricsIds = new Set();
  const componentTypes = new Set();
  const templateTokens = new Set();
  const headings = new Set();
  const ariaLabels = new Set();
  const linkSignatures = new Set();
  const interestingClasses = new Set();

  const scan = [el, ...el.querySelectorAll("*")];
  for (const node of scan) {
    const inCard = isInsideCarouselCard(node, el);

    addUnique(celWidgetIds, node.getAttribute("cel_widget_id"), 15);
    addUnique(cardMetricsIds, node.getAttribute("data-card-metrics-id"), 15);
    addUnique(componentTypes, node.getAttribute("data-component-type"), 15);

    const cls = node.getAttribute("class");
    if (cls) {
      for (const token of cls.split(/\s+/)) {
        if (/^(template|widget|widgetId|slot)=/.test(token)) {
          addUnique(templateTokens, token, 20);
        } else if (!inCard && token.length > 2 && !NOISE_CLASS_RE.test(token)) {
          addUnique(interestingClasses, token, 40);
        }
      }
    }

    if (
      !inCard &&
      node.matches?.(
        'h1, h2, h3, h4, [role="heading"], .s-oam-header-title, .haul-asin-recommendation-styled-title, .haul-asin-recommendation-styled-subtitle',
      )
    ) {
      addUnique(headings, node.textContent.slice(0, 80), 10);
    }

    if (node.tagName === "VIDEO" && node.getAttribute("aria-label")) {
      addUnique(ariaLabels, node.getAttribute("aria-label").slice(0, 60), 5);
    }

    if (!inCard && node.tagName === "A") {
      const clean = sanitizeUrl(node.getAttribute("href"));
      addUnique(linkSignatures, clean, 12);
    }
  }

  return {
    schemaVersion: 1,
    extensionVersion: chrome.runtime.getManifest().version,
    submittedAt: new Date().toISOString(),
    hostname: window.location.hostname,
    alreadyMatchedSelectors: el.matches(adSelectors),
    root: {
      tag: el.tagName.toLowerCase(),
      classes: (el.getAttribute("class") || "")
        .split(/\s+/)
        .filter((c) => c && !NOISE_CLASS_RE.test(c))
        .slice(0, 20),
      dataAsinPresent: Boolean(el.getAttribute("data-asin")),
      dataComponentType: el.getAttribute("data-component-type") || "",
      dataCelWidget: el.getAttribute("data-cel-widget") || "",
      celWidgetId: el.getAttribute("cel_widget_id") || "",
      dataCardMetricsId: el.getAttribute("data-card-metrics-id") || "",
    },
    signals: {
      celWidgetIds: Array.from(celWidgetIds),
      cardMetricsIds: Array.from(cardMetricsIds),
      componentTypes: Array.from(componentTypes),
      templateTokens: Array.from(templateTokens),
      headings: Array.from(headings),
      ariaLabels: Array.from(ariaLabels),
      linkSignatures: Array.from(linkSignatures),
      interestingClasses: Array.from(interestingClasses),
      userNote: "",
    },
    prunedHtml: buildPrunedHtml(el),
  };
}

function openPreviewModal(el) {
  const payload = buildReportPayload(el);
  const root = ensureShadowUI();
  root.querySelectorAll(".backdrop").forEach((n) => n.remove());

  const backdrop = document.createElement("div");
  backdrop.className = "backdrop";

  const modal = document.createElement("div");
  modal.className = "modal";

  const header = document.createElement("div");
  header.className = "modal-header";
  const headerTitle = document.createElement("div");
  headerTitle.append("Report uncaught ad • ");
  const accent = document.createElement("span");
  accent.className = "accent";
  accent.textContent = "amazon clear";
  headerTitle.append(accent);
  header.append(headerTitle);

  const body = document.createElement("div");
  body.className = "modal-body";

  const intro = document.createElement("p");
  intro.textContent =
    "This sends an anonymous structural fingerprint so new ad formats can be blocked. Customer IDs, session tokens, images, and search queries are stripped before sending.";
  body.append(intro);

  if (payload.alreadyMatchedSelectors) {
    const warn = document.createElement("div");
    warn.className = "warn";
    warn.textContent =
      "Heads up: this element already matches an existing Amazon Clear rule, so it may be hidden by CSS once enabled.";
    body.append(warn);
  }

  const meta = document.createElement("div");
  meta.className = "meta";
  const summaryParts = [
    `Store: ${payload.hostname}`,
    payload.signals.celWidgetIds[0]
      ? `Widget: ${payload.signals.celWidgetIds[0]}`
      : null,
    payload.signals.headings[0]
      ? `Heading: "${payload.signals.headings[0]}"`
      : null,
  ].filter(Boolean);
  meta.textContent = summaryParts.join("  •  ");
  body.append(meta);

  const noteLabel = document.createElement("label");
  noteLabel.className = "field-label";
  noteLabel.textContent =
    'Optional note (e.g. "Prime Video banner" — no personal info)';
  const noteInput = document.createElement("input");
  noteInput.type = "text";
  noteInput.maxLength = 120;
  noteInput.className = "note-input";
  noteInput.placeholder = "What did this carousel say?";
  body.append(noteLabel, noteInput);

  const hideLabel = document.createElement("label");
  hideLabel.className = "checkbox-row";
  const hideCheckbox = document.createElement("input");
  hideCheckbox.type = "checkbox";
  hideCheckbox.checked = true;
  hideLabel.append(
    hideCheckbox,
    "Hide this block for the rest of this page load",
  );
  body.append(hideLabel);

  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Inspect exact JSON payload to send";
  const pre = document.createElement("pre");
  const refreshPreview = () => {
    payload.signals.userNote = noteInput.value.trim().slice(0, 120);
    pre.textContent = JSON.stringify(payload, null, 2);
  };
  noteInput.addEventListener("input", refreshPreview);
  refreshPreview();
  details.append(summary, pre);
  body.append(details);

  const errorBox = document.createElement("div");
  errorBox.className = "error";
  body.append(errorBox);

  const footer = document.createElement("div");
  footer.className = "modal-footer";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn btn-secondary";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", () => backdrop.remove());

  const sendBtn = document.createElement("button");
  sendBtn.type = "button";
  sendBtn.className = "btn btn-primary";
  sendBtn.textContent = "Send Report";

  sendBtn.addEventListener("click", async () => {
    errorBox.style.display = "none";
    sendBtn.disabled = true;
    cancelBtn.disabled = true;
    sendBtn.textContent = "Sending…";

    refreshPreview();

    try {
      const response = await chrome.runtime.sendMessage({
        type: "AMAZON_CLEAR_SUBMIT_REPORT",
        payload,
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Failed to send report.");
      }

      if (hideCheckbox.checked) {
        el.classList.add("amazon-clear-hidden");
      }

      backdrop.remove();
      showToast("Report sent — thanks for helping improve Amazon Clear!");
    } catch (err) {
      errorBox.textContent =
        err?.message || "Something went wrong sending the report.";
      errorBox.style.display = "block";
      sendBtn.disabled = false;
      cancelBtn.disabled = false;
      sendBtn.textContent = "Send Report";
    }
  });

  footer.append(cancelBtn, sendBtn);
  modal.append(header, body, footer);
  backdrop.append(modal);
  root.append(backdrop);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "AMAZON_CLEAR_PING") {
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "AMAZON_CLEAR_START_PICKER") {
    startPicker();
    sendResponse({ ok: true });
    return false;
  }
  return false;
});
