import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_BADGE_CONFIG,
  INITIAL_PRINT_CONFIG,
  buildWavePath,
  calculatePrintLayout,
  colorToHexInput,
  computeRotatedResize,
  computeSnap,
  createBadgeElement,
  decodeCsvBuffer,
  getBackgroundStyles,
  getCropMarkSegments,
  getRotatedResizeCursor,
  hexToOutputColor,
  hslaToHex,
  hslaToString,
  moveElementLayer,
  normalizeHex,
  normalizeZOrder,
  parseColor,
  parseSheetRows,
  parseTemplateJson,
  sanitizePdfFilename,
  serializeTemplateJson,
} from '../src/utils/badge.ts';
import type { BadgeElement } from '../src/types.ts';
import {
  getLibraryImageUrl,
  parseImageLibraryJson,
  registerRecentImagePreview,
  resolveImageUrl,
} from '../src/utils/imageLibrary.ts';
import {
  applyImageAdjustToPixels,
  normalizeImageAdjust,
  parseImageAdjust,
} from '../src/utils/imageFilter.ts';
import {
  BG_TEXTURE_PRESETS,
  buildBackgroundSvg,
  createDefaultBgPattern,
} from '../src/utils/bgPatterns.ts';
import {
  applyCatalogPatch,
  applyTemplateWithColumns,
  createEmptyCatalogPatch,
  formatBadgeSizeKey,
  instantiateShapeDeco,
  isCatalogPatchEmpty,
  isDecoMatchingSize,
  loadDefaultCatalog,
  moveDecoWithinSize,
  moveTemplateWithinSize,
  packCanvasShapesAsDeco,
  parseCatalogJson,
  reduceCatalogPatch,
  renameDataField,
  syncPreviewDataForConfig,
} from '../src/utils/catalog.ts';
import {
  SHAPE_DECO_PRESETS,
  STARTER_TEMPLATES,
  buildDefaultCatalog,
  buildShapeDecoElements,
  buildShapeDecoThumbUri,
  buildStarterTemplate,
} from '../src/utils/presets.ts';

describe('parseSheetRows', () => {
  it('略過前導空列與全空列、處理稀疏陣列與重複欄名、保留 0', () => {
    const sparse: unknown[] = [];
    sparse[0] = '王小明';
    sparse[2] = 0;

    const result = parseSheetRows(
      [
        ['', '   '],
        ['姓名', '姓名', 0],
        sparse,
        ['', '', ''],
        ['林小華', '副理'],
      ],
      true,
    );

    assert.deepEqual(result.columns, ['姓名（第1欄）', '姓名（第2欄）', '0']);
    assert.deepEqual(result.excelData, [
      { '姓名（第1欄）': '王小明', '姓名（第2欄）': '', '0': '0' },
      { '姓名（第1欄）': '林小華', '姓名（第2欄）': '副理', '0': '' },
    ]);
  });

  it('無標題列模式自動產生欄位名稱並依最寬列補齊', () => {
    const result = parseSheetRows(
      [
        ['A', 'B'],
        ['C', 'D', 'E'],
      ],
      false,
    );
    assert.deepEqual(result.columns, ['欄位1', '欄位2', '欄位3']);
    assert.equal(result.excelData.length, 2);
    assert.equal(result.excelData[0]['欄位3'], '');
    assert.equal(result.excelData[1]['欄位3'], 'E');
  });

  it('全空工作表應拋出錯誤', () => {
    assert.throws(() => parseSheetRows([[], ['  ', null]], true), /沒有有效資料/);
  });

  it('支援指定任意列為標題列且保留其餘所有列為資料列', () => {
    const raw = [
      ['2026 年度研討會', ''],
      ['製表日期 2026-12-22', ''],
      ['姓名', '單位'],
      ['王小明', '研發部'],
    ];
    const parsed = parseSheetRows(raw, true, 2);
    assert.deepEqual(parsed.columns, ['姓名', '單位']);
    assert.equal(parsed.excelData.length, 3);
    assert.deepEqual(parsed.excelData[0], { 姓名: '2026 年度研討會', 單位: '' });
    assert.deepEqual(parsed.excelData[2], { 姓名: '王小明', 單位: '研發部' });
  });

  it('防範原型鍵名、重複 Object.prototype 欄名與去重二次撞名', () => {
    const result = parseSheetRows(
      [
        ['__proto__', 'constructor', 'prototype', 'toString', 'toString'],
        ['a', 'b', 'c', 'd', 'e'],
      ],
      true,
    );
    assert.deepEqual(result.columns, [
      '欄位-__proto__',
      '欄位-constructor',
      '欄位-prototype',
      'toString（第4欄）',
      'toString（第5欄）',
    ]);
    assert.equal(new Set(result.columns).size, 5);
    assert.equal(result.excelData[0]['欄位-__proto__'], 'a');
    assert.equal(result.excelData[0]['toString（第4欄）'], 'd');
    assert.equal(result.excelData[0]['toString（第5欄）'], 'e');

    const secondary = parseSheetRows(
      [
        ['姓名', '姓名', '姓名（第1欄）'],
        ['甲', '乙', '丙'],
      ],
      true,
    );
    assert.equal(new Set(secondary.columns).size, 3);
    assert.deepEqual(
      secondary.columns.map((col) => secondary.excelData[0][col]),
      ['甲', '乙', '丙'],
    );
  });
});

describe('calculatePrintLayout', () => {
  it('A4 直式排版 90x54mm 名牌（邊界 10mm）', () => {
    const layout = calculatePrintLayout(90, 54, {
      ...INITIAL_PRINT_CONFIG,
      pageSize: 'A4',
      orientation: 'portrait',
    });
    assert.equal(layout.fitsOnPage, true);
    assert.equal(layout.cols, 2);
    assert.equal(layout.rows, 5);
    assert.equal(layout.badgesPerPage, 10);
    assert.equal(layout.offsetX, 10);
    assert.equal(layout.offsetY, 10);
  });

  it('A4 橫式排版與整批置中偏移計算', () => {
    const layout = calculatePrintLayout(90, 54, {
      ...INITIAL_PRINT_CONFIG,
      pageSize: 'A4',
      orientation: 'landscape',
      spacingX: 5,
      spacingY: 5,
      centerX: true,
      centerY: true,
    });
    assert.equal(layout.pageWidth, 297);
    assert.equal(layout.pageHeight, 210);
    assert.equal(layout.cols, 2); // 90*2 + 5 = 185 <= 277; 90*3 + 10 = 280 > 277
    assert.equal(layout.rows, 3); // 54*3 + 10 = 172 <= 190
    assert.equal(layout.offsetX, (297 - 185) / 2);
    assert.equal(layout.offsetY, (210 - 172) / 2);
  });

  it('剛好貼齊邊界時仍應判定可放入', () => {
    const layout = calculatePrintLayout(90, 54, {
      ...INITIAL_PRINT_CONFIG,
      pageSize: 'A4',
      marginLeft: 15,
      marginRight: 15,
      marginTop: 13.5,
      marginBottom: 13.5,
      spacingX: 0,
      spacingY: 0,
    });
    assert.equal(layout.fitsOnPage, true);
    assert.equal(layout.cols, 2);
    assert.equal(layout.rows, 5);
  });

  it('名牌大於可用區域時 fitsOnPage 應為 false 且欄列為 0', () => {
    const layout = calculatePrintLayout(250, 100, {
      ...INITIAL_PRINT_CONFIG,
      pageSize: 'A4',
      orientation: 'portrait',
    });
    assert.equal(layout.fitsOnPage, false);
    assert.equal(layout.cols, 0);
    assert.equal(layout.rows, 0);
    assert.equal(layout.badgesPerPage, 0);
  });

  it('不對稱邊界勾選置中時於可列印區域內置中，不越過邊界', () => {
    const layout = calculatePrintLayout(90, 54, {
      ...INITIAL_PRINT_CONFIG,
      pageSize: 'A4',
      orientation: 'portrait',
      marginLeft: 20,
      marginRight: 5,
      marginTop: 30,
      marginBottom: 5,
      spacingX: 0,
      spacingY: 0,
      centerX: true,
      centerY: true,
    });
    const gridW = layout.cols * 90;
    const gridH = layout.rows * 54;
    assert.equal(layout.offsetX, 20 + (layout.availableWidth - gridW) / 2);
    assert.equal(layout.offsetY, 30 + (layout.availableHeight - gridH) / 2);
    assert.ok(layout.offsetX >= 20);
    assert.ok(layout.offsetX + gridW <= layout.pageWidth - 5 + 1e-6);
    assert.ok(layout.offsetY >= 30);
    assert.ok(layout.offsetY + gridH <= layout.pageHeight - 5 + 1e-6);
  });
});

