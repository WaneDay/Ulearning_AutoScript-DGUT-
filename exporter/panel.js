import { AuthError, UlearningClient } from "./src/api.js";
import { exportCourseQuestions } from "./src/exporter.js";
import { QuestionBankClient, exportQuestionBank, resolveQuestionTraining } from "./src/questionbank.js";

const $ = (id) => document.getElementById(id);

const el = {
  sub: $("sub"),
  ctxCourse: $("ctx-course"),
  ctxClass: $("ctx-class"),
  ctxClassLabel: $("ctx-label-class"),
  authText: $("auth-text"),
  authDot: $("auth-dot"),
  ctxHint: $("ctx-hint"),
  btnExport: $("btn-export"),
  btnExportSpin: $("btn-export-spin"),
  btnExportLabel: $("btn-export-label"),
  progress: $("progress"),
  barFill: $("bar-fill"),
  progressText: $("progress-text"),
  error: $("error"),
  result: $("result"),
  resultMark: $("result-mark"),
  resultTitle: $("result-title"),
  resultSummary: $("result-summary"),
  resultFiles: $("result-files"),
  resultHint: $("result-hint"),
  btnDownload: $("btn-download"),
  btnDownloadSpin: $("btn-download-spin"),
  btnDownloadLabel: $("btn-download-label"),
  manualForm: $("manual-form"),
  inCourse: $("in-course"),
  inClass: $("in-class"),
  inToken: $("in-token"),
  inBase: $("in-base"),
  btnClearManual: $("btn-clear-manual"),
  btnClearCache: $("btn-clear-cache"),
  savedTip: $("saved-tip"),
  btnCloseEmbedded: $("btn-close-embedded"),
};

// 网页内自动面板（content.js 用 iframe 嵌入 panel.html?embedded=1&tabId=…）
const panelParams = new URLSearchParams(location.search);
const EMBEDDED = panelParams.get("embedded") === "1" || window.top !== window;
const INLINE = panelParams.get("inline") === "1";
const EMBEDDED_TAB_ID = (() => {
  const raw = panelParams.get("tabId");
  if (!raw) return null;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
})();

/* ------------------------------ 主题跟随 ------------------------------ */
// 对应原插件的 系统 / 浅色 / 深色 设置（EZUL_THEME）：不提供切换按钮，只自动跟随。
const THEME_KEY = "EZUL_THEME";

function normalizeTheme(value) {
  return (value === "light" || value === "dark" || value === "system") ? value : "";
}

function applyThemeSetting(theme) {
  document.documentElement.dataset.theme = normalizeTheme(theme) || "system";
}

let hasThemeFromParent = false;
const queryTheme = normalizeTheme(panelParams.get("theme"));
if (queryTheme) {
  hasThemeFromParent = true;
  applyThemeSetting(queryTheme);
}

async function loadStoredTheme() {
  if (hasThemeFromParent) return;
  try {
    if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) return;
    const stored = await chrome.storage.local.get(THEME_KEY);
    const storedTheme = normalizeTheme(stored && stored[THEME_KEY]);
    if (!hasThemeFromParent && storedTheme) applyThemeSetting(storedTheme);
  } catch (_err) {
    /* 读取失败时保持跟随系统 */
  }
}
loadStoredTheme();

window.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.source !== "ulearning-exporter") return;
  if (data.type === "theme") {
    hasThemeFromParent = true;
    applyThemeSetting(data.theme);
  }
});

if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes || !changes[THEME_KEY]) return;
    applyThemeSetting(changes[THEME_KEY].newValue);
  });
}

const STORAGE_MANUAL = "manual";
const STORAGE_LAST_BASE = "lastBaseUrl";

// 原生侧边栏：用长连接向后台报到窗口 ID，连接断开即代表侧边栏关闭，
// 让网页内自动面板恢复自动弹出（onClosed / pagehide 在部分内核下不可靠）
let sidePanelWindowId = null;
let sidePanelPort = null;
let sidePanelCloseSent = false;

function connectSidePanelPort() {
  if (EMBEDDED || sidePanelCloseSent) return;
  if (typeof chrome === "undefined" || !chrome.runtime || typeof chrome.runtime.connect !== "function") return;
  try {
    const port = chrome.runtime.connect({ name: "exporter-sidepanel" });
    sidePanelPort = port;
    port.onDisconnect.addListener(() => {
      if (sidePanelPort === port) sidePanelPort = null;
      if (sidePanelCloseSent) return;
      // Service Worker 休眠/重启时端口会断开；侧边栏仍开着就重新报到
      setTimeout(connectSidePanelPort, 800);
    });
    if (sidePanelWindowId !== null) {
      try {
        port.postMessage({ type: "window", windowId: sidePanelWindowId });
      } catch (_err) {
        /* 忽略 */
      }
    }
  } catch (_err) {
    sidePanelPort = null;
  }
}

if (!EMBEDDED && typeof chrome !== "undefined" && chrome.windows && chrome.windows.getCurrent) {
  try {
    chrome.windows.getCurrent((win) => {
      if (!win || win.id === undefined || win.id === null) return;
      sidePanelWindowId = win.id;
      try {
        if (sidePanelPort) sidePanelPort.postMessage({ type: "window", windowId: win.id });
      } catch (_err) {
        /* 忽略 */
      }
    });
  } catch (_err) {
    /* 忽略 */
  }
}
connectSidePanelPort();
if (!EMBEDDED && typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.connect === "function") {
  // 定时心跳，避免 Service Worker 因空闲被回收
  setInterval(() => {
    try {
      if (sidePanelPort) sidePanelPort.postMessage({ type: "ping" });
    } catch (_err) {
      /* 忽略 */
    }
  }, 20000);
}

if (!EMBEDDED) {
  window.addEventListener("pagehide", () => {
    if (sidePanelCloseSent) return;
    sidePanelCloseSent = true;
    try {
      if (chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: "up-exporter-sidepanel", open: false, windowId: sidePanelWindowId });
      }
    } catch (_err) {
      /* 扩展重载时忽略 */
    }
  });
}

// 题库识别结果缓存（内存，60 秒）：避免切标签页/窗口焦点反复请求接口
const qbResolveCache = new Map();

