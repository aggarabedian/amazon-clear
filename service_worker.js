const REPORT_ENDPOINT =
  "https://script.google.com/macros/s/AKfycbxeMAzbdGgsSW4Csm_E1fiCe2VlLDYkjih2HKQ5TMsZKc8FvK5funvytDgC5RjFSHUa/exec";

// Update dot & tooltip styling
const UPDATE_DOT_COLOR = "#3b82f6";
const UPDATE_DOT_RING_COLOR = "#ffffff";
const UPDATE_DOT_CORNER = "top-right"; // "top-right" | "top-left" | "bottom-right" | "bottom-left"
const UPDATE_TOOLTIP_SUMMARY = "New menu to toggle & report uncaught ads";

const iconPaths = {
  enabled: {
    16: "images/icon16-enabled.png",
    32: "images/icon32-enabled.png",
    48: "images/icon48-enabled.png",
    128: "images/icon128-enabled.png",
  },
  disabled: {
    16: "images/icon16-disabled.png",
    32: "images/icon32-disabled.png",
    48: "images/icon48-disabled.png",
    128: "images/icon128-disabled.png",
  },
};

let renderSeq = 0;

function getMajorMinor(version) {
  if (!version) {
    return "";
  }
  const [major = "0", minor = "0"] = String(version).split(".");
  return `${major}.${minor}`;
}

async function drawDotOnIcon(size, srcPath) {
  const response = await fetch(chrome.runtime.getURL(srcPath));
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);

  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();

  const radius = size * 0.17;
  const ring = size * 0.055;
  const edge = radius + ring + size * 0.015;
  const cx = UPDATE_DOT_CORNER.includes("right") ? size - edge : edge;
  const cy = UPDATE_DOT_CORNER.includes("bottom") ? size - edge : edge;

  // White cutout ring so the dot stays sharp on both light and dark toolbars
  ctx.beginPath();
  ctx.arc(cx, cy, radius + ring, 0, Math.PI * 2);
  ctx.fillStyle = UPDATE_DOT_RING_COLOR;
  ctx.fill();

  // Notification dot
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = UPDATE_DOT_COLOR;
  ctx.fill();

  return ctx.getImageData(0, 0, size, size);
}

async function renderAction(
  enabled,
  showUpdateDot = false,
  updateVersion = null,
) {
  const seq = ++renderSeq;
  const paths = iconPaths[enabled ? "enabled" : "disabled"];

  const baseTitle = enabled
    ? "Amazon Clear is enabled"
    : "Amazon Clear is disabled";
  const versionLabel = updateVersion || chrome.runtime.getManifest().version;
  const title = showUpdateDot
    ? `${baseTitle}\nUpdated to v${versionLabel}: ${UPDATE_TOOLTIP_SUMMARY}`
    : baseTitle;

  if (!showUpdateDot) {
    await Promise.all([
      chrome.action.setTitle({ title }),
      chrome.action.setBadgeText({ text: "" }),
      chrome.action.setIcon({ path: paths }),
    ]);
    return;
  }

  try {
    const entries = await Promise.all(
      Object.entries(paths).map(async ([sizeStr, path]) => {
        const size = Number(sizeStr);
        return [size, await drawDotOnIcon(size, path)];
      }),
    );
    if (seq !== renderSeq) {
      return;
    }
    await Promise.all([
      chrome.action.setTitle({ title }),
      chrome.action.setBadgeText({ text: "" }),
      chrome.action.setIcon({ imageData: Object.fromEntries(entries) }),
    ]);
  } catch {
    if (seq !== renderSeq) {
      return;
    }
    const fallbackCalls = [
      chrome.action.setTitle({ title }),
      chrome.action.setIcon({ path: paths }),
      chrome.action.setBadgeText({ text: "!" }),
      chrome.action.setBadgeBackgroundColor({ color: UPDATE_DOT_COLOR }),
    ];
    if (chrome.action.setBadgeTextColor) {
      fallbackCalls.push(chrome.action.setBadgeTextColor({ color: "#ffffff" }));
    }
    await Promise.all(fallbackCalls);
  }
}

async function tryOpenPopupPolitely() {
  try {
    const lastFocusedWindow = await chrome.windows.getLastFocused({
      windowTypes: ["normal"],
    });
    if (
      lastFocusedWindow?.id != null &&
      lastFocusedWindow.focused &&
      lastFocusedWindow.state !== "minimized"
    ) {
      await chrome.action.openPopup({ windowId: lastFocusedWindow.id });
    }
  } catch {
    // Dot and updated tooltip remain visible if auto-open is skipped or blocked.
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const { enabled, pendingUpdateBadge, pendingUpdateVersion } =
    await chrome.storage.local.get({
      enabled: true,
      pendingUpdateBadge: false,
      pendingUpdateVersion: null,
    });
  const currentEnabled = Boolean(enabled);
  const currentVersion = chrome.runtime.getManifest().version;

  const isMajorMinorUpdate =
    details.reason === "update" &&
    details.previousVersion &&
    getMajorMinor(currentVersion) !== getMajorMinor(details.previousVersion);

  if (isMajorMinorUpdate) {
    await chrome.storage.local.set({
      enabled: currentEnabled,
      pendingUpdateVersion: currentVersion,
      pendingUpdateBadge: true,
    });
    await renderAction(currentEnabled, true, currentVersion);
    await tryOpenPopupPolitely();
  } else {
    await chrome.storage.local.set({ enabled: currentEnabled });
    await renderAction(
      currentEnabled,
      Boolean(pendingUpdateBadge),
      pendingUpdateVersion,
    );
  }
});

chrome.runtime.onStartup.addListener(async () => {
  const { enabled, pendingUpdateBadge, pendingUpdateVersion } =
    await chrome.storage.local.get({
      enabled: true,
      pendingUpdateBadge: false,
      pendingUpdateVersion: null,
    });
  await renderAction(
    Boolean(enabled),
    Boolean(pendingUpdateBadge),
    pendingUpdateVersion,
  );
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (
    areaName !== "local" ||
    (!changes.enabled &&
      !changes.pendingUpdateBadge &&
      !changes.pendingUpdateVersion)
  ) {
    return;
  }
  const { enabled, pendingUpdateBadge, pendingUpdateVersion } =
    await chrome.storage.local.get({
      enabled: true,
      pendingUpdateBadge: false,
      pendingUpdateVersion: null,
    });
  await renderAction(
    Boolean(enabled),
    Boolean(pendingUpdateBadge),
    pendingUpdateVersion,
  );
});

async function submitReport(payload) {
  if (!REPORT_ENDPOINT || REPORT_ENDPOINT.includes("YOUR_DEPLOYMENT_ID")) {
    return {
      ok: false,
      error: "Report endpoint is not configured yet in service_worker.js.",
    };
  }

  try {
    const response = await fetch(REPORT_ENDPOINT, {
      method: "POST",
      mode: "cors",
      redirect: "follow",
      referrerPolicy: "no-referrer",
      // text/plain avoids CORS preflight OPTIONS requests on Apps Script
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      return { ok: false, error: `Server returned status ${response.status}.` };
    }

    const text = await response.text();
    try {
      const json = JSON.parse(text);
      if (json && json.ok === false) {
        return { ok: false, error: json.error || "Report rejected by server." };
      }
    } catch {
      // Apps Script occasionally wraps/redirects plain responses; HTTP 2xx succeeded
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || "Network error while sending report.",
    };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "AMAZON_CLEAR_SUBMIT_REPORT") {
    return false;
  }

  submitReport(message.payload).then(sendResponse);
  return true;
});
