// 导出流程：与 Python 原版 exporter.py 对应，
// 生成「完整 JSON」和「刷题 JSON」两份数据，供面板展示与下载。

import { AuthError } from "./api.js";
import { buildCompleteEntry, sanitizeFilename, toQuestionBankEntry } from "./core.js";

const encoder = new TextEncoder();

function byteLength(text) {
  return encoder.encode(text).length;
}

/** 兼容两种结构的课程目录，转成 { coursename, chapters: [{ nodetitle, nodeid }] }。 */
export function normalizeDirectory(raw) {
  if (!raw || typeof raw !== "object") {
    return { chapters: [] };
  }
  if (Array.isArray(raw.items) && raw.coursename) {
    return {
      coursename: raw.coursename,
      chapters: raw.items.map((item) => ({
        nodetitle: item.title,
        nodeid: item.nodeId || item.nodeid || item.id,
      })),
    };
  }
  if (!Array.isArray(raw.chapters) && Array.isArray(raw.items)) {
    return {
      coursename: raw.coursename || raw.courseName || "",
      chapters: raw.items.map((item) => ({
        nodetitle: item.title,
        nodeid: item.nodeId || item.nodeid || item.id,
      })),
    };
  }
  return raw;
}

/** 兼容多种章节内容结构，统一成 wholepageItemDTOList 的形式。 */
export function normalizeChapterContent(raw) {
  if (!raw || typeof raw !== "object") {
    return [];
  }
  if (Array.isArray(raw.wholepageItemDTOList)) {
    return raw.wholepageItemDTOList;
  }
  if (Array.isArray(raw.items)) {
    return raw.items.map((item) => ({
      wholepageDTOList: (item.coursepages || []).map((page) => ({
        contentType: page.contentType,
        id: page.relationid || page.id,
        content: page.title,
        coursepageDTOList: page.children || page.coursepages || [],
      })),
    }));
  }
  if (Array.isArray(raw.coursepages)) {
    return raw.coursepages.map((page) => ({
      wholepageDTOList: [
        {
          contentType: page.contentType,
          id: page.relationid || page.id,
          content: page.title,
          coursepageDTOList: page.children || page.coursepages || [],
        },
      ],
    }));
  }
  return [];
}

/** 兼容 questionDTOList / questions / children 嵌套。 */
export function normalizeQuestions(coursepage) {
  if (!coursepage) {
    return [];
  }
  if (Array.isArray(coursepage.questionDTOList)) {
    return coursepage.questionDTOList;
  }
  if (Array.isArray(coursepage.questions)) {
    return coursepage.questions;
  }
  if (Array.isArray(coursepage.children)) {
    return coursepage.children.flatMap((child) => normalizeQuestions(child));
  }
  return [];
}

/**
 * 导出整门课程课件里的章节测试题。
 *
 * @param {import("./api.js").UlearningClient} client
 * @param {{ courseId: string, classId: string, onProgress?: (info: object) => void }} options
 * @returns {Promise<object>} 包含两份 JSON 文本与文件名等信息的导出结果
 */
export async function exportCourseQuestions(client, { courseId, classId, onProgress } = {}) {
  const emit = (info) => {
    if (typeof onProgress === "function") {
      try {
        onProgress(info);
      } catch (_err) {
        /* 进度回调出错不影响导出 */
      }
    }
  };

  emit({ phase: "directory" });

  let directoryData;
  try {
    directoryData = await client.getCourseDirectory(courseId, classId);
  } catch (err) {
    if (err instanceof AuthError) {
      throw err;
    }
    throw new Error("获取课程目录失败，请检查课程 ID、班级 ID 和登录状态。");
  }
  if (!directoryData) {
    throw new Error("获取课程目录失败，请检查课程 ID、班级 ID 和登录状态。");
  }

  const directory = normalizeDirectory(directoryData);
  const courseName = directory.coursename || `UnknownCourse_${courseId}`;
  const sanitized = sanitizeFilename(courseName);
  const chapters = Array.isArray(directory.chapters) ? directory.chapters : [];
  if (chapters.length === 0) {
    throw new Error("课程目录中没有找到章节。");
  }

  const outputFolder = `ulearning_courseware_exports/course_${courseId}_${sanitized}`;
  const completeEntries = [];
  const skippedChapters = [];
  const chapterCount = chapters.length;
  let totalQuestions = 0;

  for (let idx = 0; idx < chapters.length; idx += 1) {
    const chapter = chapters[idx] || {};
    const chapterTitle = chapter.nodetitle || `UnknownChapter_${idx + 1}`;
    const chapterNodeId = chapter.nodeid;
    if (!chapterNodeId) {
      skippedChapters.push({ title: chapterTitle, reason: "缺少 nodeid" });
      continue;
    }

    emit({ phase: "chapter", chapterIndex: idx + 1, chapterCount, chapterTitle, totalQuestions });

    let chapterContent = null;
    try {
      chapterContent = await client.getWholeChapterPageContent(chapterNodeId);
    } catch (err) {
      if (err instanceof AuthError) {
        throw err;
      }
      chapterContent = null;
    }
    if (!chapterContent) {
      skippedChapters.push({ title: chapterTitle, reason: "获取章节内容失败" });
      continue;
    }

    const itemList = normalizeChapterContent(chapterContent);
    for (const itemDto of itemList) {
      const wholepageList = (itemDto && itemDto.wholepageDTOList) || [];
      for (const wholepageDto of wholepageList) {
        if (!wholepageDto || wholepageDto.contentType !== 7) {
          continue;
        }
        const parentId = wholepageDto.id;
        const unitTitle = wholepageDto.content || `UnknownUnit_${parentId}`;
        const coursepages = wholepageDto.coursepageDTOList || [];

        for (const coursepage of coursepages) {
          const questions = normalizeQuestions(coursepage);
          for (const qData of questions) {
            const questionId = qData ? qData.questionid : undefined;
            let answerData = null;
            try {
              answerData = await client.getQuestionAnswer(questionId, parentId);
            } catch (err) {
              if (err instanceof AuthError) {
                throw err;
              }
              answerData = null;
            }
            totalQuestions += 1;
            completeEntries.push(
              buildCompleteEntry({
                courseName,
                chapterTitle,
                unitTitle,
                parentId,
                qData,
                answerData,
              })
            );
            emit({
              phase: "question",
              chapterIndex: idx + 1,
              chapterCount,
              chapterTitle,
              totalQuestions,
              questionId,
            });
          }
        }
      }
    }
  }

  emit({ phase: "writing", totalQuestions });

  const questionBankEntries = [];
  for (const entry of completeEntries) {
    const bankEntry = toQuestionBankEntry(entry);
    if (bankEntry !== null) {
      questionBankEntries.push(bankEntry);
    }
  }

  const completeText = JSON.stringify(completeEntries, null, 2);
  const shuatiText = JSON.stringify(questionBankEntries, null, 2);
  const fileNameComplete = `${sanitized}_questions_complete.json`;
  const fileNameShuati = `${sanitized}_questions_shuati.json`;

  return {
    courseId,
    classId,
    baseUrl: client.baseUrl,
    courseName,
    sanitizedCourseName: sanitized,
    outputFolder,
    fileNameComplete,
    fileNameShuati,
    completeText,
    shuatiText,
    completeBytes: byteLength(completeText),
    shuatiBytes: byteLength(shuatiText),
    questionCount: questionBankEntries.length,
    totalQuestions: completeEntries.length,
    skippedChapters,
  };
}