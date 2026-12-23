/**
 * 名牌產生器 — 範本與形狀裝飾目錄 GitHub 發布代理（Google Apps Script）
 *
 * 【安全設計】
 * - GitHub Fine-grained PAT 僅存在 GAS「指令碼屬性（GITHUB_TOKEN）」，不進入前端與程式碼。
 * - 鎖死只允許寫入本專案單一檔案 public/catalog.json，且會驗證結構與大小上限（2MB）。
 *
 * 【一次性 3 步驟部署】
 * 1. 前往 GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token：
 *    - Repository access：Only select repositories → 選取 hsnu125739/badger_generator
 *    - Permissions → Repository permissions → Contents：Read and write
 * 2. 開啟 https://script.google.com 新增專案，貼上本檔全部程式碼：
 *    - 左側「專案設定」→「指令碼屬性」→ 新增屬性：
 *      屬性：GITHUB_TOKEN   值：步驟 1 產生的 Token
 * 3. 右上角「部署」→「新增部署作業」→ 類型選「網頁應用程式」：
 *    - 執行身分：我
 *    - 誰可以存取：所有人
 *    - 部署完成後複製「網頁應用程式網址」，填入 src/utils/catalog.ts 的 CATALOG_PUBLISH_URL（或貼入管理模式設定）。
 */

var GITHUB_OWNER = 'hsnu125739';
var GITHUB_REPO = 'badger_generator';
var GITHUB_BRANCH = 'main';
var TARGET_PATH = 'public/catalog.json';
var IMAGE_INDEX_PATH = 'public/images/index.json';
var IMAGE_DIR_PREFIX = 'public/images/';
var MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
var MAX_IMAGE_BYTES = 1 * 1024 * 1024; // 單張常用圖片上限 1 MB
var SAFE_IMAGE_FILE_RE = /^[a-z0-9][a-z0-9_-]{0,60}\.(png|jpe?g|webp|gif|svg)$/i;
var TPL_IMAGE_FILE_RE = /^tpl-[a-f0-9]{16}\.(png|jpe?g|webp|gif|svg)$/i;
var ALLOWED_IMAGE_EXT_RE = /^(png|jpg|jpeg|webp|gif|svg)$/i;
var DATA_IMAGE_URL_RE = /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,([A-Za-z0-9+/=\s]+)$/i;

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPositiveFiniteNumber(value) {
  return typeof value === 'number' && isFinite(value) && value > 0;
}

function validateTemplateItem(tpl, pathLabel) {
  if (!tpl || typeof tpl !== 'object') {
    return pathLabel + ' 必須為物件';
  }
  if (!isNonEmptyString(tpl.id) || !isNonEmptyString(tpl.label)) {
    return pathLabel + ' 缺少非空 id 或 label';
  }
  var cfg = tpl.badgeConfig;
  if (
    !cfg ||
    typeof cfg !== 'object' ||
    !isPositiveFiniteNumber(cfg.width) ||
    !isPositiveFiniteNumber(cfg.height) ||
    !Array.isArray(cfg.elements)
  ) {
    return pathLabel + '.badgeConfig 必須含正數 width、height 與 elements 陣列';
  }
  return null;
}

function validateDecoItem(deco, pathLabel) {
  if (!deco || typeof deco !== 'object') {
    return pathLabel + ' 必須為物件';
  }
  if (!isNonEmptyString(deco.id) || !isNonEmptyString(deco.label)) {
    return pathLabel + ' 缺少非空 id 或 label';
  }
  if (
    !isPositiveFiniteNumber(deco.baseWidth) ||
    !isPositiveFiniteNumber(deco.baseHeight) ||
    !Array.isArray(deco.elements)
  ) {
    return pathLabel + ' 必須含正數 baseWidth、baseHeight 與 elements 陣列';
  }
  return null;
}

function validateCatalogStructure(data) {
  if (!data || typeof data !== 'object' || data.version !== 1) {
    return 'JSON 結構無效（必須含 version:1、templates、shapeDecos）';
  }
  if (!Array.isArray(data.templates) || !Array.isArray(data.shapeDecos)) {
    return 'JSON 結構無效（必須含 version:1、templates、shapeDecos）';
  }
  for (var i = 0; i < data.templates.length; i++) {
    var tplErr = validateTemplateItem(data.templates[i], 'templates[' + i + ']');
    if (tplErr) return tplErr;
  }
  for (var j = 0; j < data.shapeDecos.length; j++) {
    var decoErr = validateDecoItem(data.shapeDecos[j], 'shapeDecos[' + j + ']');
    if (decoErr) return decoErr;
  }
  return null;
}

function validateStringArray(arr, fieldName) {
  if (!Array.isArray(arr)) return fieldName + ' 必須為陣列';
  for (var i = 0; i < arr.length; i++) {
    if (!isNonEmptyString(arr[i])) return fieldName + '[' + i + '] 必須為非空字串';
  }
  return null;
}