const state = {
  manual: { courseId: "", classId: "", token: "", baseUrl: "" },
  ctx: null,
  ctxKey: "",
  lastBaseUrl: "",
  running: false,
  progress: null,
  result: null,
  error: "",
  downloading: false,
  downloaded: false,
};

let contextSeq = 0;
let renderQueued = false;
let savedTipTimer = 0;

/* ------------------------------ 初始化 ------------------------------ */

async function init() {
  try {
    const stored = await chrome.storage.local.get([STORAGE_MANUAL, STORAGE_LAST_BASE]);
    const manual = stored[STORAGE_MANUAL] || {};
    state.manual = {
      courseId: String(manual.courseId || ""),
      classId: String(manual.classId || ""),
      token: String(manual.token || ""),
      baseUrl: String(manual.baseUrl || ""),
    };
    state.lastBaseUrl = String(stored[STORAGE_LAST_BASE] || "");
  } catch (_err) {
    /* 读取失败时使用默认值 */
  }

  fillManualForm();
  if (INLINE) {
    document.body.classList.add("inline");
  }
  if (EMBEDDED && !INLINE) {
    document.body.classList.add("embedded");
    if (el.btnCloseEmbedded) el.btnCloseEmbedded.hidden = false;
  }
  bindEvents();
  await refreshContext();
  render();
  startInlineHeightReporter();
}

// 内嵌在原插件「04 导出题目」里：把内容高度报给父页面，避免 iframe 内部出现滚动条
function startInlineHeightReporter() {
  if (!INLINE || window.parent === window) return;
  const panel = document.querySelector(".panel");
  if (!panel) return;
  let lastHeight = 0;
  const report = () => {
    const height = Math.ceil(panel.getBoundingClientRect().height);
    if (!height || height === lastHeight) return;
    lastHeight = height;
    try {
      window.parent.postMessage({ source: "ulearning-exporter", type: "inline-height", height }, "*");
    } catch (_err) {
      /* 忽略 */
    }
  };
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(report).observe(panel);
  }
  window.addEventListener("load", report);
  window.addEventListener("resize", report);
  setTimeout(report, 60);
}

function bindEvents() {
  el.btnExport.addEventListener("click", () => {
    runExport();
  });
  el.btnDownload.addEventListener("click", () => {
    downloadResult();
  });
  el.manualForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveManual();
  });
  el.btnClearManual.addEventListener("click", () => {
    clearManual();
  });
  if (el.btnClearCache) {
    el.btnClearCache.addEventListener("click", () => {
      clearQbCache();
    });
  }
  if (el.btnCloseEmbedded) {
    el.btnCloseEmbedded.addEventListener("click", () => {
      try {
        window.parent.postMessage({ source: "ulearning-exporter", type: "panel-close" }, "*");
      } catch (_err) {
        /* 忽略 */
      }
    });
  }

  if (chrome.tabs && chrome.tabs.onActivated) {
    chrome.tabs.onActivated.addListener(() => {
      if (EMBEDDED_TAB_ID !== null) return; // 网页内面板固定跟踪所在标签页
      if (!state.running) refreshContext();
    });
  }
  if (chrome.tabs && chrome.tabs.onUpdated) {
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (state.running) return;
      if (EMBEDDED_TAB_ID !== null) {
        if (tabId !== EMBEDDED_TAB_ID) return;
        if (changeInfo.status === "complete" || changeInfo.url) {
          refreshContext();
        }
        return;
      }
      if (!tab || !tab.active) return;
      if (changeInfo.status === "complete" || changeInfo.url) {
        refreshContext();
      }
    });
  }
  if (chrome.windows && chrome.windows.onFocusChanged) {
    chrome.windows.onFocusChanged.addListener(() => {
      if (EMBEDDED_TAB_ID !== null) return;
      if (!state.running) refreshContext();
    });
  }
}

/* --------------------------- 识别当前课程页 --------------------------- */

function urlParam(sources, names) {
  for (const params of sources) {
    for (const name of names) {
      const value = params.get(name);
      if (value) return String(value).trim();
    }
  }
  return "";
}

function isCoursewareHost(host) {
  const value = String(host || "").toLowerCase();
  // 课件学习站：东莞理工的 ua.dgut.edu.cn，以及优学院 SaaS 的各子域
  return value === "ua.dgut.edu.cn" || /(^|\.)ulearning\.cn$/.test(value);
}

function isLmsHost(host) {
  return String(host || "").toLowerCase() === "lms.dgut.edu.cn";
}

function hostOfUrl(urlStr) {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch (_err) {
    return "";
  }
}

/**
 * 解析当前标签页，返回要导出什么：
 * - ua.dgut.edu.cn / *.ulearning.cn → 课件章节测试（courseware）
 * - lms.dgut.edu.cn 的旧版课程考试页（/courseweb/ulearning/…/#/course/exam?courseId=…，有题库训练入口）
 *   → 题库训练（questionbank），qtId 由接口查询
 * - lms.dgut.edu.cn 的题库训练页面（#/questionTrain/student/{qtId}/{ocId} 或 /practice/{qtId}/{ocId}/{qtType}）
 *   → 题库训练，直接带上 qtId / ocId / qtType
 * - 其余页面（含 lms 首页、新版考试列表、课件/单元/工作台等课程页、utest 的考试列表等）→ supported:false
 */