describe('color helpers', () => {
  it('normalizeHex 正規化 3/4/6/8 碼並拒絕非法輸入', () => {
    assert.equal(normalizeHex('#F0A'), '#ff00aa');
    assert.equal(normalizeHex('123456'), '#123456');
    assert.equal(normalizeHex('#abcd'), '#aabbccdd');
    assert.equal(normalizeHex('#xyz'), null);
    assert.equal(normalizeHex('#12345'), null);
  });

  it('parseColor 與 hslaToString 支援 transparent、hex、rgba、hsla', () => {
    assert.deepEqual(parseColor('transparent'), { h: 0, s: 0, l: 0, a: 0 });
    assert.equal(hslaToString(0, 0, 0, 0), 'transparent');
    assert.equal(hslaToString(0, 0, 0, 1), '#000000');
    assert.equal(hslaToString(0, 0, 100, 1), '#ffffff');
    const c = parseColor('rgba(255, 0, 0, 0.5)');
    assert.equal(c.h, 0);
    assert.equal(c.s, 100);
    assert.equal(c.l, 50);
    assert.equal(c.a, 0.5);
    assert.equal(hslaToHex(c.h, c.s, c.l), '#ff0000');
    const h = parseColor('hsla(240, 100%, 50%, 0.8)');
    assert.deepEqual(h, { h: 240, s: 100, l: 50, a: 0.8 });
  });

  it('parseColor 支援大小寫、數值夾限且非法字串安全回退為透明（不產出 NaN 或純黑）', () => {
    assert.deepEqual(parseColor('RGBA(255, 0, 0, 1.5)'), { h: 0, s: 100, l: 50, a: 1 });
    assert.deepEqual(parseColor('RGB(0, 255, 0)'), { h: 120, s: 100, l: 50, a: 1 });
    assert.deepEqual(parseColor('HSL(-30, 150%, -10%, 2)'), { h: 330, s: 100, l: 0, a: 1 });
    assert.deepEqual(parseColor('not-a-color'), { h: 0, s: 0, l: 0, a: 0 });
    assert.deepEqual(parseColor('rgb(1..2, 0, 0)'), { h: 0, s: 0, l: 0, a: 0 });
    assert.deepEqual(parseColor('#xyz'), { h: 0, s: 0, l: 0, a: 0 });
    assert.equal(colorToHexInput('not-a-color'), 'transparent');
  });
});

describe('sanitizePdfFilename', () => {
  it('移除非法字元並補齊 .pdf', () => {
    assert.equal(sanitizePdfFilename('2026/活動:名牌?.pdf'), '2026_活動_名牌_.pdf');
    assert.equal(sanitizePdfFilename('  '), 'badges.pdf');
    assert.equal(sanitizePdfFilename('my-badges'), 'my-badges.pdf');
  });
});

describe('layer ordering', () => {
  const makeEl = (id: string, zIndex: number): BadgeElement => ({
    id,
    type: 'text',
    content: id,
    x: 0,
    y: 0,
    width: 100,
    height: 40,
    fontSize: 20,
    fontFamily: 'sans-serif',
    fontWeight: 'normal',
    textAlign: 'left',
    color: '#000000',
    overflow: 'visible',
    zIndex,
  });

  it('moveElementLayer 與 normalizeZOrder 維持 1..N 連續順序', () => {
    const els = [makeEl('a', 1), makeEl('b', 2), makeEl('c', 3)];
    const moved = moveElementLayer(els, 'a', 'forward');
    assert.equal(moved.find((e) => e.id === 'b')?.zIndex, 1);
    assert.equal(moved.find((e) => e.id === 'a')?.zIndex, 2);
    assert.equal(moved.find((e) => e.id === 'c')?.zIndex, 3);

    const toFront = moveElementLayer(moved, 'b', 'front');
    assert.equal(toFront.find((e) => e.id === 'b')?.zIndex, 3);

    const toBack = moveElementLayer(toFront, 'b', 'back');
    assert.equal(toBack.find((e) => e.id === 'b')?.zIndex, 1);

    const norm = normalizeZOrder([makeEl('x', 50), makeEl('y', -10)]);
    assert.equal(norm.find((e) => e.id === 'y')?.zIndex, 1);
    assert.equal(norm.find((e) => e.id === 'x')?.zIndex, 2);
  });
});

describe('parseTemplateJson', () => {
  it('正確保留 0 值欄位並正規化元素圖層', () => {
    const parsed = parseTemplateJson({
      version: 1,
      badgeConfig: {
        width: 90,
        height: 54,
        backgroundImage: null,
        bgOpacity: 0,
        backgroundScale: 0,
        backgroundX: 0,
        backgroundY: 0,
        elements: [
          {
            id: 'e1',
            type: 'data',
            content: '姓名',
            x: 0,
            y: 0,
            width: 120,
            height: 40,
            fontSize: 24,
            zIndex: 10,
          },
        ],
      },
      printConfig: {
        pageSize: 'B5',
        orientation: 'landscape',
        extraBlankBadges: 3,
      },
    });
    assert.equal(parsed.badgeConfig.bgOpacity, 0);
    assert.equal(parsed.badgeConfig.backgroundScale, 0);
    assert.equal(parsed.badgeConfig.elements[0].zIndex, 1);
    assert.equal(parsed.printConfig?.pageSize, 'B5');
    assert.equal(parsed.printConfig?.orientation, 'landscape');
    assert.equal(parsed.printConfig?.extraBlankBadges, 3);
  });

  it('拒絕無效的範本內容', () => {
    assert.throws(() => parseTemplateJson(null), /JSON 物件/);
    assert.throws(() => parseTemplateJson({}), /badgeConfig/);
    assert.throws(
      () => parseTemplateJson({ badgeConfig: { width: -5, height: 50, elements: [] } }),
      /正數/,
    );
    assert.throws(
      () => parseTemplateJson({ badgeConfig: { width: Infinity, height: 50, elements: [] } }),
      /正數/,
    );
  });

  it('非有限數值欄位回退為預設值', () => {
    const parsed = parseTemplateJson({
      badgeConfig: {
        width: 90,
        height: 54,
        bgOpacity: Number.NaN,
        backgroundScale: Infinity,
        elements: [],
      },
      printConfig: {
        marginTop: Number.NaN,
      },
    });
    assert.equal(parsed.badgeConfig.bgOpacity, 100);
    assert.equal(parsed.badgeConfig.backgroundScale, 100);
    assert.equal(parsed.printConfig?.marginTop, undefined);
  });

  it('夾限 extraBlankBadges 於 0..500 並向下取整', () => {
    const make = (extraBlankBadges: number) =>
      parseTemplateJson({
        badgeConfig: { width: 90, height: 54, elements: [] },
        printConfig: { extraBlankBadges },
      }).printConfig?.extraBlankBadges;
    assert.equal(make(999), 500);
    assert.equal(make(-3), 0);
    assert.equal(make(4.8), 4);
  });

  it('去重重複 el.id、限制圖片尺寸比例為正數並以 bgPattern 重建缺失背景圖', () => {
    const parsed = parseTemplateJson({
      version: 1,
      badgeConfig: {
        width: 90,
        height: 54,
        backgroundImage: null,
        bgPattern: { id: 'dots', color1: '#2563eb' },
        elements: [
          {
            id: 'dup',
            type: 'image',
            content: 'Logo1',
            x: 0,
            y: 0,
            width: 40,
            height: 40,
            scale: 0,
            origWidth: -10,
            origHeight: Infinity,
          },
          {
            id: 'dup',
            type: 'text',
            content: 'A',
            x: 0,
            y: 0,
            width: 80,
            height: 20,
          },
        ],
      },
    });
    const [img, txt] = parsed.badgeConfig.elements;
    assert.notEqual(img.id, txt.id);
    assert.equal(img.scale, undefined);
    assert.equal(img.origWidth, undefined);
    assert.equal(img.origHeight, undefined);
    assert.ok(parsed.badgeConfig.backgroundImage?.startsWith('data:image/svg+xml;charset=utf-8,'));
  });
});

describe('decodeCsvBuffer', () => {
  it('移除 UTF-8 BOM 並保留中文字串', () => {
    const buf = new TextEncoder().encode('\uFEFF姓名,電話\n王小明,0912345678').buffer;
    assert.equal(decodeCsvBuffer(buf), '姓名,電話\n王小明,0912345678');
  });

  it('非 UTF-8 時自動回退 Big5 解碼', () => {
    // "姓名" 的 Big5 位元組：A9 6D A6 57
    const big5Bytes = new Uint8Array([0xa9, 0x6d, 0xa6, 0x57, 0x0a, 0x41, 0x2c, 0x42]);
    assert.equal(decodeCsvBuffer(big5Bytes.buffer), '姓名\nA,B');
  });

  it('支援 UTF-16LE 與 UTF-16BE BOM 解碼', () => {
    const str = '姓名,A';
    const le = new Uint8Array(2 + str.length * 2);
    le[0] = 0xff;
    le[1] = 0xfe;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      le[2 + i * 2] = code & 0xff;
      le[2 + i * 2 + 1] = code >> 8;
    }
    assert.equal(decodeCsvBuffer(le.buffer), str);

    const be = new Uint8Array(2 + str.length * 2);
    be[0] = 0xfe;
    be[1] = 0xff;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      be[2 + i * 2] = code >> 8;
      be[2 + i * 2 + 1] = code & 0xff;
    }
    assert.equal(decodeCsvBuffer(be.buffer), str);
  });
});

describe('hex precision helpers', () => {
  it('colorToHexInput 與 hexToOutputColor 不經過 HSL 取整避免色偏', () => {
    assert.equal(colorToHexInput('#1e40af'), '#1e40af');
    assert.equal(colorToHexInput('#065f46'), '#065f46');
    assert.equal(colorToHexInput('transparent'), 'transparent');
    assert.equal(hexToOutputColor('#1e40af', false), '#1e40af');
    assert.equal(hexToOutputColor('#ff000080', false), 'rgba(255, 0, 0, 0.5)');
    assert.equal(hexToOutputColor('#00000000', true), 'transparent');
    assert.equal(hexToOutputColor('#00000000', false), 'rgba(0, 0, 0, 0.01)');
  });
});

