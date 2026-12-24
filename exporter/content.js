// 自动面板：进入支持的课件学习页 / 题库训练页时，在网页右侧自动打开导出面板；
// 离开页面（或地址切到不支持的页面）时自动关闭。面板内容复用 exporter/panel.html。
(() => {
  if (window.top !== window) return;

  const HOST_TAG = "ulearning-exporter-root";
  const PANEL_WIDTH = 380;
  const SYNC_INTERVAL_MS = 400;
  const THEME_KEY = "EZUL_THEME";

  let myTabId = null;
  let nativeOpen = false;
  let ready = false;
  let queryReady = false;
  let themeReady = false;
  let themeSetting = "system";
  let panelHref = "";
  let dismissedHref = "";
  let hostEl = null;
  let wrapEl = null;
  let iframeEl = null;
  let lastHref = location.href;

  function normalizeTheme(value) {
    return (value === "light" || value === "dark" || value === "system") ? value : "";
  }

  function postThemeToFrame() {
    if (!iframeEl || !iframeEl.contentWindow) return;
    try {
      iframeEl.contentWindow.postMessage({ source: "ulearning-exporter", type: "theme", theme: themeSetting }, "*");
    } catch (_err) {
      /* 忽略 */
    }
  }

  function applyThemeToWrap() {
    if (wrapEl) wrapEl.dataset.theme = themeSetting;
    postThemeToFrame();
  }

  function paramFrom(sources, names) {
    for (const params of sources) {
      for (const name of names) {
        const value = params.get(name);
        if (value) return String(value).trim();
      }
    }
    return "";
  }

  // 与 panel.js 的 parsePageContext 对应：只对真正能导出的页面自动弹出面板
  // - lms.dgut.edu.cn：只在题库训练页（#/questionTrain/practice/… 或 student/…）自动弹出；
  //   课程考试列表、课件、单元、工作台等普通课程页一律不弹出（还没进入题库时不打扰）
  // - ua.dgut.edu.cn / *.ulearning.cn：带 courseId 和 classId 的课件学习页
  function isSupportedUrl(urlStr) {
    let url;
    try {
      url = new URL(urlStr);
    } catch (_err) {
      return false;
    }
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    const hash = url.hash || "";
    const sources = [url.searchParams];
    if (hash.includes("?")) {
      sources.push(new URLSearchParams(hash.slice(hash.indexOf("?") + 1)));
    }
    const courseId = paramFrom(sources, ["courseId", "courseid", "course_id"]);
    const classId = paramFrom(sources, ["classId", "classid", "class_id"]);

    if (host === "lms.dgut.edu.cn") {
      if (/\/questionTrain\/practice\/\d+\/\d+(?:\/\d+)?/.test(hash)) return true;
      if (/\/questionTrain\/student\/\d+\/\d+/.test(hash)) return true;
      return false;
    }
    if (host === "ua.dgut.edu.cn" || /(^|\.)ulearning\.cn$/.test(host)) {
      return Boolean(courseId && classId);
    }
    return false;
  }

  function setDrawerOpen(open) {
    const root = document.documentElement;
    if (!root) return;
    try {
      if (open) {
        root.classList.add("up-drawer-open");
        root.style.setProperty("--up-drawer-width", `${PANEL_WIDTH}px`);
      } else {
        root.classList.remove("up-drawer-open");
        root.style.removeProperty("--up-drawer-width");
      }
    } catch (_err) {
      /* 忽略 */
    }
  }

  function closePanel() {
    const old = hostEl;
    hostEl = null;
    wrapEl = null;
    iframeEl = null;
    panelHref = "";
    setDrawerOpen(false);
    if (old && old.parentNode) {
      try {
        old.parentNode.removeChild(old);
      } catch (_err) {
        /* 忽略 */
      }
    }
  }

  function openPanel(href) {
    closePanel();
    let url = "";
    try {
      const query = new URLSearchParams({ embedded: "1" });
      if (myTabId !== null && myTabId !== undefined) query.set("tabId", String(myTabId));
      query.set("theme", themeSetting);
      url = chrome.runtime.getURL(`exporter/panel.html?${query.toString()}`);
    } catch (_err) {
      return;
    }
    panelHref = href;

    const host = document.createElement(HOST_TAG);
    host.style.cssText = [
      "all: initial",
      "display: block",
      "position: fixed",
      "top: 0",
      "right: 0",
      "bottom: 0",
      `width: ${PANEL_WIDTH}px`,
      "max-width: 100vw",
      "z-index: 2147483647",
    ].join("; ");
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      .wrap {
        width: 100%;
        height: 100%;
        background: #ffffff;
        border-left: 1px solid rgba(0, 0, 0, 0.14);
        box-shadow: -6px 0 22px rgba(0, 0, 0, 0.16);
        opacity: 0;
        transition: opacity 0.12s ease;
      }
      .wrap.ready { opacity: 1; }
      .wrap[data-theme="dark"] {
        background: #202020;
        border-left-color: rgba(255, 255, 255, 0.16);
        box-shadow: -6px 0 22px rgba(0, 0, 0, 0.5);
      }
      iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; }
      @media (prefers-color-scheme: dark) {
        .wrap:not([data-theme="light"]):not([data-theme="dark"]) {
          background: #202020;
          border-left-color: rgba(255, 255, 255, 0.16);
          box-shadow: -6px 0 22px rgba(0, 0, 0, 0.5);
        }
      }
    `;

    const wrap = document.createElement("div");
    wrap.className = "wrap";
    wrap.dataset.theme = themeSetting;
    const frame = document.createElement("iframe");
    frame.setAttribute("title", "优学院题库导出");
    frame.src = url;
    frame.addEventListener("load", () => {
      if (wrapEl === wrap) {
        wrap.classList.add("ready");
        postThemeToFrame();
      }
    });
    wrap.appendChild(frame);
    shadow.appendChild(style);
    shadow.appendChild(wrap);

    hostEl = host;
    wrapEl = wrap;
    iframeEl = frame;
    (document.documentElement || document.body).appendChild(host);
    setDrawerOpen(true);
  }

  function sync() {
    if (!ready) return;
    const href = location.href;
    if (!isSupportedUrl(href)) {
      dismissedHref = "";
      if (hostEl || panelHref) closePanel();
      return;
    }
    if (nativeOpen) {
      if (hostEl || panelHref) closePanel();
      return;
    }
    if (dismissedHref) {
      if (dismissedHref === href) {
        if (hostEl || panelHref) closePanel();
        return;
      }
      dismissedHref = "";
    }
    if (hostEl && panelHref === href) return;
    openPanel(href);
  }

  function checkUrlChange() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    sync();
  }

  function markReadyIfDone() {
    if (!ready && queryReady && themeReady) {
      ready = true;
      sync();
    }
  }

  // 面板里点「× 收起」时通知关闭
  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.source !== "ulearning-exporter" || data.type !== "panel-close") return;
    if (!iframeEl || event.source !== iframeEl.contentWindow) return;
    dismissedHref = location.href;
    closePanel();
  });

  if (chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!message || typeof message !== "object") return;
      if (message.type === "up-native-state") {
        const next = Boolean(message.open);
        // 用户手动关闭侧边栏后，当前页面不要马上换成网页内面板再弹出来；
        // 换到下一个页面（地址变化）时会重新自动打开。
        if (!next && nativeOpen) dismissedHref = location.href;
        nativeOpen = next;
        sync();
      } else if (message.type === "up-sync") {
        sync();
      }
    });
  }

  // 跟随原插件的主题设置：通过 chrome.storage.local 的 EZUL_THEME 同步（系统 / 浅色 / 深色）
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !changes || !changes[THEME_KEY]) return;
      const next = normalizeTheme(changes[THEME_KEY].newValue) || "system";
      if (next === themeSetting) return;
      themeSetting = next;
      applyThemeToWrap();
    });
  }

  window.addEventListener("hashchange", checkUrlChange);
  window.addEventListener("popstate", checkUrlChange);
  setInterval(checkUrlChange, SYNC_INTERVAL_MS);

  // 清理扩展重载可能留下的旧节点
  for (const node of document.querySelectorAll(HOST_TAG)) {
    try {
      node.remove();
    } catch (_err) {
      /* 忽略 */
    }
  }
  setDrawerOpen(false);

  // 先读取主题设置，确保面板打开时就是正确的明暗
  let localTheme = "";
  try {
    localTheme = normalizeTheme(localStorage.getItem(THEME_KEY));
  } catch (_err) {
    /* 忽略 */
  }
  themeSetting = localTheme || "system";
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    try {
      chrome.storage.local.get(THEME_KEY, (data) => {
        const lastError = chrome.runtime && chrome.runtime.lastError;
        if (!lastError) {
          const stored = normalizeTheme(data && data[THEME_KEY]);
          if (stored) themeSetting = stored;
          else if (localTheme) themeSetting = localTheme;
          else themeSetting = "system";
        }
        themeReady = true;
        markReadyIfDone();
      });
    } catch (_err) {
      themeReady = true;
      markReadyIfDone();
    }
  } else {
    themeReady = true;
    markReadyIfDone();
  }

  try {
    chrome.runtime.sendMessage({ type: "up-sync-query" }, (resp) => {
      if (chrome.runtime.lastError) {
        queryReady = true;
        markReadyIfDone();
        return;
      }
      if (resp) {
        if (resp.tabId !== undefined && resp.tabId !== null) myTabId = resp.tabId;
        nativeOpen = Boolean(resp.nativeOpen);
      }
      queryReady = true;
      markReadyIfDone();
    });
  } catch (_err) {
    queryReady = true;
    markReadyIfDone();
  }
})();