function parsePageContext(urlStr) {
  try {
    const url = new URL(urlStr);
    const host = url.hostname.toLowerCase();
    const hash = url.hash || "";
    const sources = [url.searchParams];
    if (hash.includes("?")) {
      sources.push(new URLSearchParams(hash.slice(hash.indexOf("?") + 1)));
    }
    const courseIdParam = urlParam(sources, ["courseId", "courseid", "course_id"]);
    const classIdParam = urlParam(sources, ["classId", "classid", "class_id"]);

    if (isLmsHost(host)) {
      const isUtest = /\/utest\//i.test(url.pathname);
      let qtId = "";
      let courseId = "";
      let qtType = "";
      let match = hash.match(/\/questionTrain\/practice\/(\d+)\/(\d+)(?:\/(\d+))?/);
      if (match) {
        qtId = match[1];
        courseId = match[2];
        qtType = match[3] || "1";
      } else if ((match = hash.match(/\/questionTrain\/student\/(\d+)\/(\d+)/))) {
        qtId = match[1];
        courseId = match[2];
        qtType = "1";
      }
      if (!qtId && isUtest) {
        // utest 里除题库训练外的页面（如考试列表）不处理
        return { supported: false, mode: "", origin: url.origin, host, courseId: "", classId: "", qtId: "", qtType: "" };
      }
      if (!courseId) courseId = courseIdParam;
      if (!courseId) {
        return { supported: false, mode: "", origin: url.origin, host, courseId: "", classId: "", qtId: "", qtType: "" };
      }
      // 只有旧版课程考试页（/courseweb/ulearning/…，带「题库训练」入口）和题库训练页属于题库模式；
      // 新版的考试列表、课件、单元、工作台等普通课程页不识别，避免还没进题库就显示题库面板
      const isExamPage = /\/course\/exam(?:\?|$|\/)/i.test(hash);
      const isLegacyExamPage = isExamPage && /^\/courseweb\/ulearning\//i.test(url.pathname);
      if (!qtId && !isLegacyExamPage) {
        return { supported: false, mode: "", origin: url.origin, host, courseId: "", classId: "", qtId: "", qtType: "" };
      }
      return {
        supported: true,
        mode: "questionbank",
        origin: url.origin,
        host,
        courseId,
        classId: "",
        qtId,
        qtType: qtType || "1",
      };
    }

    if (isCoursewareHost(host)) {
      return {
        supported: true,
        mode: "courseware",
        origin: url.origin,
        host,
        courseId: courseIdParam,
        classId: classIdParam,
        qtId: "",
        qtType: "",
      };
    }
    return { supported: false, mode: "", origin: url.origin, host, courseId: "", classId: "", qtId: "", qtType: "" };
  } catch (_err) {
    return null;
  }
}

async function getActiveTab() {
  try {
    if (EMBEDDED_TAB_ID !== null) {
      const tab = await chrome.tabs.get(EMBEDDED_TAB_ID);
      return tab || null;
    }
    let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tabs || !tabs.length) {
      tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    }
    return tabs && tabs[0] ? tabs[0] : null;
  } catch (_err) {
    return null;
  }
}