describe('getCropMarkSegments', () => {
  it('spacing=0 時不應將裁切標記畫進相鄰名牌內部', () => {
    const segs = getCropMarkSegments(4, 2, 10, 10, 90, 54, 0, 0, 3, 1);
    // 2x2 網格範圍為 x:[10,190], y:[10,118]，所有線段都必須完全落在網格外部
    for (const s of segs) {
      const insideX = Math.max(s.x1, s.x2) > 10 && Math.min(s.x1, s.x2) < 190;
      const insideY = Math.max(s.y1, s.y2) > 10 && Math.min(s.y1, s.y2) < 118;
      assert.equal(insideX && insideY, false, `seg inside grid: ${JSON.stringify(s)}`);
    }
    assert.ok(segs.length > 0);
  });

  it('spacing 足夠大時每張名牌皆保有完整 8 段角落標記', () => {
    const segs = getCropMarkSegments(4, 2, 10, 10, 90, 54, 10, 10, 3, 1);
    assert.equal(segs.length, 4 * 8);
  });

  it('末頁單軸緊貼不壓覆相鄰名牌、間距 1~7.9mm 產生內部標記且窄邊界裁切至 >= 0', () => {
    // 末頁 3 張 2 欄緊貼：(1,0) 左下垂直與 (0,1) 右上水平不可沿相鄰名牌邊線繪製
    const lastPage = getCropMarkSegments(3, 2, 10, 10, 90, 54, 0, 0, 3, 1);
    for (const s of lastPage) {
      const alongSharedRight =
        Math.abs(s.x1 - 100) < 1e-6 && Math.abs(s.x2 - 100) < 1e-6 && Math.max(s.y1, s.y2) > 64 && Math.min(s.y1, s.y2) < 118;
      const alongSharedBottom =
        Math.abs(s.y1 - 64) < 1e-6 && Math.abs(s.y2 - 64) < 1e-6 && Math.max(s.x1, s.x2) > 100 && Math.min(s.x1, s.x2) < 190;
      assert.equal(alongSharedRight || alongSharedBottom, false, `seg touches neighbor: ${JSON.stringify(s)}`);
    }

    // 間距 4mm 應產生完全落在 (100, 104) 間距內的水平裁切標記
    const midSpacing = getCropMarkSegments(2, 2, 10, 10, 90, 54, 4, 4, 3, 1);
    const innerHoriz = midSpacing.filter(
      (s) => Math.abs(s.y1 - s.y2) < 1e-6 && Math.min(s.x1, s.x2) > 100 && Math.max(s.x1, s.x2) < 104,
    );
    assert.ok(innerHoriz.length > 0);

    // 窄邊界 offsetX=2, offsetY=2 不應產生負座標線段
    const narrow = getCropMarkSegments(1, 1, 2, 2, 90, 54, 0, 0, 3, 1);
    for (const s of narrow) {
      assert.ok(s.x1 >= 0 && s.x2 >= 0 && s.y1 >= 0 && s.y2 >= 0, `negative seg: ${JSON.stringify(s)}`);
    }
  });

  it('傳入 pageWidth/pageHeight 時裁切右／下窄邊界線段並略過完全紙外標記', () => {
    const pageW = 102;
    const pageH = 66;
    const segs = getCropMarkSegments(1, 1, 10, 10, 90, 54, 0, 0, 3, 1, pageW, pageH);
    for (const s of segs) {
      assert.ok(s.x1 >= 0 && s.x1 <= pageW && s.x2 >= 0 && s.x2 <= pageW, `out of x: ${JSON.stringify(s)}`);
      assert.ok(s.y1 >= 0 && s.y1 <= pageH && s.y2 >= 0 && s.y2 <= pageH, `out of y: ${JSON.stringify(s)}`);
    }
    // 右緣 (100..102) 的水平裁切線應被夾至 x2=102；下緣 (64..66) 的垂直裁切線應被夾至 y2=66
    const rightHoriz = segs.filter(
      (s) => Math.abs(s.y1 - s.y2) < 1e-6 && Math.max(s.x1, s.x2) > 100,
    );
    assert.ok(rightHoriz.length === 2);
    assert.ok(rightHoriz.every((s) => s.x1 === 101 && s.x2 === 102));
    const bottomVert = segs.filter(
      (s) => Math.abs(s.x1 - s.x2) < 1e-6 && Math.max(s.y1, s.y2) > 64,
    );
    assert.ok(bottomVert.length === 2);
    assert.ok(bottomVert.every((s) => s.y1 === 65 && s.y2 === 66));

    // 完全位於紙外（marginRight=0, marginBottom=0, gap=1）不應沿紙緣產生假線段
    const flush = getCropMarkSegments(1, 1, 10, 10, 90, 54, 0, 0, 3, 1, 100, 64);
    assert.equal(
      flush.some((s) => Math.abs(s.y1 - s.y2) < 1e-6 && Math.max(s.x1, s.x2) > 100),
      false,
    );
    assert.equal(
      flush.some((s) => Math.abs(s.x1 - s.x2) < 1e-6 && Math.max(s.y1, s.y2) > 64),
      false,
    );
    // 右上／左下退回紙內的垂直／水平標記（貼齊紙緣 x=100 或 y=64）應保留，紙外水平／垂直假線段不應出現
    assert.equal(
      flush.some((s) => Math.abs(s.x1 - 100) < 1e-6 && Math.abs(s.x2 - 100) < 1e-6 && Math.max(s.y1, s.y2) <= 10),
      true,
    );
    assert.equal(
      flush.some((s) => Math.abs(s.y1 - 64) < 1e-6 && Math.abs(s.y2 - 64) < 1e-6 && Math.max(s.x1, s.x2) <= 10),
      true,
    );
    assert.equal(flush.length, 4);
  });
});

describe('shape, snap, glow, and rotation helpers', () => {
  it('buildWavePath 依 fillBottom 產生封閉或開放路徑', () => {
    const openPath = buildWavePath(200, 40, 2, 4, false);
    assert.ok(openPath.startsWith('M 0 '));
    assert.equal(openPath.endsWith('Z'), false);
    const closedPath = buildWavePath(200, 40, 3, 0, true);
    assert.ok(closedPath.endsWith('Z'));
    assert.ok(closedPath.includes('L 200.00 40.00 L 0 40.00 Z'));
  });

  it('computeSnap 正確吸附至畫布中心與其他元素邊緣', () => {
    // 畫布 360x216，水平中心 180；移動物件寬 100，x=133 時中心為 183（距離中心 3px <= 5）
    const snapCenter = computeSnap(
      { x: 133, y: 10, width: 100, height: 40 },
      360,
      216,
      [],
      5,
    );
    assert.equal(snapCenter.x, 130);
    assert.deepEqual(snapCenter.guidesX, [180]);
    assert.equal(snapCenter.y, 10);

    // 吸附到其他元素的右邊緣 x=120（移動物件左邊緣 x=117，距離 3px）
    const snapOther = computeSnap(
      { x: 117, y: 47, width: 80, height: 30 },
      360,
      216,
      [{ x: 20, y: 50, width: 100, height: 40 }],
      5,
    );
    assert.equal(snapOther.x, 120);
    assert.deepEqual(snapOther.guidesX, [120]);
    assert.equal(snapOther.y, 50);
    assert.deepEqual(snapOther.guidesY, [50]);
  });

  it('parseTemplateJson 驗證形狀、光暈、旋轉與超出邊界負座標', () => {
    const parsed = parseTemplateJson({
      version: 1,
      badgeConfig: {
        width: 90,
        height: 54,
        backgroundImage: null,
        elements: [
          {
            id: 's1',
            type: 'shape',
            content: '波浪',
            x: -20,
            y: 180,
            width: 400,
            height: 60,
            shapeKind: 'wave',
            fillColor: 'rgba(79, 70, 229, 0.5)',
            strokeColor: 'transparent',
            strokeWidth: 2,
            strokeStyle: 'dashed',
            waveCount: 3,
            waveFill: true,
            rotation: 195, // 應夾至 180
          },
          {
            id: 't1',
            type: 'text',
            content: 'VIP',
            x: 10,
            y: 10,
            width: 100,
            height: 30,
            textGlowColor: 'rgba(255, 215, 0, 0.8)',
            letterSpacing: 3.5,
            lineHeight: 1.6,
            rotation: -15,
          },
          {
            id: 'tri1',
            type: 'shape',
            content: '三角形',
            shapeKind: 'triangle',
            x: 0,
            y: 0,
            width: 100,
            height: 80,
            triangleApex: 25.5,
          },
          {
            id: 'tri2',
            type: 'shape',
            content: '三角形夾限',
            shapeKind: 'triangle',
            x: 0,
            y: 0,
            width: 100,
            height: 80,
            triangleApex: 150,
          },
          {
            id: 'img1',
            type: 'image',
            content: 'Logo',
            x: 10,
            y: 10,
            width: 60,
            height: 60,
            imageUrl: 'data:image/png;base64,abc',
            opacity: 42.5,
          },
          {
            id: 'img2',
            type: 'image',
            content: 'Logo夾限',
            x: 10,
            y: 10,
            width: 60,
            height: 60,
            imageUrl: 'data:image/png;base64,abc',
            opacity: -10,
          },
        ],
      },
    });
    const s1 = parsed.badgeConfig.elements[0];
    assert.equal(s1.type, 'shape');
    assert.equal(s1.x, -20);
    assert.equal(s1.rotation, 180);
    assert.equal(s1.waveCount, 3);
    assert.equal(s1.waveFill, true);
    assert.equal(s1.strokeStyle, 'dashed');
    const t1 = parsed.badgeConfig.elements[1];
    assert.equal(t1.textGlowColor, 'rgba(255, 215, 0, 0.8)');
    assert.equal(t1.letterSpacing, 3.5);
    assert.equal(t1.lineHeight, 1.6);
    assert.equal(t1.rotation, -15);
    assert.equal(parsed.badgeConfig.elements[2].triangleApex, 25.5);
    assert.equal(parsed.badgeConfig.elements[3].triangleApex, 100);
    assert.equal(parsed.badgeConfig.elements[4].opacity, 42.5);
    assert.equal(parsed.badgeConfig.elements[5].opacity, 0);
  });
});