function validatePatchPayload(patch) {
  if (!patch || typeof patch !== 'object') {
    return 'patch 必須為物件';
  }
  if (
    !Array.isArray(patch.addTemplates) ||
    !Array.isArray(patch.updateTemplates) ||
    !Array.isArray(patch.addDecos) ||
    !Array.isArray(patch.updateDecos)
  ) {
    return 'patch 缺少必要的模板或裝飾變更陣列';
  }
  var err =
    validateStringArray(patch.deleteTemplateIds, 'patch.deleteTemplateIds') ||
    validateStringArray(patch.deleteDecoIds, 'patch.deleteDecoIds');
  if (err) return err;
  if (patch.templateOrder !== undefined) {
    err = validateStringArray(patch.templateOrder, 'patch.templateOrder');
    if (err) return err;
  }
  if (patch.decoOrder !== undefined) {
    err = validateStringArray(patch.decoOrder, 'patch.decoOrder');
    if (err) return err;
  }
  for (var i = 0; i < patch.addTemplates.length; i++) {
    err = validateTemplateItem(patch.addTemplates[i], 'patch.addTemplates[' + i + ']');
    if (err) return err;
  }
  for (var j = 0; j < patch.updateTemplates.length; j++) {
    err = validateTemplateItem(patch.updateTemplates[j], 'patch.updateTemplates[' + j + ']');
    if (err) return err;
  }
  for (var k = 0; k < patch.addDecos.length; k++) {
    err = validateDecoItem(patch.addDecos[k], 'patch.addDecos[' + k + ']');
    if (err) return err;
  }
  for (var m = 0; m < patch.updateDecos.length; m++) {
    err = validateDecoItem(patch.updateDecos[m], 'patch.updateDecos[' + m + ']');
    if (err) return err;
  }
  return null;
}

function applyListPatchOnServer(remoteList, addItems, updateItems, deleteIds, order, recreatedLabels) {
  var deleteMap = {};
  for (var d = 0; d < deleteIds.length; d++) {
    deleteMap[deleteIds[d]] = true;
  }
  var next = [];
  for (var i = 0; i < remoteList.length; i++) {
    if (!deleteMap[remoteList[i].id]) {
      next.push(remoteList[i]);
    }
  }
  // 規則 1（保留編輯）：遠端已被刪除時重新建立並記錄名稱
  for (var u = 0; u < updateItems.length; u++) {
    var upd = updateItems[u];
    var foundIdx = -1;
    for (var j = 0; j < next.length; j++) {
      if (next[j].id === upd.id) {
        foundIdx = j;
        break;
      }
    }
    if (foundIdx >= 0) {
      next[foundIdx] = upd;
    } else {
      next.push(upd);
      recreatedLabels.push(upd.label);
    }
  }
  for (var a = 0; a < addItems.length; a++) {
    var addItem = addItems[a];
    var existIdx = -1;
    for (var n = 0; n < next.length; n++) {
      if (next[n].id === addItem.id) {
        existIdx = n;
        break;
      }
    }
    if (existIdx >= 0) {
      next[existIdx] = addItem;
    } else {
      next.push(addItem);
    }
  }
  if (Array.isArray(order) && order.length > 0) {
    var byId = {};
    for (var b = 0; b < next.length; b++) {
      byId[next[b].id] = next[b];
    }
    var ordered = [];
    var seen = {};
    for (var o = 0; o < order.length; o++) {
      var oid = order[o];
      if (Object.prototype.hasOwnProperty.call(byId, oid) && !seen[oid]) {
        ordered.push(byId[oid]);
        seen[oid] = true;
      }
    }
    // 遠端新增而未出現在 order 中的項目自動附在後方，絕不遺失
    for (var r = 0; r < next.length; r++) {
      if (!seen[next[r].id]) {
        ordered.push(next[r]);
      }
    }
    next = ordered;
  }
  return next;
}

function applyCatalogPatchOnServer(remote, patch) {
  var recreatedLabels = [];
  var templates = applyListPatchOnServer(
    remote.templates || [],
    patch.addTemplates,
    patch.updateTemplates,
    patch.deleteTemplateIds,
    patch.templateOrder,
    recreatedLabels,
  );
  var shapeDecos = applyListPatchOnServer(
    remote.shapeDecos || [],
    patch.addDecos,
    patch.updateDecos,
    patch.deleteDecoIds,
    patch.decoOrder,
    recreatedLabels,
  );
  return {
    catalog: {
      version: 1,
      templates: templates,
      shapeDecos: shapeDecos,
    },
    recreatedLabels: recreatedLabels,
  };
}