/** Cookie 值可能被页面的 escape() 编码过（%XX / %uXXXX），按页面的 unescape 规则还原。 */
function decodeCookieValue(raw) {
  const value = String(raw || "");
  if (!/%u[0-9a-fA-F]{4}|%[0-9a-fA-F]{2}/.test(value)) return value;
  try {
    return value
      .replace(/%u([0-9a-fA-F]{4})/g, (_match, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/%([0-9a-fA-F]{2})/g, (_match, hex) => String.fromCharCode(parseInt(hex, 16)));
  } catch (_err) {
    return value;
  }
}

/** 把 Cookie 字符串解析成「小写名字 → 值」的映射（同名只取第一个，和页面的 getCookie 行为一致）。 */
function parseCookieString(cookieText) {
  const map = new Map();
  for (const part of String(cookieText || "").split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim().toLowerCase();
    if (!name || map.has(name)) continue;
    const value = decodeCookieValue(part.slice(idx + 1).trim());
    if (value) map.set(name, value);
  }
  return map;
}

/**
 * 从 Cookie 映射里取登录令牌。
 * 优学院（ua.dgut.edu.cn）的页面实际用的是 cookie `token`（父域 .dgut.edu.cn 上），
 * 同时也会出现 `AUTHORIZATION` / `ua-authorization`，按优先级都兼容。
 */
function tokensFromCookieMap(map) {
  const exact = (names) => {
    for (const name of names) {
      if (map.get(name)) return map.get(name);
    }
    return "";
  };
  let authorization = exact(["authorization", "token"]);
  let uaAuthorization = exact(["ua-authorization", "uaauthorization"]);
  if (!authorization) {
    for (const [name, value] of map) {
      if (/(authorization|token)$/.test(name)) {
        authorization = value;
        break;
      }
    }
  }
  if (!uaAuthorization) uaAuthorization = authorization;
  if (!authorization) authorization = uaAuthorization;
  return { authorization, uaAuthorization };
}

/** 从 Cookie 里尝试解析 USER_INFO 的 userId（题库接口的 traceId 参数，可选）。 */
function traceIdFromCookies(cookies) {
  for (const cookie of cookies || []) {
    if (!/^(user_?info|userinfo)$/i.test(cookie.name || "")) continue;
    try {
      const obj = JSON.parse(decodeCookieValue(cookie.value || ""));
      const id = obj && (obj.userId ?? obj.userid ?? obj.user_id ?? obj.id ?? obj.uid);
      if (id !== undefined && id !== null && String(id) !== "") return String(id);
    } catch (_err) {
      /* 不是 JSON 就忽略 */
    }
  }
  return "";
}

/**
 * 读取登录令牌。
 * 1) Cookie：用页面 URL 查询，能拿到父域（如 .dgut.edu.cn）和限定路径下真正发给页面的 Cookie；
 *    只用 domain 过滤会漏掉父域 Cookie，所以按 url(页面) → url(站点根) → domain 依次尝试。
 * 2) 页面主世界：ua 的页面把 token 写进 window.AUTHORIZATION，lms 的页面写进 window.Authorization。
 * 3) 页面隔离世界：document.cookie（非 HttpOnly）与 localStorage / sessionStorage。
 */
async function detectTokens(tabId, host, pageUrl, origin) {
  const tokens = { authorization: "", uaAuthorization: "", source: "", traceId: "" };

  const filters = [];
  if (pageUrl) filters.push({ url: pageUrl });
  if (origin) filters.push({ url: `${origin}/` });
  if (host) filters.push({ domain: host });
  for (const filter of filters) {
    try {
      const cookies = await chrome.cookies.getAll(filter);
      if (!tokens.traceId) tokens.traceId = traceIdFromCookies(cookies);
      const text = (cookies || []).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
      const found = tokensFromCookieMap(parseCookieString(text));
      if (found.authorization || found.uaAuthorization) {
        tokens.authorization = found.authorization;
        tokens.uaAuthorization = found.uaAuthorization;
        tokens.source = "cookie";
        break;
      }
    } catch (_err) {
      /* 某一种过滤方式不可用时继续试下一种 */
    }
  }

  if (tabId == null) return tokens;

  let pageAuth = "";
  try {
    const main = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: () => {
        try {
          const value = window.AUTHORIZATION || window.Authorization;
          if (typeof value !== "string") return "";
          const text = value.trim();
          return text === "undefined" || text === "null" ? "" : text;
        } catch (_err) {
          return "";
        }
      },
    });
    const value = main && main[0] && main[0].result;
    if (typeof value === "string") pageAuth = value.trim();
  } catch (_err) {
    /* 旧内核不支持 world:"MAIN" 或页面不允许注入时忽略 */
  }

  let storageAuth = "";
  let storageUa = "";
  let cookieAuth = "";
  let cookieUa = "";
  try {
    const injection = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const out = { cookie: "", storage: [] };
        try {
          out.cookie = document.cookie || "";
        } catch (_err) {
          /* 忽略 */
        }
        const push = (key, value) => {
          const text = typeof value === "string" ? value.trim() : "";
          if (text && text.length <= 4096) out.storage.push({ key, value: text });
        };
        const scanStore = (store) => {
          try {
            for (let i = 0; i < store.length; i += 1) {
              const key = store.key(i);
              if (!key || !/token|auth/i.test(key)) continue;
              const value = store.getItem(key);
              if (typeof value !== "string") continue;
              const text = value.trim();
              if (!text) continue;
              if (text[0] === "{" || text[0] === "[") {
                try {
                  const obj = JSON.parse(text);
                  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
                    for (const name of Object.keys(obj)) {
                      if (/^(token|authorization|ua-authorization|uaAuthorization|access_token|accessToken|authToken)$/i.test(name)) {
                        push(`${key}.${name}`, obj[name]);
                      }
                    }
                  }
                } catch (_err) {
                  /* 不是 JSON 就忽略 */
                }
              } else {
                push(key, text);
              }
            }
          } catch (_err) {
            /* 忽略 */
          }
        };
        try {
          scanStore(window.localStorage);
        } catch (_err) {
          /* 忽略 */
        }
        try {
          scanStore(window.sessionStorage);
        } catch (_err) {
          /* 忽略 */
        }
        return out;
      },
    });
    const data = (injection && injection[0] && injection[0].result) || {};
    if (data.cookie) {
      const found = tokensFromCookieMap(parseCookieString(data.cookie));
      cookieAuth = found.authorization;
      cookieUa = found.uaAuthorization;
    }

    const rank = (key) => {
      const k = String(key || "").toLowerCase();
      const last = k.includes(".") ? k.slice(k.lastIndexOf(".") + 1) : k;
      const order = ["authorization", "ua-authorization", "uaauthorization", "token", "accesstoken", "access_token", "authtoken"];
      const idx = order.indexOf(last);
      return idx === -1 ? order.length : idx;
    };
    const list = Array.isArray(data.storage) ? data.storage.slice() : [];
    list.sort((a, b) => rank(a.key) - rank(b.key));
    if (list.length) {
      const first = list[0];
      const second = list.find((item) => item !== first && /ua[-_]?authorization/i.test(item.key));
      storageAuth = String(first.value || "").trim();
      storageUa = second ? String(second.value || "").trim() : "";
    }
  } catch (_err) {
    /* 页面不允许注入时忽略 */
  }

  if (!tokens.authorization && !tokens.uaAuthorization) {
    if (pageAuth) {
      tokens.authorization = pageAuth;
      tokens.uaAuthorization = pageAuth;
      tokens.source = "page";
    } else if (cookieAuth || cookieUa) {
      tokens.authorization = cookieAuth || cookieUa;
      tokens.uaAuthorization = cookieUa || cookieAuth;
      tokens.source = "cookie";
    } else if (storageAuth) {
      tokens.authorization = storageAuth;
      tokens.uaAuthorization = storageUa || storageAuth;
      tokens.source = "storage";
    }
  }
  if (!tokens.uaAuthorization) tokens.uaAuthorization = tokens.authorization;
  if (!tokens.authorization) tokens.authorization = tokens.uaAuthorization;
  return tokens;
}

function emptyTokens() {
  return { authorization: "", uaAuthorization: "", source: "", traceId: "" };
}

function qbCacheKeyFor(baseUrl, qtId, ocId, qtType) {
  return `qbCache:${baseUrl}|${qtId}|${ocId}|${qtType}`;
}

function qbInfoCacheKey(ctx) {
  return `${ctx.origin}|${ctx.courseId}|${ctx.qtId}|${ctx.qtType}|${ctx.tokens.authorization}`;
}

async function resolveQuestionBankContext(ctx, seq) {
  ctx.qbResolving = true;
  ctx.qbError = "";
  render();

  const cacheKey = qbInfoCacheKey(ctx);
  const cached = qbResolveCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 60000) {
    if (seq !== contextSeq) return;
    ctx.qtId = cached.qtId;
    ctx.qb = cached.info;
    ctx.qbError = cached.error || "";
    ctx.qbResolving = false;
    render();
    return;
  }

  const client = new QuestionBankClient({
    baseUrl: ctx.origin,
    authorization: ctx.tokens.authorization,
    traceId: ctx.tokens.traceId || "",
  });
  let qtId = ctx.qtId;
  let info = null;
  let error = "";
  try {
    if (!qtId) {
      const target = await resolveQuestionTraining(client, ctx.courseId);
      qtId = target.qtId;
    }
    const training = await client.getStudentTraining({ qtId, ocId: ctx.courseId });
    if (!training || Number(training.state) !== 1) {
      error = "这门课程的题库训练未开启（可能已关闭或暂未开放）。";
    } else {
      info = {
        total: Number(training.orderTotal) || 0,
        answered: Number(training.answeredTotal) || 0,
        wrong: Number(training.wrongTotal) || 0,
      };
    }
  } catch (err) {
    if (err instanceof AuthError) {
      error = "登录状态已失效：请重新登录优学院并刷新页面。";
    } else {
      error = (err && err.message) || "查询题库训练失败，请稍后重试。";
    }
  }
  if (seq !== contextSeq) return;
  if (qtId) ctx.qtId = String(qtId);
  ctx.qbResolving = false;
  ctx.qbError = error;
  ctx.qb = info;
  if (!error || (qtId && error.startsWith("这门课程的题库训练未开启"))) {
    qbResolveCache.set(cacheKey, { at: Date.now(), qtId: ctx.qtId, info, error });
  }
  render();
}

