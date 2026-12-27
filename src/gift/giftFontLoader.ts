/**
 * 行楷字体按需加载器：
 * - 原版主站（/）永远不调用，确保零首屏体积与加载拖慢
 * - 仅在进入收礼态（#gift=）或赠礼工坊（#studio）时按需加载本地合法 SIL OFL 开源毛笔行楷字体
 * - 加载失败或字符超出字集时自动回退至 STKaiti / KaiTi / FangSong，绝不出现缺字方框
 */

let loadPromise: Promise<boolean> | null = null;

export function ensureXingkaiFontLoaded(): Promise<boolean> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') {
    return Promise.resolve(false);
  }
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      const face = new FontFace(
        'BlossomXingkai',
        "url('./fonts/MaShanZheng-Regular.ttf') format('truetype')",
        {
          style: 'normal',
          weight: '400',
          display: 'swap',
        },
      );
      const loaded = await face.load();
      document.fonts.add(loaded);
      return true;
    } catch {
      return false;
    }
  })();

  return loadPromise;
}