function buildGithubHeaders(token) {
  return {
    Authorization: 'Bearer ' + token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function buildContentsUrl(filePath) {
  return (
    'https://api.github.com/repos/' +
    GITHUB_OWNER +
    '/' +
    GITHUB_REPO +
    '/contents/' +
    (filePath || TARGET_PATH)
  );
}

function decodeGithubBase64Utf8(content) {
  var normalized = String(content).replace(/\s+/g, '');
  var bytes = Utilities.base64Decode(normalized);
  return Utilities.newBlob(bytes).getDataAsString('UTF-8');
}

function fetchRemoteFileMeta(filePath, headers, needContent) {
  var targetPath = filePath || TARGET_PATH;
  var apiUrl = buildContentsUrl(targetPath);
  var getRes = UrlFetchApp.fetch(apiUrl + '?ref=' + GITHUB_BRANCH, {
    method: 'get',
    headers: headers,
    muteHttpExceptions: true,
  });
  var getCode = getRes.getResponseCode();
  var getBody = safeParseJson(getRes.getContentText());

  if (getCode === 200) {
    if (!getBody || !getBody.sha) {
      return { ok: false, error: '無法取得現有 ' + targetPath + ' 的 sha（回應格式異常）' };
    }
    if (!needContent) {
      return { ok: true, sha: getBody.sha, text: null };
    }
    if (typeof getBody.content !== 'string') {
      return { ok: false, error: '無法取得現有 ' + targetPath + ' 的內容（回應格式異常）' };
    }
    return { ok: true, sha: getBody.sha, text: decodeGithubBase64Utf8(getBody.content) };
  }

  if (getCode === 404) {
    return { ok: true, sha: null, text: null };
  }

  if (getCode === 403 && isTooLargeError(getBody)) {
    var slashIdx = targetPath.lastIndexOf('/');
    var parentDir = slashIdx >= 0 ? targetPath.slice(0, slashIdx) : '';
    var dirUrl =
      'https://api.github.com/repos/' +
      GITHUB_OWNER +
      '/' +
      GITHUB_REPO +
      '/contents' +
      (parentDir ? '/' + parentDir : '') +
      '?ref=' +
      GITHUB_BRANCH;
    var dirRes = UrlFetchApp.fetch(dirUrl, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true,
    });
    var dirCode = dirRes.getResponseCode();
    var dirBody = safeParseJson(dirRes.getContentText());
    if (dirCode !== 200 || !Array.isArray(dirBody)) {
      return {
        ok: false,
        error:
          'GitHub 目錄列舉失敗 (' +
          dirCode +
          ')：' +
          (dirBody && dirBody.message ? dirBody.message : '無法取得超過 1MB 檔案的 sha'),
      };
    }
    var sha = null;
    for (var i = 0; i < dirBody.length; i++) {
      if (dirBody[i] && dirBody[i].path === targetPath && dirBody[i].sha) {
        sha = dirBody[i].sha;
        break;
      }
    }
    if (!sha) {
      return { ok: false, error: '父目錄中找不到 ' + targetPath + ' 的 sha' };
    }
    if (!needContent) {
      return { ok: true, sha: sha, text: null };
    }
    var blobUrl =
      'https://api.github.com/repos/' +
      GITHUB_OWNER +
      '/' +
      GITHUB_REPO +
      '/git/blobs/' +
      sha;
    var blobRes = UrlFetchApp.fetch(blobUrl, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true,
    });
    var blobCode = blobRes.getResponseCode();
    var blobBody = safeParseJson(blobRes.getContentText());
    if (blobCode !== 200 || !blobBody || typeof blobBody.content !== 'string') {
      return {
        ok: false,
        error:
          '讀取大型 ' +
          targetPath +
          ' blob 失敗 (' +
          blobCode +
          ')：' +
          (blobBody && blobBody.message ? blobBody.message : '伺服器回應格式異常'),
      };
    }
    return { ok: true, sha: sha, text: decodeGithubBase64Utf8(blobBody.content) };
  }

  return {
    ok: false,
    error:
      '讀取線上 ' +
      targetPath +
      ' 失敗 (' +
      getCode +
      ')：' +
      (getBody && getBody.message ? getBody.message : '伺服器回應非 JSON'),
  };
}

function fetchRemoteCatalogMeta(apiUrl, headers, needContent) {
  return fetchRemoteFileMeta(TARGET_PATH, headers, needContent);
}

function parseImageLibraryServer(text) {
  if (!text) return { version: 1, images: [], backgrounds: [] };
  var parsed = safeParseJson(text);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.images)) {
    return null;
  }
  return {
    version: 1,
    images: parsed.images,
    backgrounds: Array.isArray(parsed.backgrounds) ? parsed.backgrounds : [],
  };
}