async function refreshContext() {
  const seq = ++contextSeq;
  const tab = await getActiveTab();

  const ctx = {
    tabId: tab ? tab.id : null,
    url: tab && tab.url ? tab.url : "",
    supported: false,
    mode: "",
    origin: "",
    host: "",
    courseId: "",
    classId: "",
    qtId: "",
    qtType: "",
    tokens: emptyTokens(),
    qbResolving: false,
    qbError: "",
    qb: null,
  };

  if (ctx.url && /^https:\/\//i.test(ctx.url)) {
    const parsed = parsePageContext(ctx.url);
    if (parsed) {
      ctx.host = parsed.host;
      ctx.origin = parsed.origin;
      if (parsed.supported) {
        ctx.supported = true;
        ctx.mode = parsed.mode;
        ctx.courseId = parsed.courseId;
        ctx.classId = parsed.classId;
        ctx.qtId = parsed.qtId;
        ctx.qtType = parsed.qtType;
      }
    }
  }

  if (ctx.supported) {
    ctx.tokens = await detectTokens(ctx.tabId, ctx.host, ctx.url, ctx.origin);
  }
  if (seq !== contextSeq) {
    return; // 期间又触发了新的识别，丢弃这次结果
  }

  const newKey = `${ctx.mode}|${ctx.origin}|${ctx.courseId}|${ctx.classId}|${ctx.qtId}`;
  if (state.ctxKey && state.ctxKey !== newKey && !state.running) {
    state.error = "";
  }
  state.ctx = ctx;
  state.ctxKey = newKey;

  const readyForBase =
    ctx.supported &&
    ctx.courseId &&
    (ctx.mode === "questionbank" ? Boolean(ctx.tokens.authorization) : Boolean(ctx.classId));
  if (readyForBase) {
    state.lastBaseUrl = ctx.origin;
    try {
      await chrome.storage.local.set({ [STORAGE_LAST_BASE]: ctx.origin });
    } catch (_err) {
      /* 忽略 */
    }
  }

  // 当前标签页切到了另一门课：清掉上一门课的结果，避免下载到错的文件
  const result = state.result;
  if (result && !state.running && ctx.supported && ctx.courseId) {
    if (ctx.mode === "questionbank") {
      const changed =
        result.mode !== "questionbank" ||
        ctx.origin !== result.baseUrl ||
        ctx.courseId !== String(result.courseId) ||
        (ctx.qtId && String(ctx.qtId) !== String(result.qtId));
      if (changed) {
        state.result = null;
        state.downloaded = false;
      }
    } else if (ctx.mode === "courseware") {
      const changed =
        result.mode === "questionbank" ||
        ctx.origin !== result.baseUrl ||
        ctx.courseId !== result.courseId ||
        ctx.classId !== result.classId;
      if (changed) {
        state.result = null;
        state.downloaded = false;
      }
    }
  }

  render();

  if (ctx.supported && ctx.mode === "questionbank" && ctx.courseId && ctx.tokens.authorization && seq === contextSeq) {
    resolveQuestionBankContext(ctx, seq);
  }
}

/* ------------------------------ 配置 ------------------------------ */

function normalizeBaseUrl(value) {
  let url = String(value || "").trim();
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url.replace(/\/+$/, "");
}

function effectiveConfig() {
  const ctx = state.ctx || {};
  const tokens = ctx.tokens || {};
  const manual = state.manual;

  const baseUrl = normalizeBaseUrl(manual.baseUrl || ctx.origin || state.lastBaseUrl || "");
  const baseHost = hostOfUrl(baseUrl);

  let mode = "courseware";
  if (ctx.supported) mode = ctx.mode;
  else if (isLmsHost(baseHost)) mode = "questionbank";
  if (manual.baseUrl) {
    if (isLmsHost(baseHost)) mode = "questionbank";
    else if (ctx.supported && ctx.host === baseHost) mode = ctx.mode;
    else if (isCoursewareHost(baseHost)) mode = "courseware";
  }

  const courseId = String(manual.courseId || ctx.courseId || "").trim();
  const classId = mode === "courseware" ? String(manual.classId || ctx.classId || "").trim() : "";
  const token = String(manual.token || tokens.authorization || "").trim();
  const uaToken = String(manual.token || tokens.uaAuthorization || token).trim();
  const traceId = String(tokens.traceId || "").trim();

  let qtId = "";
  let qtType = "1";
  if (mode === "questionbank") {
    const manualCourseDiffers = Boolean(manual.courseId && ctx.courseId && manual.courseId !== ctx.courseId);
    if (ctx.mode === "questionbank" && !manualCourseDiffers) {
      qtId = String(ctx.qtId || "");
      qtType = String(ctx.qtType || "1");
    }
  }

  return { mode, courseId, classId, qtId, qtType, token, uaToken, traceId, baseUrl };
}

function fillManualForm() {
  el.inCourse.value = state.manual.courseId;
  el.inClass.value = state.manual.classId;
  el.inToken.value = state.manual.token;
  el.inBase.value = state.manual.baseUrl;
}

async function saveManual() {
  state.manual = {
    courseId: el.inCourse.value.trim(),
    classId: el.inClass.value.trim(),
    token: el.inToken.value.trim(),
    baseUrl: normalizeBaseUrl(el.inBase.value),
  };
  el.inBase.value = state.manual.baseUrl;
  state.error = "";
  try {
    await chrome.storage.local.set({ [STORAGE_MANUAL]: state.manual });
  } catch (_err) {
    /* 忽略 */
  }
  showSavedTip("已保存");
  render();
}

async function clearManual() {
  state.manual = { courseId: "", classId: "", token: "", baseUrl: "" };
  state.error = "";
  fillManualForm();
  try {
    await chrome.storage.local.remove(STORAGE_MANUAL);
  } catch (_err) {
    /* 忽略 */
  }
  showSavedTip("已清空");
  render();
}

