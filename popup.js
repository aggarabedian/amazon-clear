// Optional: paste your live Chrome Web Store reviews URL here so the link works
// during local unpacked testing too. Leaving it empty uses chrome.runtime.id.
const STORE_REVIEW_URL =
  "https://chromewebstore.google.com/detail/amazon-clear/ldcckimpklenbmajleeelkaacnaboclf/reviews";

const toggleEl = document.getElementById("toggle-enabled");
const statusDot = document.getElementById("status-dot");
const statusText = document.getElementById("status-text");
const reportBtn = document.getElementById("report-btn");
const reportHint = document.getElementById("report-hint");
const versionLabel = document.getElementById("version-label");
const updateCard = document.getElementById("update-card");
const updateVersionEl = document.getElementById("update-version");
const dismissUpdateBtn = document.getElementById("dismiss-update-btn");
const reviewLink = document.getElementById("review-link");

let activeTabId = null;
let onSupportedSearchPage = false;

versionLabel.textContent = `v${chrome.runtime.getManifest().version}`;
reviewLink.href =
  STORE_REVIEW_URL ||
  `https://chromewebstore.google.com/detail/${chrome.runtime.id}/reviews`;

function renderState(enabled) {
  toggleEl.checked = enabled;
  statusDot.classList.toggle("off", !enabled);
  statusText.textContent = enabled ? "Enabled" : "Disabled";

  if (!enabled) {
    reportBtn.disabled = true;
    reportHint.textContent = "Enable Amazon Clear to report an ad.";
  } else if (!onSupportedSearchPage) {
    reportBtn.disabled = true;
    reportHint.textContent =
      "Open an Amazon search page (and refresh if just updated).";
  } else {
    reportBtn.disabled = false;
    reportHint.textContent =
      "Click a sponsored carousel to send an anonymous layout snippet.";
  }
}

async function dismissUpdateCard() {
  updateCard.hidden = true;
  await chrome.storage.local.remove([
    "pendingUpdateVersion",
    "pendingUpdateBadge",
  ]);
}

async function init() {
  const { enabled, pendingUpdateVersion, pendingUpdateBadge } =
    await chrome.storage.local.get({
      enabled: true,
      pendingUpdateVersion: null,
      pendingUpdateBadge: false,
    });

  await chrome.action.setBadgeText({ text: "" });
  if (pendingUpdateBadge) {
    await chrome.storage.local.set({ pendingUpdateBadge: false });
  }

  if (pendingUpdateVersion) {
    updateVersionEl.textContent = pendingUpdateVersion;
    updateCard.hidden = false;
  }

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab?.id != null) {
      activeTabId = tab.id;
      const res = await chrome.tabs.sendMessage(tab.id, {
        type: "AMAZON_CLEAR_PING",
      });
      onSupportedSearchPage = Boolean(res?.ok);
    }
  } catch {
    onSupportedSearchPage = false;
  }

  renderState(Boolean(enabled));
}

dismissUpdateBtn.addEventListener("click", dismissUpdateCard);

reviewLink.addEventListener("click", async (e) => {
  e.preventDefault();
  await dismissUpdateCard();
  chrome.tabs.create({ url: reviewLink.href });
});

toggleEl.addEventListener("change", async () => {
  const nextEnabled = toggleEl.checked;
  await chrome.storage.local.set({ enabled: nextEnabled });
  renderState(nextEnabled);
});

reportBtn.addEventListener("click", async () => {
  if (activeTabId == null || !onSupportedSearchPage) {
    return;
  }

  try {
    await chrome.tabs.sendMessage(activeTabId, {
      type: "AMAZON_CLEAR_START_PICKER",
    });
    window.close();
  } catch {
    onSupportedSearchPage = false;
    renderState(toggleEl.checked);
  }
});

init();