describe('presets and starter templates', () => {
  it('所有內建紋理背景皆產生合法 SVG data URI', () => {
    for (const preset of BG_TEXTURE_PRESETS) {
      const pattern = createDefaultBgPattern(preset.id, '#2563eb');
      const uri = buildBackgroundSvg(pattern, 90, 54);
      assert.ok(uri.startsWith('data:image/svg+xml;charset=utf-8,'));
      const decoded = decodeURIComponent(uri.replace('data:image/svg+xml;charset=utf-8,', ''));
      assert.ok(decoded.startsWith('<svg '));
      assert.ok(decoded.endsWith('</svg>'));
    }
  });

  it('支援放射狀漸層、角落多曲線寬高限制與斜紋／菱格紋任意角度', () => {
    const decodeSvg = (uri: string) =>
      decodeURIComponent(uri.replace('data:image/svg+xml;charset=utf-8,', ''));

    const radial = decodeSvg(
      buildBackgroundSvg({
        id: 'soft-gradient',
        color1: '#4f46e5',
        color2: 'transparent',
        gradientDir: 'radial',
        gradientMid: 30,
      }),
    );
    assert.ok(radial.includes('<radialGradient id="g"'));
    assert.ok(radial.includes('<stop offset="30%" stop-color="#4f46e5" stop-opacity="0.5"/>'));
    assert.ok(radial.includes('stop-opacity="0"'));

    assert.equal(createDefaultBgPattern('soft-gradient').gradientMid, 50);

    const curves = decodeSvg(
      buildBackgroundSvg({
        id: 'corner-curves',
        color1: '#0ea5e9',
        corner: 'tl',
        widthPct: 70,
        heightPct: 80,
        washOpacity: 25,
      }),
    );
    assert.ok(curves.includes('translate(360 216) scale(0.700 0.800) translate(-360 -216)'));
    assert.ok(curves.includes('translate(360 216) scale(-1 -1)'));
    assert.ok(curves.includes('fill-opacity="0.25"'));
    assert.equal(curves.includes('L360 0'), false);

    const stripes = decodeSvg(
      buildBackgroundSvg(
        { id: 'stripes', color1: '#2563eb', color2: '#ffffff', angle: 30, size: 3, spacing: 18 },
        70,
        100,
      ),
    );
    assert.ok(stripes.includes('viewBox="0 0 280 400"'));
    assert.ok(stripes.includes('patternTransform="rotate(30)"'));

    const diamond = decodeSvg(
      buildBackgroundSvg(
        { id: 'diamond', color1: '#2563eb', color2: 'transparent', angle: 60, size: 1.5, spacing: 36 },
        90,
        54,
      ),
    );
    assert.ok(diamond.includes('viewBox="0 0 360 216"'));
    assert.ok(diamond.includes('patternTransform="rotate(60)"'));

    // low-poly：橫線偏移 0% 與 100% 一致且皆切於交點（無內部垂直邊）、50% 產生非三角形多邊形
    const lpDefault = createDefaultBgPattern('low-poly', '#0ea5e9');
    assert.equal(lpDefault.polyHoriz, 12);
    assert.equal(lpDefault.polyDiag, 12);
    assert.equal(lpDefault.polyHorizOffset, 0);
    assert.equal(lpDefault.polyRandom, 50);
    assert.equal(lpDefault.centerVeil, 50);
    const lpSvg = decodeSvg(buildBackgroundSvg(lpDefault));
    assert.equal(lpSvg, decodeSvg(buildBackgroundSvg(lpDefault)));
    assert.equal(lpSvg, decodeSvg(buildBackgroundSvg({ ...lpDefault, polyHorizOffset: 100 })));
    const parsePolys = (svg: string) =>
      [...svg.matchAll(/points="([^"]+)"/g)].map((m) =>
        m[1].split(' ').map((pair) => pair.split(',').map(Number)),
      );
    const polys = parsePolys(lpSvg);
    assert.ok(polys.length > 0);
    for (const poly of polys) {
      assert.equal(poly.length, 3);
      for (let i = 0; i < poly.length; i++) {
        const p1 = poly[i];
        const p2 = poly[(i + 1) % poly.length];
        const interiorVertical =
          p1[0] === p2[0] && p1[1] !== p2[1] && p1[0] > 0.1 && p1[0] < 359.9;
        assert.equal(interiorVertical, false, `unexpected interior vertical edge: ${JSON.stringify([p1, p2])}`);
      }
    }
    // 橫線偏移 50% → 切在交點正中間，產生 4 邊以上多邊形（梯形／菱形）與三角形
    const offsetPolys = parsePolys(decodeSvg(buildBackgroundSvg({ ...lpDefault, polyHorizOffset: 50 })));
    assert.ok(offsetPolys.some((p) => p.length >= 4));
    assert.ok(offsetPolys.some((p) => p.length === 3));

    // 小面積色塊自動併入共邊相鄰色塊顏色（offset=20% 切出的小碎三角面積遠小於門檻）
    const offset20Svg = decodeSvg(buildBackgroundSvg({ ...lpDefault, polyHorizOffset: 20 }));
    const cells20 = [...offset20Svg.matchAll(/points="([^"]+)" fill="(#[0-9a-f]{6})"/g)].map((m) => {
      const poly = m[1].split(' ').map((pair) => pair.split(',').map(Number));
      let s = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        s += a[0] * b[1] - b[0] * a[1];
      }
      return { poly, area: Math.abs(s) / 2, fill: m[2] };
    });
    const baseTriArea = 0.5 * (360 / 12) * (216 / 12);
    const smallThreshold = 0.15 * baseTriArea;
    const edgeKey20 = (a: number[], b: number[]) => {
      const ka = `${Math.round(a[0] * 10)},${Math.round(a[1] * 10)}`;
      const kb = `${Math.round(b[0] * 10)},${Math.round(b[1] * 10)}`;
      return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    };
    const eMap = new Map<string, number[]>();
    cells20.forEach((c, i) => {
      for (let e = 0; e < c.poly.length; e++) {
        const k = edgeKey20(c.poly[e], c.poly[(e + 1) % c.poly.length]);
        const arr = eMap.get(k);
        if (arr) arr.push(i);
        else eMap.set(k, [i]);
      }
    });
    const smallCells = cells20
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.area < smallThreshold);
    assert.ok(smallCells.length > 0);
    for (const { c, i } of smallCells) {
      const neighborFills = new Set<string>();
      for (let e = 0; e < c.poly.length; e++) {
        for (const other of eMap.get(edgeKey20(c.poly[e], c.poly[(e + 1) % c.poly.length])) ?? []) {
          if (other !== i) neighborFills.add(cells20[other].fill);
        }
      }
      assert.ok(neighborFills.has(c.fill), `small cell #${i} fill ${c.fill} not in neighbors`);
    }

    const lpDiffRand = decodeSvg(buildBackgroundSvg({ ...lpDefault, polyRandom: 0 }));
    assert.notEqual(lpSvg, lpDiffRand);
    const lpDiffSeed = decodeSvg(buildBackgroundSvg({ ...lpDefault, polySeed: 42 }));
    assert.notEqual(lpSvg, lpDiffSeed);

    // rand=0 時，左側（cx < 160）三角形必須保持藍色系（B >= R），不往黃色偏移
    const leftPolys = [...lpDiffRand.matchAll(/points="([^"]+)" fill="#([0-9a-f]{6})"/g)];
    assert.ok(leftPolys.length > 0);
    for (const m of leftPolys) {
      const pts = m[1].split(' ').map((pair) => pair.split(',').map(Number));
      const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
      if (cx > 0 && cx < 160) {
        const r = parseInt(m[2].slice(0, 2), 16);
        const b = parseInt(m[2].slice(4, 6), 16);
        assert.ok(b >= r, `left facet drifted warm at cx=${cx}: #${m[2]}`);
      }
    }
  });

  it('所有幾何裝飾皆為可編輯的 shape 元素、具 decoId 與合法縮圖 URI', () => {
    for (const deco of SHAPE_DECO_PRESETS) {
      const elements = buildShapeDecoElements(deco.id, 90, 54, '#0f766e');
      assert.ok(elements.length >= 1);
      for (const el of elements) {
        assert.equal(el.type, 'shape');
        assert.equal(el.decoId, deco.id);
      }
      const thumb = buildShapeDecoThumbUri(deco.id, '#0f766e');
      assert.ok(thumb.startsWith('data:image/svg+xml;charset=utf-8,'));
    }
  });

  it('parseTemplateJson 正確驗證與夾限 bgPattern / decoId，並相容舊版範本', () => {
    const parsed = parseTemplateJson({
      version: 1,
      badgeConfig: {
        width: 90,
        height: 54,
        backgroundImage: 'data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E',
        bgPattern: {
          id: 'corner-curves',
          color1: '#4f46e5',
          gradientMid: 120, // 夾至 100
          corner: 'bl',
          widthPct: 150, // 夾至 100
          heightPct: 10, // 夾至 30
          washOpacity: 55,
          angle: 200, // 夾至 180
          polyHoriz: 99, // 夾至 16
          polyDiag: 5, // 5
          polyHorizOffset: 150, // 夾至 100
          polyRandom: -5, // 夾至 0
          polySeed: 2000000, // 夾至 999999
        },
        elements: [
          {
            id: 'd1',
            type: 'shape',
            content: '頂部橫幅',
            x: 0,
            y: 0,
            width: 360,
            height: 50,
            decoId: 'top-banner',
          },
          {
            id: 'd2',
            type: 'shape',
            content: '自訂裝飾',
            x: 0,
            y: 0,
            width: 40,
            height: 40,
            decoId: 'custom-deco-1',
          },
          {
            id: 'd3',
            type: 'shape',
            content: '空白裝飾ID',
            x: 0,
            y: 0,
            width: 40,
            height: 40,
            decoId: '   ',
          },
        ],
      },
    });
    assert.deepEqual(parsed.badgeConfig.bgPattern, {
      id: 'corner-curves',
      color1: '#4f46e5',
      gradientMid: 100,
      corner: 'bl',
      widthPct: 100,
      heightPct: 30,
      washOpacity: 55,
      angle: 180,
      polyHoriz: 16,
      polyDiag: 5,
      polyHorizOffset: 100,
      polyRandom: 0,
      polySeed: 999999,
    });
    assert.equal(parsed.badgeConfig.elements[0].decoId, 'top-banner');
    assert.equal(parsed.badgeConfig.elements[1].decoId, 'custom-deco-1');
    assert.equal(parsed.badgeConfig.elements[2].decoId, undefined);

    // 舊版無 bgPattern / decoId
    const legacy = parseTemplateJson({
      version: 1,
      badgeConfig: { width: 90, height: 54, elements: [] },
    });
    assert.equal(legacy.badgeConfig.bgPattern, undefined);
  });

  it('serializeTemplateJson 與 parseTemplateJson 可往返一致，createBadgeElement 填入預設值', () => {
    const el = createBadgeElement({
      type: 'shape',
      content: '波浪裝飾',
      x: -12,
      y: 0,
      width: 380,
      height: 60,
      letterSpacing: 0,
      lineHeight: 1.5,
      textGlowColor: 'rgba(255, 255, 0, 0.5)',
      rotation: -15,
      shapeKind: 'wave',
      fillColor: '#4f46e5',
      strokeColor: 'transparent',
      strokeWidth: 0,
      strokeStyle: 'dashed',
      borderRadius: 0,
      waveCount: 3,
      waveFill: true,
    });
    assert.equal(el.fontSize, 24);
    assert.equal(el.textAlign, 'left');
    assert.equal(el.backgroundColor, 'transparent');

    const json = serializeTemplateJson(
      {
        ...INITIAL_BADGE_CONFIG,
        bgOpacity: 0,
        bgOriginalWidth: 90,
        bgOriginalHeight: 54,
        backgroundMode: 'custom',
        backgroundScale: 120,
        backgroundX: -5,
        backgroundY: 0,
        elements: [el],
      },
      { ...INITIAL_PRINT_CONFIG, marginTop: 0, spacingX: 2.5, centerX: true, outputFilename: 'test' },
      true,
    );
    const parsed = parseTemplateJson(JSON.parse(json));
    assert.equal(parsed.version, 1);
    assert.equal(parsed.badgeConfig.bgOpacity, 0);
    assert.equal(parsed.badgeConfig.bgOriginalWidth, 90);
    assert.equal(parsed.badgeConfig.bgOriginalHeight, 54);
    assert.equal(parsed.badgeConfig.backgroundMode, 'custom');
    assert.equal(parsed.badgeConfig.backgroundScale, 120);
    assert.equal(parsed.badgeConfig.backgroundX, -5);
    assert.equal(parsed.badgeConfig.backgroundY, 0);
    assert.deepEqual(
      JSON.parse(JSON.stringify(parsed.badgeConfig.elements[0])),
      JSON.parse(JSON.stringify(el)),
    );
    assert.equal(parsed.printConfig?.marginTop, 0);
    assert.equal(parsed.printConfig?.spacingX, 2.5);
    assert.equal(parsed.printConfig?.centerX, true);
    assert.equal(parsed.printConfig?.outputFilename, 'test');
  });

  it('所有起手版型通過 parseTemplateJson 驗證且對折桌牌具 180° 旋轉', () => {
    const cols = ['姓名', '部門', '職稱', '座號'];
    for (const meta of STARTER_TEMPLATES) {
      const cfg = buildStarterTemplate(meta.id, cols, '#4f46e5');
      const parsed = parseTemplateJson({ version: 1, badgeConfig: cfg });
      assert.equal(parsed.badgeConfig.width, meta.width);
      assert.equal(parsed.badgeConfig.height, meta.height);
      assert.ok(parsed.badgeConfig.elements.some((el) => el.type === 'shape'));
      assert.ok(parsed.badgeConfig.elements.some((el) => el.type === 'data'));
      if (meta.id === 'tent-card') {
        assert.ok(parsed.badgeConfig.elements.some((el) => el.rotation === 180));
      }
    }

    // 無名單時模板的個人欄位仍應為 data 型別（方便後續匯入或重新對應），固定標語維持 text
    const demoCfg = buildStarterTemplate('conference', [], '#dc2626');
    const demoDataFields = demoCfg.elements
      .filter((el) => el.type === 'data')
      .map((el) => el.content);
    assert.deepEqual(demoDataFields.sort(), ['單位', '姓名', '編號', '職稱']);
    assert.ok(demoCfg.elements.some((el) => el.type === 'text' && el.content === '2026 年度交流大會'));
  });
});