async function clearQbCache() {
  const cfg = effectiveConfig();
  if (cfg.mode !== "questionbank" || !cfg.courseId || !cfg.token || !cfg.qtId) {
    showSavedTip("请先识别题库");
    return;
  }
  try {
    const cacheKey = qbCacheKeyFor(cfg.baseUrl, cfg.qtId, cfg.courseId, cfg.qtType || "1");
    await chrome.storage.local.remove(cacheKey);
    showSavedTip("已清空");
  } catch (_err) {
    showSavedTip("清空失败");
  }
  render();
}

function showSavedTip(text) {
  el.savedTip.textContent = text;
  el.savedTip.hidden = false;
  clearTimeout(savedTipTimer);
  savedTipTimer = setTimeout(() => {
    el.savedTip.hidden = true;
  }, 1800);
}

/* ------------------------------ 导出 ------------------------------ */

function shortText(text, maxLen) {
  const value = String(text || "");
  return value.length > maxLen ? `${value.slice(0, maxLen)}…` : value;
}

function progressView(info) {
  if (info.phase === "training") {
    return { ratio: 0.02, text: "正在读取题库信息…" };
  }
  if (info.phase === "sheet") {
    return { ratio: 0.05, text: "正在读取答题卡…" };
  }
  if (info.phase === "questions") {
    const pages = Math.max(1, info.pages || 1);
    const page = Math.min(pages, info.page || 1);
    return {
      ratio: 0.05 + (0.15 * (page - 1)) / pages,
      text: `读取题目列表 ${page}/${pages}…`,
    };
  }
  if (info.phase === "answer") {
    const total = Math.max(1, info.total || 1);
    const done = Math.min(total, info.index || 0);
    const resumed = info.resumed ? ` · 缓存 ${info.resumed}` : "";
    return {
      ratio: 0.2 + 0.78 * (done / total),
      text: `获取答案 ${done}/${total} · 成功 ${info.succeeded || 0} · 失败 ${info.failed || 0}${resumed}`,
    };
  }

  const total = Math.max(1, info.chapterCount || 1);
  const idx = info.chapterIndex || 0;
  if (info.phase === "directory") {
    return { ratio: 0.03, text: "正在读取课程目录…" };
  }
  if (info.phase === "chapter") {
    return {
      ratio: Math.max(0, (idx - 1) / total),
      text: `读取第 ${idx}/${total} 章：${shortText(info.chapterTitle, 18)}`,
    };
  }
  if (info.phase === "question") {
    return {
      ratio: Math.min(0.99, (idx - 0.5) / total),
      text: `第 ${idx}/${total} 章 · 已获取 ${info.totalQuestions || 0} 题`,
    };
  }
  if (info.phase === "writing") {
    return { ratio: 0.99, text: "正在整理并生成 JSON…" };
  }
  return { ratio: 0, text: "处理中…" };
}

function handleProgress(info) {
  state.progress = progressView(info || {});
  scheduleRender();
}

function describeError(err) {
  if (err instanceof AuthError) {
    return "登录状态已失效或没有权限：请重新登录优学院并刷新课程页面，然后再试一次。";
  }
  const message = err && err.message ? err.message : String(err);
  return `导出失败：${message}`;
}

async function runExport() {
  if (state.running) return;
  const cfg = effectiveConfig();
  const isQb = cfg.mode === "questionbank";

  if (!cfg.courseId) {
    state.error = isQb
      ? "未检测到课程页面：请先打开题库训练页面（lms.dgut.edu.cn，地址里带 #/questionTrain/…）；或在“手动设置”里填写课程 ID（LMS 课程 ID）。"
      : "未检测到课程页面：请先打开优学院课程的章节学习页；或在“手动设置”里填写课程 ID 和班级 ID。";
    render();
    return;
  }
  if (!isQb && !cfg.classId) {
    state.error = "未检测到班级 ID：请先打开优学院课程的章节学习页；或在“手动设置”里填写班级 ID。";
    render();
    return;
  }
  if (!cfg.baseUrl) {
    state.error = "未检测到服务器地址：请先打开优学院课程页面，或在“手动设置”里填写服务器地址。";
    render();
    return;
  }
  if (!cfg.token) {
    state.error = "未检测到登录令牌：请确认已登录优学院；或在“手动设置”里填写登录令牌。";
    render();
    return;
  }

  state.running = true;
  state.error = "";
  state.result = null;
  state.downloaded = false;
  state.progress = { ratio: 0, text: "准备中…" };
  render();

  try {
    let result;
    if (isQb) {
      const client = new QuestionBankClient({
        baseUrl: cfg.baseUrl,
        authorization: cfg.token,
        traceId: cfg.traceId,
      });
      let qtId = cfg.qtId;
      if (!qtId) {
        state.progress = { ratio: 0.01, text: "正在查找题库训练…" };
        scheduleRender();
        const target = await resolveQuestionTraining(client, cfg.courseId);
        qtId = target.qtId;
      }
      const qtType = cfg.qtType || "1";
      const cacheKey = qbCacheKeyFor(cfg.baseUrl, qtId, cfg.courseId, qtType);
      let cachedAnswers = {};
      try {
        const stored = await chrome.storage.local.get([cacheKey]);
        const cached = stored[cacheKey];
        if (cached && cached.answers && typeof cached.answers === "object") cachedAnswers = cached.answers;
      } catch (_err) {
        /* 缓存读取失败就从头取答案 */
      }

      let lastSaveAt = 0;
      const persist = async (answers, force) => {
        const now = Date.now();
        if (!force && now - lastSaveAt < 1500) return;
        lastSaveAt = now;
        try {
          await chrome.storage.local.set({ [cacheKey]: { answers, updatedAt: now } });
        } catch (_err) {
          /* 忽略 */
        }
      };

      result = await exportQuestionBank(client, {
        qtId,
        ocId: cfg.courseId,
        qtType,
        cachedAnswers,
        onProgress: handleProgress,
        onCheckpoint: (answers) => {
          persist(answers, false);
        },
      });
      await persist(result.answers || {}, true);

      if (state.ctx && state.ctx.mode === "questionbank" && state.ctx.courseId === cfg.courseId) {
        state.ctx.qtId = String(qtId);
        state.ctx.qtType = qtType;
        if (!state.ctx.qb) state.ctx.qb = { total: result.bankTotal, answered: 0, wrong: 0 };
        else state.ctx.qb.total = result.bankTotal;
        state.ctx.qbResolving = false;
        state.ctx.qbError = "";
      }
    } else {
      const client = new UlearningClient({
        baseUrl: cfg.baseUrl,
        host: UlearningClient.hostnameOf(cfg.baseUrl),
        authorization: cfg.token,
        uaAuthorization: cfg.uaToken,
      });
      result = await exportCourseQuestions(client, {
        courseId: cfg.courseId,
        classId: cfg.classId,
        onProgress: handleProgress,
      });
    }

    state.result = result;
    state.progress = null;
    if (result.baseUrl) {
      state.lastBaseUrl = result.baseUrl;
      try {
        await chrome.storage.local.set({ [STORAGE_LAST_BASE]: result.baseUrl });
      } catch (_err) {
        /* 忽略 */
      }
    }
  } catch (err) {
    state.progress = null;
    state.error = describeError(err);
  } finally {
    state.running = false;
    render();
  }
}