function putJsonFile(filePath, headers, obj, sha, message) {
  var jsonStr = JSON.stringify(obj, null, 2) + '\n';
  var bytes = Utilities.newBlob(jsonStr, 'application/json').getBytes();
  var payload = {
    message: message,
    branch: GITHUB_BRANCH,
    content: Utilities.base64Encode(bytes),
  };
  if (sha) payload.sha = sha;
  var res = UrlFetchApp.fetch(buildContentsUrl(filePath), {
    method: 'put',
    contentType: 'application/json',
    headers: headers,
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  return { code: res.getResponseCode(), body: safeParseJson(res.getContentText()) };
}

function handleImageLibraryPost(parsed, token) {
  var mode = parsed.mode;
  var bucket = parsed.bucket === 'backgrounds' ? 'backgrounds' : 'images';
  var isBg = bucket === 'backgrounds';
  var maxBytes = isBg ? MAX_PAYLOAD_BYTES : MAX_IMAGE_BYTES;
  var maxLabel = isBg ? '2MB' : '1MB';
  var kindLabel = isBg ? '內建背景圖片' : '常用圖片';
  var cleanBase64 = null;
  var normExt = null;

  // 在取得鎖之前先完成所有參數與檔案大小檢查
  if (mode === 'image-upload') {
    if (!isNonEmptyString(parsed.label)) {
      return jsonResponse({ ok: false, error: '圖片名稱不可為空' });
    }
    if (typeof parsed.ext !== 'string' || !ALLOWED_IMAGE_EXT_RE.test(parsed.ext.trim())) {
      return jsonResponse({ ok: false, error: '不支援的圖片副檔名（僅支援 png/jpg/webp/gif/svg）' });
    }
    if (!isPositiveFiniteNumber(parsed.width) || !isPositiveFiniteNumber(parsed.height)) {
      return jsonResponse({ ok: false, error: '圖片寬高必須為正數' });
    }
    if (typeof parsed.base64 !== 'string' || !parsed.base64.trim()) {
      return jsonResponse({ ok: false, error: '缺少圖片內容' });
    }
    cleanBase64 = parsed.base64.replace(/\s+/g, '');
    var decodedBytes;
    try {
      decodedBytes = Utilities.base64Decode(cleanBase64);
    } catch (decErr) {
      return jsonResponse({ ok: false, error: '圖片 Base64 編碼無效' });
    }
    if (!decodedBytes || decodedBytes.length === 0) {
      return jsonResponse({ ok: false, error: '圖片內容為空' });
    }
    if (decodedBytes.length > maxBytes) {
      return jsonResponse({
        ok: false,
        error:
          '圖片超過 ' +
          maxLabel +
          ' 大小上限（約 ' +
          (decodedBytes.length / (1024 * 1024)).toFixed(2) +
          ' MB）',
      });
    }
    normExt = parsed.ext.trim().toLowerCase();
    if (normExt === 'jpeg') normExt = 'jpg';
  } else if (mode === 'image-rename') {
    if (!isNonEmptyString(parsed.id) || !isNonEmptyString(parsed.label)) {
      return jsonResponse({ ok: false, error: '缺少圖片 id 或新名稱' });
    }
  } else if (mode === 'image-reorder') {
    var orderErr = validateStringArray(parsed.order, 'order');
    if (orderErr) return jsonResponse({ ok: false, error: orderErr });
  } else if (mode === 'image-delete') {
    if (!isNonEmptyString(parsed.id)) {
      return jsonResponse({ ok: false, error: '缺少要刪除的圖片 id' });
    }
  }

  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    try {
      lock.waitLock(15000);
      locked = true;
    } catch (lockErr) {
      return jsonResponse({ ok: false, error: '目前有其他更新作業進行中，請稍後再試' });
    }

    var headers = buildGithubHeaders(token);

    if (mode === 'image-upload') {
      var rawId = String(Utilities.getUuid()).replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 12);
      var id = (isBg ? 'bg-' : 'img-') + rawId;
      var file = id + '.' + normExt;
      if (!SAFE_IMAGE_FILE_RE.test(file)) {
        return jsonResponse({ ok: false, error: '產生的圖片檔名無效' });
      }
      // 1. 先寫入獨立圖檔 public/images/<file>
      var imgPutRes = UrlFetchApp.fetch(buildContentsUrl(IMAGE_DIR_PREFIX + file), {
        method: 'put',
        contentType: 'application/json',
        headers: headers,
        payload: JSON.stringify({
          message: '新增' + kindLabel + ' ' + file,
          branch: GITHUB_BRANCH,
          content: cleanBase64,
        }),
        muteHttpExceptions: true,
      });
      var imgCode = imgPutRes.getResponseCode();
      var imgBody = safeParseJson(imgPutRes.getContentText());
      if (imgCode !== 200 && imgCode !== 201) {
        return jsonResponse({
          ok: false,
          error:
            '上傳圖片至 GitHub 失敗 (' +
            imgCode +
            ')：' +
            (imgBody && imgBody.message ? imgBody.message : '未知錯誤'),
        });
      }

      // 2. 寫入 public/images/index.json（遇 409 重試一次）
      var newItem = {
        id: id,
        label: parsed.label.trim(),
        file: file,
        width: Math.round(parsed.width),
        height: Math.round(parsed.height),
      };
      for (var attempt = 0; attempt < 2; attempt++) {
        var idxMeta = fetchRemoteFileMeta(IMAGE_INDEX_PATH, headers, true);
        if (!idxMeta.ok) return jsonResponse({ ok: false, error: idxMeta.error });
        var lib = idxMeta.sha
          ? parseImageLibraryServer(idxMeta.text)
          : { version: 1, images: [], backgrounds: [] };
        if (!lib) return jsonResponse({ ok: false, error: '線上圖片庫索引結構異常' });
        lib[bucket].push(newItem);
        var putIdx = putJsonFile(
          IMAGE_INDEX_PATH,
          headers,
          lib,
          idxMeta.sha,
          '更新圖片庫索引（新增' + kindLabel + ' ' + newItem.label + '）',
        );
        if (putIdx.code === 409 && attempt === 0) continue;
        if (putIdx.code !== 200 && putIdx.code !== 201) {
          return jsonResponse({
            ok: false,
            error:
              '更新圖片庫索引失敗 (' +
              putIdx.code +
              ')：' +
              (putIdx.body && putIdx.body.message ? putIdx.body.message : '未知錯誤'),
          });
        }
        return jsonResponse({ ok: true, item: newItem, library: lib });
      }
      return jsonResponse({ ok: false, error: '更新圖片庫索引發生衝突，請稍後再試' });
    }

    if (mode === 'image-rename' || mode === 'image-reorder' || mode === 'image-delete') {
      for (var rAttempt = 0; rAttempt < 2; rAttempt++) {
        var curMeta = fetchRemoteFileMeta(IMAGE_INDEX_PATH, headers, true);
        if (!curMeta.ok) return jsonResponse({ ok: false, error: curMeta.error });
        var curLib = curMeta.sha
          ? parseImageLibraryServer(curMeta.text)
          : { version: 1, images: [], backgrounds: [] };
        if (!curLib) return jsonResponse({ ok: false, error: '線上圖片庫索引結構異常' });

        var list = curLib[bucket];
        var removedFile = null;
        var commitMsg = '更新圖片庫索引';

        if (mode === 'image-rename') {
          var targetId = parsed.id.trim();
          var found = false;
          for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].id === targetId) {
              list[i].label = parsed.label.trim();
              found = true;
              break;
            }
          }
          if (!found) return jsonResponse({ ok: false, error: '找不到指定的圖片項目' });
          commitMsg = '更名' + kindLabel + '為 ' + parsed.label.trim();
        } else if (mode === 'image-reorder') {
          var byId = {};
          for (var b = 0; b < list.length; b++) {
            byId[list[b].id] = list[b];
          }
          var ordered = [];
          var seen = {};
          for (var o = 0; o < parsed.order.length; o++) {
            var oid = parsed.order[o];
            if (Object.prototype.hasOwnProperty.call(byId, oid) && !seen[oid]) {
              ordered.push(byId[oid]);
              seen[oid] = true;
            }
          }
          for (var k = 0; k < list.length; k++) {
            if (!seen[list[k].id]) ordered.push(list[k]);
          }
          curLib[bucket] = ordered;
          commitMsg = '調整' + kindLabel + '順序';
        } else if (mode === 'image-delete') {
          var delId = parsed.id.trim();
          var remaining = [];
          for (var d = 0; d < list.length; d++) {
            if (list[d] && list[d].id === delId) {
              removedFile = list[d].file;
            } else {
              remaining.push(list[d]);
            }
          }
          if (!removedFile) {
            return jsonResponse({ ok: true, library: curLib });
          }
          curLib[bucket] = remaining;
          commitMsg = '刪除' + kindLabel + ' ' + removedFile;
        }

        var writeRes = putJsonFile(IMAGE_INDEX_PATH, headers, curLib, curMeta.sha, commitMsg);
        if (writeRes.code === 409 && rAttempt === 0) continue;
        if (writeRes.code !== 200 && writeRes.code !== 201) {
          return jsonResponse({
            ok: false,
            error:
              '更新圖片庫索引失敗 (' +
              writeRes.code +
              ')：' +
              (writeRes.body && writeRes.body.message ? writeRes.body.message : '未知錯誤'),
          });
        }

        // 刪除索引後再清理對應靜態檔（僅限白名單檔名，404 視為已刪）
        if (removedFile && SAFE_IMAGE_FILE_RE.test(removedFile)) {
          var imgPath = IMAGE_DIR_PREFIX + removedFile;
          var fileMeta = fetchRemoteFileMeta(imgPath, headers, false);
          if (fileMeta.ok && fileMeta.sha) {
            UrlFetchApp.fetch(buildContentsUrl(imgPath), {
              method: 'delete',
              contentType: 'application/json',
              headers: headers,
              payload: JSON.stringify({
                message: '移除已刪除的' + kindLabel + '檔 ' + removedFile,
                branch: GITHUB_BRANCH,
                sha: fileMeta.sha,
              }),
              muteHttpExceptions: true,
            });
          }
        }

        return jsonResponse({ ok: true, library: curLib });
      }
      return jsonResponse({ ok: false, error: '更新圖片庫索引發生衝突，請稍後再試' });
    }

    return jsonResponse({ ok: false, error: '不支援的圖片庫操作模式' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    if (locked) lock.releaseLock();
  }
}