describe('catalog management', () => {
  it('buildDefaultCatalog 與 loadDefaultCatalog／parseCatalogJson 可往返一致', async () => {
    const def = buildDefaultCatalog();
    const asyncDef = await loadDefaultCatalog();
    assert.equal(asyncDef.templates.length, def.templates.length);
    assert.equal(asyncDef.shapeDecos.length, def.shapeDecos.length);
    assert.equal(def.templates.length, 6);
    assert.equal(def.shapeDecos.length, 6);
    const parsed = parseCatalogJson(JSON.parse(JSON.stringify(def)));
    assert.equal(parsed.templates.length, 6);
    assert.equal(parsed.shapeDecos.length, 6);
    assert.equal(parsed.templates[0].previewData['姓名'], '王小明');
  });

  it('applyTemplateWithColumns 智慧對應欄位並讓重複欄位維持同一對應', () => {
    const def = buildDefaultCatalog();
    const tent = def.templates.find((t) => t.id === 'tent-card')!;
    const applied = applyTemplateWithColumns(tent, ['Full Name', 'Department']);
    const dataCols = applied.elements.filter((el) => el.type === 'data').map((el) => el.content);
    assert.deepEqual(
      dataCols.filter((c) => c === 'Full Name').length,
      2,
    );
    assert.deepEqual(
      dataCols.filter((c) => c === 'Department').length,
      2,
    );
  });

  it('packCanvasShapesAsDeco 打包畫布上全部形狀並由 instantiateShapeDeco 等比例縮放', () => {
    const cfg = {
      ...INITIAL_BADGE_CONFIG,
      width: 100,
      height: 50,
      elements: [
        createBadgeElement({
          type: 'text',
          content: '文字不應被打包',
          x: 10,
          y: 10,
          width: 80,
          height: 20,
          zIndex: 3,
        }),
        createBadgeElement({
          type: 'shape',
          content: '頂條',
          shapeKind: 'rect',
          x: 0,
          y: 0,
          width: 400,
          height: 40,
          zIndex: 1,
          decoId: 'old-id',
        }),
        createBadgeElement({
          type: 'shape',
          content: '底波',
          shapeKind: 'wave',
          x: 0,
          y: 160,
          width: 400,
          height: 40,
          zIndex: 2,
        }),
      ],
    };
    const packed = packCanvasShapesAsDeco('combo-1', '雙重裝飾', cfg);
    assert.equal(packed.elements.length, 2);
    assert.equal(packed.elements[0].decoId, undefined);
    assert.equal(packed.baseWidth, 100);
    assert.equal(packed.baseHeight, 50);

    // 套用到 50x100 名牌 → X 縮半、Y 加倍
    const inst = instantiateShapeDeco(packed, 50, 100);
    assert.equal(inst.length, 2);
    assert.equal(inst[0].decoId, 'combo-1');
    assert.equal(inst[0].width, 200);
    assert.equal(inst[0].height, 80);
    assert.equal(inst[1].y, 320);

    // 無形狀時應拋錯
    assert.throws(() => packCanvasShapesAsDeco('empty', '空', INITIAL_BADGE_CONFIG), /沒有任何形狀/);

    // 調換圖層後打包與套用皆維持 zIndex 由底到頂順序（即使陣列順序與 zIndex 相反）
    const flippedCfg = {
      ...INITIAL_BADGE_CONFIG,
      width: 90,
      height: 54,
      elements: [
        createBadgeElement({ type: 'shape', content: '原本在下後來置頂', shapeKind: 'rect', x: 0, y: 0, width: 100, height: 40, zIndex: 2 }),
        createBadgeElement({ type: 'shape', content: '原本在上後來置底', shapeKind: 'ellipse', x: 10, y: 10, width: 40, height: 40, zIndex: 1 }),
      ],
    };
    const packedFlipped = packCanvasShapesAsDeco('flipped', '順序測試', flippedCfg);
    assert.deepEqual(
      packedFlipped.elements.map((e) => [e.content, e.zIndex]),
      [
        ['原本在上後來置底', 1],
        ['原本在下後來置頂', 2],
      ],
    );
    // 即使舊版資料陣列未依 zIndex 排序，instantiateShapeDeco 仍應還原正確順序
    const legacyUnordered = {
      ...packedFlipped,
      elements: [packedFlipped.elements[1], packedFlipped.elements[0]],
    };
    const instantiated = instantiateShapeDeco(legacyUnordered, 90, 54);
    assert.deepEqual(
      instantiated.map((e) => [e.content, e.zIndex]),
      [
        ['原本在上後來置底', 1],
        ['原本在下後來置頂', 2],
      ],
    );
    // 模擬套用到已有文字元素的畫布：裝飾內部順序保留，且整體墊在既有文字下方
    const existingText = createBadgeElement({ type: 'text', content: '姓名', x: 0, y: 0, width: 100, height: 30, zIndex: 1 });
    const merged = normalizeZOrder([
      ...instantiated.map((el, idx) => ({ ...el, zIndex: idx - instantiated.length })),
      existingText,
    ]);
    assert.deepEqual(
      merged.map((e) => [e.content, e.zIndex]),
      [
        ['原本在上後來置底', 1],
        ['原本在下後來置頂', 2],
        ['姓名', 3],
      ],
    );
  });

  it('syncPreviewDataForConfig 保留既有示範值並補齊新增資料欄', () => {
    const cfg = {
      ...INITIAL_BADGE_CONFIG,
      elements: [
        createBadgeElement({ type: 'data', content: '姓名', x: 0, y: 0, width: 100, height: 30 }),
        createBadgeElement({ type: 'data', content: '桌號', x: 0, y: 40, width: 100, height: 30 }),
      ],
    };
    const synced = syncPreviewDataForConfig(cfg, { 姓名: '自訂示範名', 已刪除欄: 'x' });
    assert.deepEqual(synced, { 姓名: '自訂示範名', 桌號: '桌號' });
  });

  it('renameDataField 同步更名畫布資料欄位與示範資料鍵名，且不覆蓋既有同名欄位', () => {
    const cfg = {
      ...INITIAL_BADGE_CONFIG,
      elements: [
        createBadgeElement({ type: 'data', content: '編號', x: 0, y: 0, width: 80, height: 30 }),
        createBadgeElement({ type: 'data', content: '姓名', x: 0, y: 40, width: 100, height: 30 }),
        createBadgeElement({ type: 'text', content: '編號', x: 0, y: 80, width: 80, height: 30 }),
      ],
    };
    const renamed = renameDataField(cfg, { 編號: 'A-01', 姓名: '王小明' }, '編號', ' 桌號 ');
    assert.ok(renamed);
    assert.equal(renamed.badgeConfig.elements[0].content, '桌號');
    assert.equal(renamed.badgeConfig.elements[1].content, '姓名');
    assert.equal(renamed.badgeConfig.elements[2].content, '編號'); // 純文字不受影響
    assert.deepEqual(renamed.previewData, { 桌號: 'A-01', 姓名: '王小明' });

    // 合併至既有同名欄位時保留目標既有示範值
    const merged = renameDataField(
      renamed.badgeConfig,
      renamed.previewData,
      '桌號',
      '姓名',
    );
    assert.ok(merged);
    assert.equal(merged.badgeConfig.elements[0].content, '姓名');
    assert.deepEqual(merged.previewData, { 姓名: '王小明' });

    // 空字串或未變更回傳 null
    assert.equal(renameDataField(cfg, {}, '編號', '   '), null);
    assert.equal(renameDataField(cfg, {}, '編號', '編號'), null);
  });
});