/* ------------------------------ 下载 ------------------------------ */

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function downloadTextFile(relativePath, text) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([text], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    chrome.downloads.download(
      { url, filename: relativePath, conflictAction: "uniquify", saveAs: false },
      (downloadId) => {
        const lastError = chrome.runtime.lastError;
        if (lastError || downloadId === undefined) {
          URL.revokeObjectURL(url);
          reject(new Error(lastError ? lastError.message : "下载未开始"));
          return;
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        resolve(downloadId);
      }
    );
  });
}

async function downloadResult() {
  const result = state.result;
  if (!result || state.downloading) return;

  state.downloading = true;
  state.error = "";
  render();

  try {
    await downloadTextFile(`${result.outputFolder}/${result.fileNameShuati}`, result.shuatiText);
    await downloadTextFile(`${result.outputFolder}/${result.fileNameComplete}`, result.completeText);
    state.downloaded = true;
  } catch (err) {
    state.error = `下载失败：${err && err.message ? err.message : err}`;
  } finally {
    state.downloading = false;
    render();
  }
}

/* ------------------------------ 渲染 ------------------------------ */

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

function render() {
  const cfg = effectiveConfig();
  renderContext(cfg);
  renderButtons();
  renderProgress();
  renderResult();
  renderError();
}

function renderContext(cfg) {
  const ctx = state.ctx || {};
  const isQb = cfg.mode === "questionbank";
  const hasCourse = Boolean(cfg.courseId);
  const hasSecond = isQb ? Boolean(cfg.qtId) : Boolean(cfg.classId);

  if (el.sub) {
    if (ctx.supported && ctx.mode === "questionbank") {
      el.sub.textContent = "题库训练 · 导出 JSON";
    } else if (ctx.supported && ctx.mode === "courseware") {
      el.sub.textContent = "课件章节测试 · 导出 JSON";
    } else {
      el.sub.textContent = "课件章节测试 / 题库训练 · 导出 JSON";
    }
  }
  if (el.ctxClassLabel) el.ctxClassLabel.textContent = isQb ? "题库" : "班级";

  el.ctxCourse.textContent = hasCourse ? cfg.courseId : "未检测到";
  el.ctxCourse.classList.toggle("empty", !hasCourse);

  let secondText = "未检测到";
  let secondEmpty = true;
  if (isQb) {
    if (cfg.qtId) {
      const info = ctx.qb;
      secondText = info && info.total ? `${cfg.qtId} · ${info.total} 题` : cfg.qtId;
      secondEmpty = false;
    } else if (ctx.qbResolving) {
      secondText = "识别中…";
      secondEmpty = false;
    } else if (ctx.qbError) {
      secondText = "未找到";
      secondEmpty = true;
    }
  } else if (cfg.classId) {
    secondText = cfg.classId;
    secondEmpty = false;
  }
  el.ctxClass.textContent = secondText;
  el.ctxClass.classList.toggle("empty", secondEmpty);

  const hasToken = Boolean(cfg.token);
  let dotClass = "warn";
  let authText = "未检测到登录令牌";
  if (hasToken) {
    dotClass = "ok";
    if (state.manual.token) {
      authText = "已填写令牌";
    } else if (state.ctx && state.ctx.tokens && state.ctx.tokens.source === "cookie") {
      authText = "已识别 · Cookie";
    } else if (state.ctx && state.ctx.tokens && state.ctx.tokens.source === "storage") {
      authText = "已识别 · 本地存储";
    } else if (state.ctx && state.ctx.tokens && state.ctx.tokens.source === "page") {
      authText = "已识别 · 页面";
    } else {
      authText = "已识别";
    }
  }
  el.authDot.className = `dot ${dotClass}`;
  el.authText.textContent = authText;

  let hint = "";
  if (isQb) {
    if (!hasCourse) {
      if (ctx.supported && ctx.mode === "questionbank") {
        hint = "当前页面地址里缺少课程 ID，请进入具体课程的考试页或题库训练页，或在“手动设置”里填写课程 ID。";
      } else if (isLmsHost(ctx.host) || isLmsHost(hostOfUrl(cfg.baseUrl))) {
        hint = "请进入某门课程的题库训练页面（#/questionTrain/…）后再试，会自动识别课程题库。";
      } else {
        hint = "请先打开优学院页面：课件学习页（ua.dgut.edu.cn）或题库训练页（lms.dgut.edu.cn），这里会自动识别课程、题库和登录状态；也可以在“手动设置”里填写。";
      }
    } else if (!cfg.baseUrl) {
      hint = "还需要服务器地址：请在“手动设置”里填写 https://lms.dgut.edu.cn。";
    } else if (ctx.qbError) {
      hint = ctx.qbError;
    } else if (!cfg.qtId && ctx.qbResolving) {
      hint = "正在查找这门课的题库训练…";
    } else if (!hasToken) {
      hint = "未读取到登录令牌：请确认已登录优学院，或在“手动设置”里填写登录令牌。";
    } else if (!cfg.qtId) {
      hint = "导出时会自动查找这门课的题库训练。";
    }
  } else if (!hasCourse || !hasSecond) {
    if (ctx.supported) {
      hint = "当前页面地址里缺少课程 ID 或班级 ID，请进入具体课程的章节学习页，或在“手动设置”里补充。";
    } else {
      hint = "请先打开优学院页面：课件学习页（ua.dgut.edu.cn）或题库训练页（lms.dgut.edu.cn），这里会自动识别课程、题库和登录状态；也可以在“手动设置”里填写。";
    }
  } else if (!cfg.baseUrl) {
    hint = "还需要服务器地址：请先打开优学院课程页面，或在“手动设置”里填写服务器地址。";
  } else if (!hasToken) {
    hint = "未读取到登录令牌：请确认已登录优学院，或在“手动设置”里填写登录令牌。";
  }
  el.ctxHint.textContent = hint;
  el.ctxHint.hidden = !hint;
}

