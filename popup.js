// popup.js — full working version with formal tone integration and apply feature

const fetchBtn = document.getElementById("fetchBtn");
const statusEl = document.getElementById("status");
const msgEl = document.getElementById("msg");

const backendURL = "http://localhost:5173/api/convert"; // your backend endpoint
const SERVER_API_KEY = "some-server-secret-you-will-put-in-extension-config";

// -------------------- FETCH TEXT --------------------
fetchBtn.addEventListener("click", async () => {
  statusEl.textContent = "Fetching...";
  msgEl.textContent = "";
  statusEl.classList.add("loading");

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab || !tab.url.includes("web.whatsapp.com")) {
      statusEl.textContent = "Open https://web.whatsapp.com/ first.";
      statusEl.classList.remove("loading");
      return;
    }

    // inject script to fetch message text
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: fetchTargetText,
    });

    const data = result?.result;
    statusEl.classList.remove("loading");

    if (!data || !data.found) {
      statusEl.textContent = "Could not find a valid message bar.";
      return;
    }

    const text = data.text.trim();
    msgEl.textContent = text ? text : "(empty)";
    statusEl.textContent = "Fetched message.";

    if (text) {
      createFormalButton(text);
    }
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Error fetching text: " + err.message;
  }
});

// -------------------- CREATE BUTTON --------------------
function createFormalButton(text) {
  // remove old button if present
  const oldBtn = document.getElementById("formalBtn");
  if (oldBtn) oldBtn.remove();

  const btn = document.createElement("button");
  btn.id = "formalBtn";
  btn.textContent = "Make it Formal";
  btn.style.marginTop = "10px";
  document.body.appendChild(btn);

  btn.addEventListener("click", () => sendToBackend(text));
}

// -------------------- SEND TO BACKEND --------------------
async function sendToBackend(text) {
  statusEl.textContent = "Converting tone...";
  try {
    const res = await fetch(backendURL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-server-api-key": SERVER_API_KEY,
      },
      body: JSON.stringify({ text }),
    });

    // surface server error body if non-2xx
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Server responded ${res.status}: ${t}`);
    }

    const data = await res.json();
    console.log("Server response:", data);

    // accept either key
    const formalText = data?.formalText ?? data?.converted;
    if (!formalText) {
      // show whole response for debugging
      throw new Error(
        "No converted text in server response. Response: " +
          JSON.stringify(data)
      );
    }

    statusEl.textContent = "Converted text:";
    msgEl.textContent = formalText;
    createApplyButton(formalText);
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Error converting text: " + err.message;
  }
}

// -------------------- CREATE APPLY BUTTON --------------------
function createApplyButton(formalText) {
  const oldBtn = document.getElementById("applyBtn");
  if (oldBtn) oldBtn.remove();

  const btn = document.createElement("button");
  btn.id = "applyBtn";
  btn.textContent = "Apply Change";
  btn.style.marginTop = "10px";
  document.body.appendChild(btn);

  btn.addEventListener("click", () => applyToComposer(formalText));
}

// -------------------- APPLY TO COMPOSER --------------------
async function applyToComposer(newText) {
  statusEl.textContent = "Applying change...";

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectApplyToComposer,
      args: [newText],
    });

    const data = result?.result;
    if (data?.ok) {
      statusEl.textContent = "Applied successfully!";
    } else {
      statusEl.textContent = "Could not apply automatically. Copied text.";
      await navigator.clipboard.writeText(newText);
    }
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Error applying change: " + err.message;
  }
}

// -------------------- INJECTED FUNCTIONS --------------------
// (These run inside WhatsApp Web’s DOM context)

function fetchTargetText() {
  const nodes = Array.from(
    document.querySelectorAll("span.xkrh14z, div.xkrh14z")
  );
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const filtered = nodes.filter((el) => {
    const ancestor = el.closest("[data-tab], [aria-label]");
    const dataTab = ancestor?.getAttribute("data-tab");
    const aria = ancestor?.getAttribute("aria-label") || "";
    if (dataTab === "3") return false;
    if (aria.toLowerCase().includes("search")) return false;
    return isVisible(el);
  });

  const candidates = filtered.length ? filtered : nodes.filter(isVisible);
  if (!candidates.length) {
    const editors = Array.from(
      document.querySelectorAll('div[contenteditable="true"]')
    ).filter(isVisible);
    if (editors.length)
      return { found: true, text: editors[editors.length - 1].innerText || "" };
    return { found: false, text: "" };
  }

  const chosen = candidates[candidates.length - 1];
  return { found: true, text: chosen.innerText || "" };
}

function injectApplyToComposer(newText) {
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const editors = Array.from(
    document.querySelectorAll('div[contenteditable="true"]')
  ).filter(isVisible);

  let composer = editors.find((el) => {
    const aria = (el.getAttribute("aria-label") || "").toLowerCase();
    const placeholder = (
      el.getAttribute("aria-placeholder") || ""
    ).toLowerCase();
    return (
      aria.includes("message") ||
      placeholder.includes("message") ||
      aria.includes("type a message") ||
      placeholder.includes("type a message")
    );
  });

  if (!composer) {
    composer = editors.find(
      (el) => el.getAttribute("data-tab") && el.getAttribute("data-tab") !== "3"
    );
  }
  if (!composer && editors.length) composer = editors[editors.length - 1];

  if (!composer) return { ok: false, reason: "composer-not-found" };

  try {
    composer.focus();
    const p = document.createElement("p");
    p.className = "selectable-text copyable-text x15bjb6t x1n2onr6";
    p.setAttribute("dir", "ltr");

    const span = document.createElement("span");
    span.className = "selectable-text copyable-text xkrh14z";
    span.setAttribute("data-lexical-text", "true");
    span.textContent = newText;

    p.appendChild(span);
    composer.innerHTML = "";
    composer.appendChild(p);
    composer.focus();

    composer.dispatchEvent(
      new InputEvent("input", { bubbles: true, composed: true })
    );
    composer.dispatchEvent(
      new Event("input", { bubbles: true, composed: true })
    );

    let tries = 0;
    const obs = new MutationObserver(() => {
      tries++;
      try {
        composer.innerHTML = "";
        composer.appendChild(p.cloneNode(true));
      } catch {}
      if (tries >= 3) obs.disconnect();
    });
    obs.observe(composer, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    setTimeout(() => obs.disconnect(), 2000);

    return { ok: true };
  } catch (err) {
    return { ok: false, reason: "apply-error", error: String(err) };
  }
}