describe('rotated resize helpers', () => {
  it('computeRotatedResize 在 0°、90°、180° 與 45° 下固定對側邊角並正確計算尺寸', () => {
    const start = { x: 100, y: 100, width: 100, height: 40 };

    // 0°：拉右側往右 +20 → 左緣固定於 100，寬變 120
    assert.deepEqual(computeRotatedResize(start, 0, 'right', 20, 0), {
      x: 100,
      y: 100,
      width: 120,
      height: 40,
    });
    // 0°：拉左側往左 -20 → 右緣固定於 200，寬變 120，x 變 80
    assert.deepEqual(computeRotatedResize(start, 0, 'left', -20, 0), {
      x: 80,
      y: 100,
      width: 120,
      height: 40,
    });

    // 90°（順時針）：local right 朝下 (+y)，往下拉 +20 → 寬度增加 20，上緣視覺錨點固定
    const r90 = computeRotatedResize(start, 90, 'right', 0, 20);
    assert.equal(r90.width, 120);
    assert.equal(r90.height, 40);
    // 視覺頂端 = cy - width/2：原本 120 - 50 = 70，拉完應維持 70
    assert.equal(r90.y + r90.height / 2 - r90.width / 2, 70);

    // 180°：local right 朝左 (-x)，往左拉 -30 → 寬度增加 30，視覺右緣固定
    const r180 = computeRotatedResize(start, 180, 'right', -30, 0);
    assert.equal(r180.width, 130);
    assert.equal(r180.x + r180.width, 200);

    // 45°：沿旋轉後 local right 軸 (cos45, sin45) 拉動 20px → 寬度增加 20、高度不變、左邊中點固定
    const d = 20 / Math.SQRT2;
    const r45 = computeRotatedResize(start, 45, 'right', d, d);
    assert.equal(r45.width, 120);
    assert.equal(r45.height, 40);
    const anchorBefore = {
      x: start.x + start.width / 2 - (start.width / 2) * Math.SQRT1_2,
      y: start.y + start.height / 2 - (start.width / 2) * Math.SQRT1_2,
    };
    const anchorAfter = {
      x: r45.x + r45.width / 2 - (r45.width / 2) * Math.SQRT1_2,
      y: r45.y + r45.height / 2 - (r45.width / 2) * Math.SQRT1_2,
    };
    assert.ok(Math.abs(anchorAfter.x - anchorBefore.x) <= 1);
    assert.ok(Math.abs(anchorAfter.y - anchorBefore.y) <= 1);
  });

  it('computeRotatedResize 單軸縮放保留另一軸小數精度', () => {
    const start = { x: 10.4, y: 20.5, width: 100, height: 40.5 };
    const resizedX = computeRotatedResize(start, 0, 'right', 10, 0);
    assert.equal(resizedX.width, 110);
    assert.equal(resizedX.height, 40.5);
    assert.equal(resizedX.x, 10.4);
    assert.equal(resizedX.y, 20.5);

    const resizedY = computeRotatedResize(start, 0, 'bottom', 0, 10);
    assert.equal(resizedY.width, 100);
    assert.equal(resizedY.x, 10.4);
    assert.equal(resizedY.y, 20.5);
  });

  it('getRotatedResizeCursor 依旋轉角度切換正確的游標方向', () => {
    assert.equal(getRotatedResizeCursor('right', 0), 'ew-resize');
    assert.equal(getRotatedResizeCursor('right', 45), 'nwse-resize');
    assert.equal(getRotatedResizeCursor('right', 90), 'ns-resize');
    assert.equal(getRotatedResizeCursor('right', 135), 'nesw-resize');
    assert.equal(getRotatedResizeCursor('right', -45), 'nesw-resize');
    assert.equal(getRotatedResizeCursor('topLeft', 90), 'nesw-resize');
  });
});

describe('形狀裝飾尺寸分類與同類排序', () => {
  it('formatBadgeSizeKey 格式化整數與小數尺寸並去除多餘 .0', () => {
    assert.equal(formatBadgeSizeKey(90, 54), '90×54');
    assert.equal(formatBadgeSizeKey(85.6, 54.0), '85.6×54');
    assert.equal(formatBadgeSizeKey(70.04, 100.01), '70×100');
  });

  it('isDecoMatchingSize 精確比對尺寸並容忍 0.05mm 誤差', () => {
    const deco = { baseWidth: 85.6, baseHeight: 54 };
    assert.equal(isDecoMatchingSize(deco, 85.6, 54), true);
    assert.equal(isDecoMatchingSize(deco, 85.63, 54.02), true);
    assert.equal(isDecoMatchingSize(deco, 90, 54), false);
    assert.equal(isDecoMatchingSize(deco, 54, 85.6), false);
  });

  it('moveDecoWithinSize 僅交換同尺寸相鄰裝飾且不影響其他尺寸項目', () => {
    const items = [
      { id: 'a1', label: 'A1', baseWidth: 90, baseHeight: 54, elements: [] },
      { id: 'b1', label: 'B1', baseWidth: 70, baseHeight: 100, elements: [] },
      { id: 'a2', label: 'A2', baseWidth: 90, baseHeight: 54, elements: [] },
      { id: 'a3', label: 'A3', baseWidth: 90, baseHeight: 54, elements: [] },
    ];
    const moved = moveDecoWithinSize(items, 'a1', 1);
    assert.deepEqual(
      moved.map((d) => d.id),
      ['a2', 'b1', 'a1', 'a3'],
    );
    const movedUp = moveDecoWithinSize(moved, 'a1', -1);
    assert.deepEqual(
      movedUp.map((d) => d.id),
      ['a1', 'b1', 'a2', 'a3'],
    );
    // 邊界或不存在時回傳原陣列
    assert.equal(moveDecoWithinSize(items, 'a1', -1), items);
    assert.equal(moveDecoWithinSize(items, 'b1', 1), items);
    assert.equal(moveDecoWithinSize(items, 'missing', 1), items);
  });

  it('moveTemplateWithinSize 僅交換同尺寸相鄰模板且不影響其他尺寸模板', () => {
    const mkTpl = (id: string, w: number, h: number) => ({
      id,
      label: id,
      badgeConfig: { ...INITIAL_BADGE_CONFIG, width: w, height: h, elements: [] },
      previewData: {},
    });
    const list = [mkTpl('c1', 90, 54), mkTpl('t1', 180, 130), mkTpl('c2', 90, 54)];
    const moved = moveTemplateWithinSize(list, 'c1', 1);
    assert.deepEqual(
      moved.map((t) => t.id),
      ['c2', 't1', 'c1'],
    );
    assert.equal(moveTemplateWithinSize(list, 't1', 1), list);
    assert.equal(moveTemplateWithinSize(list, 'c1', -1), list);
  });
});