function renderButtons() {
  el.btnExport.disabled = state.running;
  el.btnExportSpin.hidden = !state.running;
  if (state.running) {
    el.btnExportLabel.textContent = "导出中…";
  } else if (state.error) {
    el.btnExportLabel.textContent = "重试";
  } else if (state.result) {
    el.btnExportLabel.textContent = "重新导出";
  } else {
    el.btnExportLabel.textContent = "一键导出";
  }

  const canDownload = Boolean(state.result) && state.result.totalQuestions > 0;
  el.btnDownload.hidden = !canDownload;
  if (canDownload) {
    el.btnDownload.disabled = state.downloading;
    el.btnDownloadSpin.hidden = !state.downloading;
    el.btnDownloadLabel.textContent = state.downloading
      ? "正在下载…"
      : state.downloaded
        ? "再次下载"
        : "下载";
  } else {
    el.btnDownload.disabled = true;
    el.btnDownloadSpin.hidden = true;
    el.btnDownloadLabel.textContent = "下载";
  }
}

function renderProgress() {
  const view = state.progress;
  if (!state.running || !view) {
    el.progress.hidden = true;
    el.barFill.style.width = "0%";
    return;
  }
  el.progress.hidden = false;
  const ratio = Math.max(0, Math.min(1, view.ratio || 0));
  el.barFill.style.width = `${(ratio * 100).toFixed(1)}%`;
  el.progressText.textContent = view.text || "";
}

function makeFileRow(name, bytes) {
  const li = document.createElement("li");
  const nameEl = document.createElement("span");
  nameEl.className = "name";
  nameEl.textContent = name;
  nameEl.title = name;
  const sizeEl = document.createElement("span");
  sizeEl.className = "size";
  sizeEl.textContent = formatBytes(bytes);
  li.append(nameEl, sizeEl);
  return li;
}

function formatCourseName(name) {
  const value = String(name || "").trim();
  if (!value) return "未命名课程";
  // 课程名本身带《》时（如《形势与政策》…）不再重复套一层书名号
  return /^《.*》/.test(value) ? value : `《${value}》`;
}

function renderResult() {
  const result = state.result;
  if (!result) {
    el.result.hidden = true;
    return;
  }
  const empty = result.totalQuestions === 0;
  const isQb = result.mode === "questionbank";
  el.result.hidden = false;
  el.result.classList.toggle("empty", empty);
  el.resultMark.textContent = empty ? "!" : "✓";
  el.resultTitle.textContent = empty ? (isQb ? "没有找到题目" : "没有找到测试题") : "导出完成";

  let summary = `${formatCourseName(result.courseName)} · 共 ${result.questionCount} 题`;
  if (isQb) {
    const bankTotal = Number(result.bankTotal) || 0;
    if (bankTotal > result.totalQuestions) {
      summary = `${formatCourseName(result.courseName)} · 题库训练 · 已导出 ${result.questionCount} / ${bankTotal} 题`;
    } else {
      summary = `${formatCourseName(result.courseName)} · 题库训练 · 共 ${result.questionCount} 题`;
    }
  }
  el.resultSummary.textContent = summary;
  el.resultFiles.hidden = empty;
  el.resultFiles.replaceChildren(
    ...(empty
      ? []
      : [makeFileRow(result.fileNameShuati, result.shuatiBytes), makeFileRow(result.fileNameComplete, result.completeBytes)])
  );

  let hintText = "";
  if (empty) {
    if (isQb) {
      hintText = result.emptyReason || "这个题库里没有可导出的题目（题库可能为空，或题目已被删除）。";
    } else {
      const skipped = result.skippedChapters || [];
      if (skipped.length) {
        const names = skipped.slice(0, 2).map((chapter) => `《${chapter.title}》`).join("、");
        const more = skipped.length > 2 ? " 等" : "";
        hintText = `有 ${skipped.length} 个章节读取失败（${names}${more}），没有拿到题目，请检查网络后重新导出。`;
      } else {
        hintText = "这门课程的课件里没有章节测试题（可能只有文档、视频等）。导出只包含课件里的章节测试，不包含考试、作业或题库训练。";
      }
    }
  } else if (isQb) {
    const notes = [];
    if (result.pendingCount > 0) notes.push(`还有 ${result.pendingCount} 道题没取到答案，再次导出会从断点继续补齐`);
    if (result.deletedCount > 0) notes.push(`已跳过 ${result.deletedCount} 道已从题库删除的题`);
    if (result.unsupportedCount > 0) notes.push(`已跳过 ${result.unsupportedCount} 道暂不支持的题型`);
    hintText = `${notes.length ? notes.join("；") + "；" : ""}保存到 下载/${result.outputFolder}/`;
  } else {
    const skipped =
      result.skippedChapters && result.skippedChapters.length
        ? `已跳过 ${result.skippedChapters.length} 个章节；`
        : "";
    hintText = `${skipped}保存到 下载/${result.outputFolder}/`;
  }
  el.resultHint.textContent = hintText;
  el.resultHint.classList.toggle("warn", empty);
}

function renderError() {
  if (state.error) {
    el.error.textContent = state.error;
    el.error.hidden = false;
  } else {
    el.error.textContent = "";
    el.error.hidden = true;
  }
}

init();