function doGet(e) {
  try {
    var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
    if (!token) {
      return jsonResponse({ ok: false, error: 'GAS 尚未設定指令碼屬性 GITHUB_TOKEN' });
    }
    var target = e && e.parameter && e.parameter.target ? String(e.parameter.target) : 'catalog';
    var headers = buildGithubHeaders(token);

    if (target === 'images') {
      var imgMeta = fetchRemoteFileMeta(IMAGE_INDEX_PATH, headers, true);
      if (!imgMeta.ok) {
        return jsonResponse({ ok: false, error: imgMeta.error });
      }
      if (imgMeta.sha === null) {
        return jsonResponse({
          ok: true,
          sha: null,
          library: { version: 1, images: [], backgrounds: [] },
        });
      }
      var parsedLib = parseImageLibraryServer(imgMeta.text);
      if (!parsedLib) {
        return jsonResponse({ ok: false, error: '線上 images/index.json 內容無法解析為圖片庫 JSON' });
      }
      return jsonResponse({ ok: true, sha: imgMeta.sha, library: parsedLib });
    }

    var meta = fetchRemoteFileMeta(TARGET_PATH, headers, true);
    if (!meta.ok) {
      return jsonResponse({ ok: false, error: meta.error });
    }
    if (meta.sha === null) {
      return jsonResponse({ ok: true, sha: null, catalog: null });
    }
    var parsed = safeParseJson(meta.text);
    if (!parsed) {
      return jsonResponse({ ok: false, error: '線上 catalog.json 內容無法解析為 JSON' });
    }
    return jsonResponse({ ok: true, sha: meta.sha, catalog: parsed });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function safeParseJson(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

function isTooLargeError(body) {
  if (!body) return false;
  if (Array.isArray(body.errors)) {
    for (var i = 0; i < body.errors.length; i++) {
      if (body.errors[i] && body.errors[i].code === 'too_large') return true;
    }
  }
  return typeof body.message === 'string' && body.message.toLowerCase().indexOf('too large') !== -1;
}

function bytesToHex(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var v = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += (v < 16 ? '0' : '') + v.toString(16);
  }
  return out;
}

function parseDataImageForTemplate(url) {
  if (typeof url !== 'string') return null;
  var m = url.match(DATA_IMAGE_URL_RE);
  if (!m) return null;
  var rawSub = m[1].toLowerCase();
  var ext = rawSub === 'jpeg' ? 'jpg' : rawSub === 'svg+xml' ? 'svg' : rawSub;
  var cleanBase64 = m[2].replace(/\s+/g, '');
  var decoded;
  try {
    decoded = Utilities.base64Decode(cleanBase64);
  } catch (err) {
    return { error: '模板內嵌圖片 Base64 編碼無效' };
  }
  if (!decoded || decoded.length === 0) return null;
  if (decoded.length > MAX_PAYLOAD_BYTES) {
    return {
      error:
        '模板單張圖片超過 2MB 上限（約 ' +
        (decoded.length / (1024 * 1024)).toFixed(2) +
        ' MB）',
    };
  }
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, decoded);
  var hash16 = bytesToHex(digest).slice(0, 16);
  return {
    file: 'tpl-' + hash16 + '.' + ext,
    base64: cleanBase64,
  };
}

/** 將模板內的非 bgPattern data:image/... 轉為內容雜湊 ./images/tpl-<hash>.<ext>，回傳待寫檔清冊 */
function extractTemplateImages(templates, filesToUpload) {
  var rewritten = [];
  for (var i = 0; i < templates.length; i++) {
    var tpl = JSON.parse(JSON.stringify(templates[i]));
    var cfg = tpl.badgeConfig;
    if (cfg && !cfg.bgPattern && typeof cfg.backgroundImage === 'string') {
      var bgParsed = parseDataImageForTemplate(cfg.backgroundImage);
      if (bgParsed && bgParsed.error) return { error: bgParsed.error };
      if (bgParsed) {
        filesToUpload[bgParsed.file] = bgParsed.base64;
        cfg.backgroundImage = './images/' + bgParsed.file;
      }
    }
    if (cfg && Array.isArray(cfg.elements)) {
      for (var j = 0; j < cfg.elements.length; j++) {
        var el = cfg.elements[j];
        if (el && el.type === 'image' && typeof el.imageUrl === 'string') {
          var elParsed = parseDataImageForTemplate(el.imageUrl);
          if (elParsed && elParsed.error) return { error: elParsed.error };
          if (elParsed) {
            filesToUpload[elParsed.file] = elParsed.base64;
            el.imageUrl = './images/' + elParsed.file;
          }
        }
      }
    }
    rewritten.push(tpl);
  }
  return { templates: rewritten };
}

/** 收集模板陣列中所引用的所有 tpl-<hash>.<ext> 檔名（僅掃描自動拆離圖檔，絕不動常用圖庫 img-*） */
function collectTplImageFiles(templates) {
  var map = {};
  if (!Array.isArray(templates)) return map;
  var record = function (url) {
    if (typeof url !== 'string' || url.indexOf('./images/') !== 0) return;
    var file = url.slice('./images/'.length);
    if (TPL_IMAGE_FILE_RE.test(file)) {
      map[file] = true;
    }
  };
  for (var i = 0; i < templates.length; i++) {
    var cfg = templates[i] && templates[i].badgeConfig;
    if (!cfg) continue;
    record(cfg.backgroundImage);
    if (Array.isArray(cfg.elements)) {
      for (var j = 0; j < cfg.elements.length; j++) {
        if (cfg.elements[j] && cfg.elements[j].type === 'image') {
          record(cfg.elements[j].imageUrl);
        }
      }
    }
  }
  return map;
}

function uploadExtractedTemplateFiles(filesToUpload, headers) {
  var keys = Object.keys(filesToUpload);
  for (var i = 0; i < keys.length; i++) {
    var file = keys[i];
    if (!TPL_IMAGE_FILE_RE.test(file)) continue;
    var filePath = IMAGE_DIR_PREFIX + file;
    // 內容雜湊去重：若 GitHub 上已存在相同雜湊圖檔則略過 PUT
    var existing = fetchRemoteFileMeta(filePath, headers, false);
    if (!existing.ok) return existing.error;
    if (existing.sha) continue;
    var putRes = UrlFetchApp.fetch(buildContentsUrl(filePath), {
      method: 'put',
      contentType: 'application/json',
      headers: headers,
      payload: JSON.stringify({
        message: '新增模板拆離圖片 ' + file,
        branch: GITHUB_BRANCH,
        content: filesToUpload[file],
      }),
      muteHttpExceptions: true,
    });
    var code = putRes.getResponseCode();
    if (code !== 200 && code !== 201 && code !== 422) {
      var body = safeParseJson(putRes.getContentText());
      return (
        '上傳模板圖片 ' +
        file +
        ' 失敗 (' +
        code +
        ')：' +
        (body && body.message ? body.message : '未知錯誤')
      );
    }
  }
  return null;
}

function cleanupUnusedTplImageFiles(prevFiles, nextFiles, headers) {
  var prevKeys = Object.keys(prevFiles);
  for (var i = 0; i < prevKeys.length; i++) {
    var file = prevKeys[i];
    if (Object.prototype.hasOwnProperty.call(nextFiles, file)) continue;
    if (!TPL_IMAGE_FILE_RE.test(file)) continue;
    try {
      var filePath = IMAGE_DIR_PREFIX + file;
      var meta = fetchRemoteFileMeta(filePath, headers, false);
      if (meta.ok && meta.sha) {
        UrlFetchApp.fetch(buildContentsUrl(filePath), {
          method: 'delete',
          contentType: 'application/json',
          headers: headers,
          payload: JSON.stringify({
            message: '清理已無模板引用之圖片 ' + file,
            branch: GITHUB_BRANCH,
            sha: meta.sha,
          }),
          muteHttpExceptions: true,
        });
      }
    } catch (gcErr) {
      // 垃圾回收失敗不影響已完成的目錄發布
    }
  }
}

function encodeCatalogAndCheckSize(catalogObj) {
  var cleanJson = JSON.stringify(
    {
      version: 1,
      templates: catalogObj.templates,
      shapeDecos: catalogObj.shapeDecos,
    },
    null,
    2,
  );
  var cleanBytes = Utilities.newBlob(cleanJson, 'application/json', 'catalog.json').getBytes();
  if (cleanBytes.length > MAX_PAYLOAD_BYTES) {
    return {
      ok: false,
      error:
        '內容超過 2MB 大小上限（UTF-8 約 ' +
        (cleanBytes.length / (1024 * 1024)).toFixed(2) +
        ' MB）',
    };
  }
  return {
    ok: true,
    encodedContent: Utilities.base64Encode(cleanBytes),
  };
}

function doPost(e) {
  // 在取得鎖之前先完成參數與結構驗證，縮短鎖持有時間
  var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) {
    return jsonResponse({ ok: false, error: 'GAS 尚未設定指令碼屬性 GITHUB_TOKEN' });
  }
  var raw = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
  if (!raw) {
    return jsonResponse({ ok: false, error: '內容為空' });
  }

  var parsed = safeParseJson(raw);
  if (!parsed || typeof parsed !== 'object') {
    return jsonResponse({ ok: false, error: 'JSON 內容無法解析' });
  }

  // 常用圖片庫操作（public/images/* 與 public/images/index.json）
  if (
    parsed.mode === 'image-upload' ||
    parsed.mode === 'image-rename' ||
    parsed.mode === 'image-reorder' ||
    parsed.mode === 'image-delete'
  ) {
    return handleImageLibraryPost(parsed, token);
  }

  var isPatchMode = parsed.mode === 'patch';
  var replaceCatalog = null;
  var replaceEncoded = null;
  var effectivePatch = null;
  var filesToUpload = {};

  if (isPatchMode) {
    var patchErr = validatePatchPayload(parsed.patch);
    if (patchErr) {
      return jsonResponse({ ok: false, error: patchErr });
    }
    var addExtracted = extractTemplateImages(parsed.patch.addTemplates, filesToUpload);
    if (addExtracted.error) {
      return jsonResponse({ ok: false, error: addExtracted.error });
    }
    var updExtracted = extractTemplateImages(parsed.patch.updateTemplates, filesToUpload);
    if (updExtracted.error) {
      return jsonResponse({ ok: false, error: updExtracted.error });
    }
    effectivePatch = {
      mode: 'patch',
      addTemplates: addExtracted.templates,
      updateTemplates: updExtracted.templates,
      deleteTemplateIds: parsed.patch.deleteTemplateIds,
      addDecos: parsed.patch.addDecos,
      updateDecos: parsed.patch.updateDecos,
      deleteDecoIds: parsed.patch.deleteDecoIds,
      templateOrder: parsed.patch.templateOrder,
      decoOrder: parsed.patch.decoOrder,
    };
  } else {
    var validationError = validateCatalogStructure(parsed);
    if (validationError) {
      return jsonResponse({ ok: false, error: validationError });
    }
    var repExtracted = extractTemplateImages(parsed.templates, filesToUpload);
    if (repExtracted.error) {
      return jsonResponse({ ok: false, error: repExtracted.error });
    }
    replaceCatalog = {
      version: 1,
      templates: repExtracted.templates,
      shapeDecos: parsed.shapeDecos,
    };
    var encodedRes = encodeCatalogAndCheckSize(replaceCatalog);
    if (!encodedRes.ok) {
      return jsonResponse({ ok: false, error: encodedRes.error });
    }
    replaceEncoded = encodedRes.encodedContent;
  }

  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    try {
      lock.waitLock(15000);
      locked = true;
    } catch (lockErr) {
      return jsonResponse({ ok: false, error: '目前有其他發布作業進行中，請稍後再試' });
    }

    var apiUrl = buildContentsUrl();
    var headers = buildGithubHeaders(token);

    // 先將拆離出的模板圖片寫入 public/images/tpl-<hash>.<ext>（已存在相同雜湊自動略過）
    var uploadErr = uploadExtractedTemplateFiles(filesToUpload, headers);
    if (uploadErr) {
      return jsonResponse({ ok: false, error: uploadErr });
    }

    // Patch 模式若遇外部直接 git push 造成 409，在鎖內重讀最新目錄並自動重試一次
    var maxAttempts = isPatchMode ? 2 : 1;

    for (var attempt = 0; attempt < maxAttempts; attempt++) {
      // 讀取現有遠端內容（供 Patch 合併與發布後清理無引用 tpl-* 圖檔）
      var meta = fetchRemoteCatalogMeta(apiUrl, headers, true);
      if (!meta.ok) {
        return jsonResponse({ ok: false, error: meta.error });
      }
      var remoteSha = meta.sha;

      var remoteCatalog = { version: 1, templates: [], shapeDecos: [] };
      if (remoteSha !== null) {
        var parsedRemote = safeParseJson(meta.text);
        if (isPatchMode && (!parsedRemote || validateCatalogStructure(parsedRemote))) {
          return jsonResponse({ ok: false, error: '線上 catalog.json 結構異常，無法套用增量更新' });
        }
        if (parsedRemote && Array.isArray(parsedRemote.templates)) {
          remoteCatalog = parsedRemote;
        }
      }
      var prevTplFiles = collectTplImageFiles(remoteCatalog.templates);

      var finalCatalog = replaceCatalog;
      var encodedContent = replaceEncoded;
      var recreatedLabels = [];

      if (isPatchMode) {
        var merged = applyCatalogPatchOnServer(remoteCatalog, effectivePatch);
        finalCatalog = merged.catalog;
        recreatedLabels = merged.recreatedLabels;
        var mergedErr = validateCatalogStructure(finalCatalog);
        if (mergedErr) {
          return jsonResponse({ ok: false, error: '合併後目錄無效：' + mergedErr });
        }
        var mergedEncoded = encodeCatalogAndCheckSize(finalCatalog);
        if (!mergedEncoded.ok) {
          return jsonResponse({ ok: false, error: mergedEncoded.error });
        }
        encodedContent = mergedEncoded.encodedContent;
      }

      var payload = {
        message: '透過管理模式更新 public/catalog.json',
        branch: GITHUB_BRANCH,
        content: encodedContent,
      };
      if (remoteSha) payload.sha = remoteSha;

      var putRes = UrlFetchApp.fetch(apiUrl, {
        method: 'put',
        contentType: 'application/json',
        headers: headers,
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
      });
      var code = putRes.getResponseCode();
      var body = safeParseJson(putRes.getContentText());

      if (code === 409 && attempt + 1 < maxAttempts) {
        continue;
      }
      if (code === 409) {
        return jsonResponse({
          ok: false,
          error: '發布衝突 (409)：線上 catalog.json 剛被外部變更更新，請稍後再試。',
        });
      }
      if (code !== 200 && code !== 201) {
        return jsonResponse({
          ok: false,
          error:
            'GitHub API 失敗 (' +
            code +
            ')：' +
            (body && body.message ? body.message : '伺服器回應非 JSON 或未知錯誤'),
        });
      }

      // 目錄寫入成功後，安全清理已無任何模板引用的舊 tpl-* 拆離圖檔
      var nextTplFiles = collectTplImageFiles(finalCatalog.templates);
      cleanupUnusedTplImageFiles(prevTplFiles, nextTplFiles, headers);

      return jsonResponse({
        ok: true,
        sha: body && body.content && body.content.sha ? body.content.sha : null,
        commitSha: body && body.commit && body.commit.sha ? body.commit.sha : '',
        commitUrl: body && body.commit && body.commit.html_url ? body.commit.html_url : '',
        catalog: finalCatalog,
        recreatedLabels: recreatedLabels,
        extractedCount: Object.keys(filesToUpload).length,
      });
    }

    return jsonResponse({ ok: false, error: '發布失敗，請稍後再試' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    if (locked) lock.releaseLock();
  }
}