describe('目錄增量 Patch 化簡與合併（規則 1）', () => {
  const makeTpl = (id: string, label: string) => ({
    id,
    label,
    badgeConfig: { ...INITIAL_BADGE_CONFIG, elements: [] },
    previewData: {},
  });
  const makeDeco = (id: string, label: string) => ({
    id,
    label,
    baseWidth: 90,
    baseHeight: 54,
    elements: [createBadgeElement('shape', '矩形', { shapeKind: 'rect', zIndex: 1 })],
  });

  it('單人連續操作化簡：新增後編輯合併、新增後刪除抵銷、編輯後刪除轉刪除', () => {
    let p = createEmptyCatalogPatch();
    assert.equal(isCatalogPatchEmpty(p), true);

    // 新增 X → 再編輯 X
    p = reduceCatalogPatch(p, { type: 'upsertTemplate', item: makeTpl('new-1', '初版'), isNew: true });
    p = reduceCatalogPatch(p, { type: 'upsertTemplate', item: makeTpl('new-1', '修改版'), isNew: false });
    assert.equal(p.addTemplates.length, 1);
    assert.equal(p.addTemplates[0].label, '修改版');
    assert.equal(p.updateTemplates.length, 0);

    // 刪除剛剛新增尚未發布的 X → 抵銷回空
    p = reduceCatalogPatch(p, { type: 'deleteTemplate', id: 'new-1' });
    assert.equal(isCatalogPatchEmpty(p), true);

    // 編輯既有 Y → 改為刪除 Y
    p = reduceCatalogPatch(p, { type: 'upsertTemplate', item: makeTpl('old-y', 'Y改'), isNew: false });
    p = reduceCatalogPatch(p, { type: 'deleteTemplate', id: 'old-y' });
    assert.equal(p.updateTemplates.length, 0);
    assert.deepEqual(p.deleteTemplateIds, ['old-y']);
  });

  it('多人並行合併：不同模板並存、規則 1 編輯已刪項目重新建立並回報、排序保留遠端新增項', () => {
    // 遠端最新狀態：A 已新增 tpl-a、已刪除 tpl-deleted，原有 tpl-1、tpl-2 存在
    const remote = {
      version: 1 as const,
      templates: [makeTpl('tpl-1', '模板1'), makeTpl('tpl-2', '模板2'), makeTpl('tpl-a', 'A新增')],
      shapeDecos: [makeDeco('d1', '裝飾1'), makeDeco('da', 'A裝飾')],
    };

    // B 基於舊快照執行：新增 tpl-b、編輯 tpl-1、編輯已被 A 刪掉的 tpl-deleted、刪除 tpl-2、重排 [tpl-1, tpl-b]
    let patch = createEmptyCatalogPatch();
    patch = reduceCatalogPatch(patch, { type: 'upsertTemplate', item: makeTpl('tpl-b', 'B新增'), isNew: true });
    patch = reduceCatalogPatch(patch, { type: 'upsertTemplate', item: makeTpl('tpl-1', '模板1-B改'), isNew: false });
    patch = reduceCatalogPatch(patch, { type: 'upsertTemplate', item: makeTpl('tpl-deleted', '已刪但B有改'), isNew: false });
    patch = reduceCatalogPatch(patch, { type: 'deleteTemplate', id: 'tpl-2' });
    patch = reduceCatalogPatch(patch, { type: 'deleteTemplate', id: 'already-gone' });
    patch = reduceCatalogPatch(patch, { type: 'reorderTemplates', ids: ['tpl-1', 'tpl-b'] });
    patch = reduceCatalogPatch(patch, { type: 'upsertDeco', item: makeDeco('db', 'B裝飾'), isNew: true });

    const { catalog, recreatedLabels } = applyCatalogPatch(remote, patch);
    // tpl-1 更新、tpl-b 新增、tpl-a（遠端新增）保留附在後方、tpl-deleted 依規則 1 重建、tpl-2 已刪除
    assert.deepEqual(
      catalog.templates.map((t) => `${t.id}:${t.label}`),
      ['tpl-1:模板1-B改', 'tpl-b:B新增', 'tpl-a:A新增', 'tpl-deleted:已刪但B有改'],
    );
    assert.deepEqual(recreatedLabels, ['已刪但B有改']);
    assert.deepEqual(
      catalog.shapeDecos.map((d) => d.id),
      ['d1', 'da', 'db'],
    );
  });
});

