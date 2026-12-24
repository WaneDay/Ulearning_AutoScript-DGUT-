// 纯逻辑模块：不依赖任何 Chrome API，浏览器扩展页面与 Node 测试均可直接使用。
// 这里的处理规则与 Python 原版 exporter.py 一一对应，保证导出结果与原版一致。

const TYPE_MAP = { 1: "选择题", 2: "选择题", 4: "判断题", 5: "填空题", 6: "问答题" };
const TRUE_FALSE_WORDS = new Set(["t", "f", "true", "false", "对", "错", "正确", "错误"]);

function normalizeTypeCode(value) {
  if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  return value;
}

/** 对应 Python 的 sanitize_filename：替换非法字符、空白转下划线、最多 100 字符。 */
export function sanitizeFilename(filename) {
  let name = filename == null ? "untitled" : String(filename);
  name = name.replace(/[<>:"/\\|?*]/g, "_");
  name = name.replace(/\s+/g, "_");
  name = name.replace(/_+/g, "_");
  name = name.replace(/^_+|_+$/g, "");
  return name.slice(0, 100) || "untitled";
}

/** 对应 Python 的 get_clean_text_from_html：<p> 后补换行、<br> 变换行，再收紧多余空行。 */
export function getCleanTextFromHtml(htmlContent) {
  if (!htmlContent || typeof htmlContent !== "string") {
    return "";
  }
  const doc = new DOMParser().parseFromString(htmlContent, "text/html");
  doc.querySelectorAll("p").forEach((p) => {
    p.appendChild(doc.createTextNode("\n"));
  });
  doc.querySelectorAll("br").forEach((br) => {
    br.replaceWith(doc.createTextNode("\n"));
  });
  let text = doc.body ? doc.body.textContent || "" : "";
  text = text.replace(/\n\s*\n/g, "\n\n");
  text = text.replace(/^\s*\n|\n\s*$/, "");
  return text.trim();
}

/** 题干 HTML 里是否带填空输入框。 */
export function hasFillInputs(htmlContent) {
  if (!htmlContent || typeof htmlContent !== "string") {
    return false;
  }
  const lower = htmlContent.toLowerCase();
  return lower.includes("input-wrapper") || lower.includes("<input");
}

/** 把填空题题干里的输入框替换成 {答案}，缺答案时写 {___}。 */
export function buildFillStem(titleHtml, answers) {
  const list = Array.isArray(answers) ? answers : [];
  if (!titleHtml) {
    return list.map((answer) => (answer ? `{${answer}}` : "{___}")).join("");
  }

  const doc = new DOMParser().parseFromString(titleHtml, "text/html");
  // 原版直接 select("span.input-wrapper, input") 会把「外层 span + 内层 input」当成两个空，
  // 导致多空填空题的答案错位（第二个空总是 {___}）。这里把被 input-wrapper 包住的 input 去重。
  const blankNodes = Array.from(doc.querySelectorAll("span.input-wrapper, input")).filter(
    (node) => !(node.tagName === "INPUT" && node.closest && node.closest("span.input-wrapper"))
  );
  blankNodes.forEach((node, idx) => {
    const answerText = idx < list.length ? list[idx] : "";
    node.replaceWith(doc.createTextNode(answerText ? `{${answerText}}` : "{___}"));
  });

  let rendered = getCleanTextFromHtml(doc.body ? doc.body.innerHTML : "");
  if (blankNodes.length < list.length) {
    // 与 Python 版一致：多出来的答案直接拼在末尾（不带分隔符，也不补 {___}）
    const extra = list.slice(blankNodes.length).map((answer) => `{${answer}}`).join("");
    rendered = `${rendered} ${extra}`.trim();
  }
  return rendered;
}

export function getQuestionTypeName(typeCodeFromApi) {
  const code = normalizeTypeCode(typeCodeFromApi);
  return Object.prototype.hasOwnProperty.call(TYPE_MAP, code) ? TYPE_MAP[code] : "未知题型";
}

function answersLookLikeChoiceLetters(answers) {
  const normalized = [];
  for (const answer of answers) {
    const text = String(answer || "").replace(/[^A-Za-z]/g, "").toUpperCase();
    if (text) {
      normalized.push(text);
    }
  }
  return normalized.length > 0 && normalized.every((text) => /^[A-Z]+$/.test(text) && text.length <= 2);
}

function answersLookLikeTrueFalse(answers) {
  const normalized = new Set(
    answers
      .filter((answer) => Boolean(answer))
      .map((answer) => String(answer).trim().replace(/\s+/g, "").toLowerCase())
  );
  if (normalized.size === 0) {
    return false;
  }
  for (const value of normalized) {
    if (!TRUE_FALSE_WORDS.has(value)) {
      return false;
    }
  }
  return true;
}

/** 对应 Python 的 _clean_answers：优先 correctAnswerList，其次 answer。 */
export function cleanAnswers(answerData) {
  if (!answerData) {
    return [];
  }
  const list = answerData.correctAnswerList;
  if (Array.isArray(list) ? list.length > 0 : Boolean(list)) {
    return list.map((answer) => getCleanTextFromHtml(String(answer == null ? "" : answer)));
  }
  if (answerData.answer) {
    return [getCleanTextFromHtml(String(answerData.answer))];
  }
  return [];
}

/** 对应 Python 的 infer_platform_question_type。 */
export function inferPlatformQuestionType(qData, answerData) {
  const data = qData || {};
  const rawType = normalizeTypeCode(data.type);
  const inferred = getQuestionTypeName(rawType);
  const choices = data.choiceitemModels;
  const hasOptions = Array.isArray(choices) ? choices.length > 0 : Boolean(choices);
  const titleHtml = data.title || "";
  const answers = cleanAnswers(answerData);

  if (rawType === 5 || hasFillInputs(titleHtml)) {
    return "填空题";
  }
  if (answers.length > 0 && !hasOptions) {
    if (!answersLookLikeChoiceLetters(answers) && !answersLookLikeTrueFalse(answers)) {
      return "填空题";
    }
  }
  if (inferred === "未知题型" && (rawType === 3 || rawType === 5)) {
    return "填空题";
  }
  return inferred;
}

function normalizeTrueFalseAnswer(answers) {
  const ansText = answers.length ? String(answers[0]).toLowerCase() : "";
  return ["true", "t", "对", "正确"].includes(ansText) ? "正确" : "错误";
}

/**
 * 生成「完整 JSON」中的一条记录（字段顺序与 Python 版保持一致）。
 */
export function buildCompleteEntry({ courseName, chapterTitle, unitTitle, parentId, qData, answerData }) {
  const data = qData || {};
  const qTitleHtml = Object.prototype.hasOwnProperty.call(data, "title") ? data.title : "N/A";
  const qOptionsRaw = Array.isArray(data.choiceitemModels) && data.choiceitemModels.length
    ? data.choiceitemModels
    : [];
  const answers = cleanAnswers(answerData);
  const questionType = inferPlatformQuestionType(data, answerData);

  const questionStem =
    questionType === "填空题" ? buildFillStem(qTitleHtml, answers) : getCleanTextFromHtml(qTitleHtml);

  const entry = {
    题型: questionType,
    题干: questionStem,
    解析: "",
    课程名称: courseName,
    章节名称: chapterTitle,
    单元名称: unitTitle,
    题目ID: data.questionid == null ? null : data.questionid,
    ParentID: parentId == null ? null : parentId,
    原始题型码: data.type == null ? null : data.type,
    原始题干HTML: qTitleHtml == null ? null : qTitleHtml,
    原始选项HTML: qOptionsRaw.map((opt) => (opt && opt.title !== undefined ? opt.title : "")),
    原始答案数据: answerData == null ? null : answerData,
  };

  if (questionType === "选择题") {
    entry["选项"] = qOptionsRaw.map((opt) => getCleanTextFromHtml(opt && opt.title != null ? String(opt.title) : ""));
    entry["答案"] = [...new Set(answers)].sort().join("");
  } else if (questionType === "判断题") {
    entry["答案"] = normalizeTrueFalseAnswer(answers);
  } else if (questionType === "问答题") {
    entry["答案"] = answers.join("\n");
  } else if (questionType === "未知题型") {
    entry["答案"] = "未知题型答案: " + answers.join(" | ");
  }

  return entry;
}

/** 生成「刷题 JSON」中的一条记录；未知题型返回 null（不进入刷题库）。 */
export function toQuestionBankEntry(entry) {
  const qtype = entry.题型;
  if (qtype === "选择题") {
    return {
      题型: "选择题",
      题干: entry.题干 || "",
      选项: entry.选项 || [],
      答案: entry.答案 || "",
      解析: entry.解析 || "",
    };
  }
  if (qtype === "判断题") {
    return {
      题型: "判断题",
      题干: entry.题干 || "",
      答案: entry.答案 || "",
      解析: entry.解析 || "",
    };
  }
  if (qtype === "填空题") {
    return {
      题型: "填空题",
      题干: entry.题干 || "",
      解析: entry.解析 || "",
    };
  }
  if (qtype === "问答题") {
    return {
      题型: "问答题",
      题干: entry.题干 || "",
      答案: entry.答案 || "",
      解析: entry.解析 || "",
    };
  }
  return null;
}