describe('常用圖片庫解析與預覽路徑', () => {
  it('parseImageLibraryJson 過濾非法檔名（防路徑穿越）與重複 ID，並相容舊格式缺省 backgrounds', () => {
    const parsed = parseImageLibraryJson({
      version: 1,
      images: [
        { id: 'img-1', label: '大會 Logo', file: 'img-1.png', width: 200, height: 100 },
        { id: 'img-1', label: '重複 ID', file: 'img-dup.png', width: 50, height: 50 },
        { id: 'img-bad', label: '路徑穿越', file: '../secret.png', width: 50, height: 50 },
        { id: 'img-bad2', label: '非法副檔名', file: 'evil.html', width: 50, height: 50 },
      ],
      backgrounds: [
        { id: 'bg-1', label: '水彩底紋', file: 'bg-1.webp', width: 1080, height: 648 },
        { id: 'bg-1', label: '重複背景', file: 'bg-dup.webp', width: 1080, height: 648 },
        { id: 'bg-bad', label: '非法路徑', file: '../bg.png', width: 1080, height: 648 },
      ],
    });
    assert.equal(parsed.images.length, 1);
    assert.equal(parsed.images[0].file, 'img-1.png');
    assert.equal(getLibraryImageUrl(parsed.images[0].file), './images/img-1.png');
    assert.equal(parsed.backgrounds.length, 1);
    assert.equal(parsed.backgrounds[0].file, 'bg-1.webp');
    assert.equal(getLibraryImageUrl(parsed.backgrounds[0].file), './images/bg-1.webp');

    // 舊格式未含 backgrounds 時預設為空陣列
    const legacy = parseImageLibraryJson({ version: 1, images: [] });
    assert.deepEqual(legacy.backgrounds, []);
  });

  it('registerRecentImagePreview 讓剛上傳的 ./images/... 立即可解析為 Data URL', () => {
    const url = getLibraryImageUrl('img-fresh.png');
    assert.equal(resolveImageUrl(url), './images/img-fresh.png');
    registerRecentImagePreview('img-fresh.png', 'data:image/png;base64,AAA');
    assert.equal(resolveImageUrl(url), 'data:image/png;base64,AAA');
    // 非圖庫路徑不受影響
    assert.equal(resolveImageUrl('data:image/png;base64,BBB'), 'data:image/png;base64,BBB');
  });

  it('背景左右／上下翻轉於 getBackgroundStyles 與 parseTemplateJson 正確保留', () => {
    const base = { ...INITIAL_BADGE_CONFIG, backgroundImage: './images/bg-1.png' };
    assert.equal(getBackgroundStyles(base).transform, undefined);
    assert.equal(getBackgroundStyles({ ...base, bgFlipX: true }).transform, 'scale(-1, 1)');
    assert.equal(getBackgroundStyles({ ...base, bgFlipY: true }).transform, 'scale(1, -1)');
    assert.equal(
      getBackgroundStyles({ ...base, bgFlipX: true, bgFlipY: true }).transform,
      'scale(-1, -1)',
    );
    const parsed = parseTemplateJson({
      version: 1,
      badgeConfig: { ...base, bgImageName: '藍紋', bgFlipX: true, bgFlipY: true },
    });
    assert.equal(parsed.badgeConfig.bgImageName, '藍紋');
    assert.equal(parsed.badgeConfig.bgFlipX, true);
    assert.equal(parsed.badgeConfig.bgFlipY, true);
  });

  it('圖片色彩調整：亮度／對比／飽和度／色相／反相／重新著色與範本解析', () => {
    assert.equal(normalizeImageAdjust({ brightness: 0, contrast: 0, saturation: 0, hue: 0 }), undefined);
    assert.deepEqual(
      parseImageAdjust({
        brightness: 150,
        contrast: -150,
        saturation: -100,
        hue: 200,
        invert: true,
        recolorMode: 'solid',
        recolorColor: '#2563eb',
      }),
      {
        brightness: 100,
        contrast: -100,
        saturation: -100,
        hue: 180,
        invert: true,
        recolorMode: 'solid',
        recolorColor: '#2563eb',
      },
    );

    const pxDark = new Uint8ClampedArray([100, 150, 200, 255, 50, 60, 70, 0]);
    applyImageAdjustToPixels(pxDark, { brightness: -100 });
    assert.deepEqual(Array.from(pxDark), [0, 0, 0, 255, 50, 60, 70, 0]);

    const pxBright = new Uint8ClampedArray([100, 150, 200, 255]);
    applyImageAdjustToPixels(pxBright, { brightness: 100 });
    assert.deepEqual(Array.from(pxBright), [255, 255, 255, 255]);

    const pxFlat = new Uint8ClampedArray([20, 220, 80, 255]);
    applyImageAdjustToPixels(pxFlat, { contrast: -100 });
    assert.deepEqual(Array.from(pxFlat), [128, 128, 128, 255]);

    const pxGray = new Uint8ClampedArray([255, 0, 0, 255]);
    applyImageAdjustToPixels(pxGray, { saturation: -100 });
    assert.equal(pxGray[0], pxGray[1]);
    assert.equal(pxGray[1], pxGray[2]);

    const pxHue = new Uint8ClampedArray([255, 0, 0, 255]);
    applyImageAdjustToPixels(pxHue, { hue: 120 });
    assert.deepEqual(Array.from(pxHue), [0, 255, 0, 255]);

    const pxInv = new Uint8ClampedArray([10, 20, 30, 180]);
    applyImageAdjustToPixels(pxInv, { invert: true });
    assert.deepEqual(Array.from(pxInv), [245, 235, 225, 180]);

    const pxSolid = new Uint8ClampedArray([10, 20, 30, 128]);
    applyImageAdjustToPixels(pxSolid, { recolorMode: 'solid', recolorColor: '#ff0000' });
    assert.deepEqual(Array.from(pxSolid), [255, 0, 0, 128]);

    // 色調染色（全動態範圍：暗部維持黑、中點映到目標色、亮部維持白）
    const pxTint = new Uint8ClampedArray([0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255]);
    applyImageAdjustToPixels(pxTint, { recolorMode: 'tint', recolorColor: '#0000ff' });
    assert.deepEqual(Array.from(pxTint.slice(0, 4)), [0, 0, 0, 255]);
    assert.ok(pxTint[6] >= 250 && pxTint[4] <= 4, 'midtone should map to target blue');
    assert.deepEqual(Array.from(pxTint.slice(8, 12)), [255, 255, 255, 255]);

    // 色調染色（去背不乾淨的純黑 Logo：96 顆純黑核心 + 3 顆殘留白點 + 10 顆半透明白暈）
    // 中點仍為 0，純黑核心精準映到目標綠 #22c55e，且殘留白點／半透明灰邊仍依分段公式轉換
    const messyLogo = new Uint8ClampedArray((96 + 3 + 10) * 4);
    for (let i = 0; i < 96; i++) messyLogo.set([0, 0, 0, 255], i * 4);
    for (let i = 96; i < 99; i++) messyLogo.set([255, 255, 255, 255], i * 4);
    for (let i = 99; i < 109; i++) messyLogo.set([128, 128, 128, 100], i * 4);
    applyImageAdjustToPixels(messyLogo, { recolorMode: 'tint', recolorColor: '#22c55e' });
    assert.ok(
      Math.abs(messyLogo[0] - 34) <= 2 &&
        Math.abs(messyLogo[1] - 197) <= 2 &&
        Math.abs(messyLogo[2] - 94) <= 2,
      `black core should map to exact #22c55e, got [${messyLogo[0]},${messyLogo[1]},${messyLogo[2]}]`,
    );
    // 殘留純白雜點 (lum=1 > mid=0) 依公式映到純白，半透明灰邊 (lum=0.5) 映到較亮綠且保留 alpha=100
    assert.deepEqual(Array.from(messyLogo.slice(96 * 4, 96 * 4 + 4)), [255, 255, 255, 255]);
    assert.equal(messyLogo[99 * 4 + 3], 100);
    assert.ok(messyLogo[99 * 4 + 1] > messyLogo[1], 'semi-transparent gray fringe should be lighter green');

    // 色調染色（暗紅 → 紅 → 淺紅 → 白 轉綠色：保有 暗綠 → 綠 → 淺綠 → 白 明暗層次）
    const redShades = new Uint8ClampedArray(40 * 4);
    const palette = [
      [127, 29, 29, 255], // 暗紅
      [239, 68, 68, 255], // 正紅
      [252, 165, 165, 255], // 淺紅
      [255, 255, 255, 255], // 白
    ];
    for (let i = 0; i < 40; i++) redShades.set(palette[Math.floor(i / 10)], i * 4);
    applyImageAdjustToPixels(redShades, { recolorMode: 'tint', recolorColor: '#22c55e' });
    const gDark = redShades[0 * 4 + 1];
    const gMid = redShades[10 * 4 + 1];
    const gLight = redShades[20 * 4 + 1];
    const gWhite = redShades[30 * 4 + 1];
    assert.ok(gDark > 20 && gDark < gMid && gMid < gLight && gLight < gWhite && gWhite === 255);
    assert.ok(gDark < 160, `dark red should become dark green (<160), got G=${gDark}`);

    // 色調染色（2D 含透明底的 6×6 圖案：外圈 1px 透明、次圈 1px 不透明白暈毛邊、中央 2×2 純黑核心）
    // 排除 1px 透明鄰居後僅統計中央純黑核心（mid=0），核心精準變綠，不透明白暈毛邊仍平滑保留較亮綠／白
    const w6 = 6;
    const h6 = 6;
    const fringeImg = new Uint8ClampedArray(w6 * h6 * 4);
    for (let y = 0; y < h6; y++) {
      for (let x = 0; x < w6; x++) {
        const idx = (y * w6 + x) * 4;
        if (x === 0 || y === 0 || x === 5 || y === 5) {
          fringeImg.set([0, 0, 0, 0], idx); // 全透明背景
        } else if (x === 1 || y === 1 || x === 4 || y === 4) {
          fringeImg.set([200, 200, 200, 255], idx); // 不透明去背白暈毛邊（佔 12/16 = 75%）
        } else {
          fringeImg.set([2, 2, 2, 255], idx); // 中央 2×2 近黑筆畫核心
        }
      }
    }
    applyImageAdjustToPixels(fringeImg, { recolorMode: 'tint', recolorColor: '#22c55e' }, w6, h6);
    const coreIdx = (2 * w6 + 2) * 4;
    const fringeIdx = (1 * w6 + 2) * 4;
    assert.ok(
      Math.abs(fringeImg[coreIdx] - 34) <= 6 &&
        Math.abs(fringeImg[coreIdx + 1] - 197) <= 6 &&
        Math.abs(fringeImg[coreIdx + 2] - 94) <= 6,
      `core behind 1px opaque fringe should map to #22c55e, got [${fringeImg[coreIdx]},${fringeImg[coreIdx + 1]},${fringeImg[coreIdx + 2]}]`,
    );
    assert.ok(
      fringeImg[fringeIdx + 1] > fringeImg[coreIdx + 1],
      '1px opaque white fringe should still be converted along formula to lighter green',
    );

    // 無全透明像素時不應排除邊緣（即使邊緣是白、中心是黑，仍計入整張圖範圍）
    const opaqueImg = new Uint8ClampedArray(w6 * h6 * 4);
    for (let y = 0; y < h6; y++) {
      for (let x = 0; x < w6; x++) {
        const idx = (y * w6 + x) * 4;
        if (x >= 2 && x <= 3 && y >= 2 && y <= 3) {
          opaqueImg.set([0, 0, 0, 255], idx);
        } else {
          opaqueImg.set([255, 255, 255, 255], idx);
        }
      }
    }
    applyImageAdjustToPixels(opaqueImg, { recolorMode: 'tint', recolorColor: '#22c55e' }, w6, h6);
    assert.deepEqual(Array.from(opaqueImg.slice(coreIdx, coreIdx + 4)), [0, 0, 0, 255]);

    const parsedTpl = parseTemplateJson({
      version: 1,
      badgeConfig: {
        ...INITIAL_BADGE_CONFIG,
        backgroundImage: './images/bg-1.png',
        bgImageAdjust: { brightness: 20, recolorMode: 'tint', recolorColor: '#16a34a' },
        elements: [
          {
            id: 'img-adj-1',
            type: 'image',
            content: 'Logo',
            x: 10,
            y: 10,
            width: 60,
            height: 60,
            imageUrl: './images/img-1.png',
            flipX: true,
            flipY: true,
            imageAdjust: {
              contrast: 30,
              invert: true,
              recolorMode: 'solid',
              recolorColor: '#ffffff',
            },
          },
        ],
      },
    });
    assert.deepEqual(parsedTpl.badgeConfig.bgImageAdjust, {
      brightness: 20,
      recolorMode: 'tint',
      recolorColor: '#16a34a',
    });
    assert.equal(parsedTpl.badgeConfig.elements[0].flipX, true);
    assert.equal(parsedTpl.badgeConfig.elements[0].flipY, true);
    assert.deepEqual(parsedTpl.badgeConfig.elements[0].imageAdjust, {
      contrast: 30,
      invert: true,
      recolorMode: 'solid',
      recolorColor: '#ffffff',
    });
  });
});
