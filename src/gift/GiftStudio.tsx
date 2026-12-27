import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlossomStore } from '../store/useBlossomStore';
import type { MineralThemeId } from '../types/blossom';
import {
  GIFT_FIELD_LIMITS,
  GIFT_LINK_MAX_CHARS,
  GIFT_PRESETS,
  GIFT_PRESET_ORDER,
  buildGiftShareUrl,
  clearStudioDraft,
  createPresetGiftConfig,
  encodeGiftPayload,
  exportGiftJson,
  importGiftJson,
  loadStudioDraft,
  saveStudioDraft,
  validateGiftConfig,
  type GiftConfigV1,
  type GiftIntroKey,
  type GiftPresetId,
} from './giftConfig';

const THEME_OPTIONS: { id: MineralThemeId; label: string }[] = [
  { id: 'amber', label: '晨曦 · 曜金青铜' },
  { id: 'rose', label: '星云粉 · 玫瑰晶' },
  { id: 'ocean', label: '月光蓝 · 冰晶钛' },
];

const INTRO_OPTIONS: { id: GiftIntroKey; label: string }[] = [
  { id: 'parents_en', label: 'To mummy and daddy（双行连笔）' },
  { id: 'for_you', label: 'For You（单行连笔）' },
  { id: 'blossom', label: 'Blossom（经典连笔）' },
];

/**
 * 独立赠礼工坊（/#studio）：
 * - 与收礼态共享同一套实时 3D 机械花与礼品卡引擎，所见即所得
 * - 草稿保存在独立 localStorage 键，绝不污染原版主站或已发出的收礼链接
 */
export function GiftStudio() {
  const syncStudioGift = useBlossomStore((s) => s.syncStudioGift);
  const replayIntro = useBlossomStore((s) => s.replayIntro);
  const skipIntro = useBlossomStore((s) => s.skipIntro);
  const triggerGiftCard = useBlossomStore((s) => s.triggerGiftCard);
  const closeGiftCard = useBlossomStore((s) => s.closeGiftCard);
  const giftCardStage = useBlossomStore((s) => s.giftCardStage);

  const [config, setConfig] = useState<GiftConfigV1>(() => loadStudioDraft() ?? createPresetGiftConfig('parents'));
  const [collapsed, setCollapsed] = useState(false);
  const [shareInfo, setShareInfo] = useState<{
    url: string;
    token: string;
    length: number;
    withinLimit: boolean;
    compressed: boolean;
    error?: string;
  } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string>('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const validation = useMemo(() => validateGiftConfig(config), [config]);

  // 实时同步至 3D 预览引擎与独立工坊草稿
  useEffect(() => {
    syncStudioGift(config);
    saveStudioDraft(config);
  }, [config, syncStudioGift]);

  // 实时编码并计算完整链接长度（严格遵循 <= 1200 字符上限，超限明确阻止）
  useEffect(() => {
    let cancelled = false;
    if (!validation.valid) {
      setShareInfo({
        url: '',
        token: '',
        length: 0,
        withinLimit: false,
        compressed: false,
        error: Object.values(validation.errors)[0],
      });
      return;
    }

    void encodeGiftPayload(config).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setShareInfo({ url: '', token: '', length: 0, withinLimit: false, compressed: false, error: res.message });
        return;
      }
      const base = `${window.location.origin}${window.location.pathname}`;
      const built = buildGiftShareUrl(base, res.token);
      setShareInfo({
        url: built.url,
        token: res.token,
        length: built.length,
        withinLimit: built.withinLimit,
        compressed: res.compressed,
        error: built.withinLimit
          ? undefined
          : `链接长度已达 ${built.length} 字符（上限 ${GIFT_LINK_MAX_CHARS}），请精简正文或铭文后重新生成。`,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [config, validation]);

  const showNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice((cur) => (cur === msg ? '' : cur)), 3200);
  }, []);

  const updateField = useCallback(<K extends keyof GiftConfigV1>(key: K, value: GiftConfigV1[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleSelectPreset = useCallback(
    (preset: GiftPresetId) => {
      closeGiftCard();
      setConfig(createPresetGiftConfig(preset));
      showNotice(`已切换至「${GIFT_PRESETS[preset].label}」通用预设`);
    },
    [closeGiftCard, showNotice],
  );

  const handlePreviewIntro = useCallback(() => {
    closeGiftCard();
    syncStudioGift(config);
    replayIntro();
  }, [closeGiftCard, config, replayIntro, syncStudioGift]);

  const handlePreviewCard = useCallback(() => {
    if (giftCardStage !== 'closed') {
      closeGiftCard();
      window.setTimeout(() => triggerGiftCard(), 60);
      return;
    }
    skipIntro();
    window.setTimeout(() => triggerGiftCard(), 60);
  }, [closeGiftCard, giftCardStage, skipIntro, triggerGiftCard]);

  const handleCopyLink = useCallback(async () => {
    if (!shareInfo || !shareInfo.withinLimit || !shareInfo.url) {
      showNotice(shareInfo?.error ?? '请先修正配置错误。');
      return;
    }
    try {
      await navigator.clipboard.writeText(shareInfo.url);
      showNotice(`已复制专属赠礼链接（${shareInfo.length} 字符）`);
    } catch {
      showNotice('浏览器未授予剪贴板权限，请手动复制下方链接。');
    }
  }, [shareInfo, showNotice]);

  const handleCopyDeployEnv = useCallback(async () => {
    if (!shareInfo || !shareInfo.token) {
      showNotice(shareInfo?.error ?? '请先修正配置错误。');
      return;
    }
    try {
      await navigator.clipboard.writeText(`VITE_GIFT_TOKEN=${shareInfo.token}`);
      showNotice('已复制独立部署环境变量（可直接粘贴到 Cloudflare Pages / Vercel）');
    } catch {
      showNotice('浏览器未授予剪贴板权限，请手动复制 Token。');
    }
  }, [shareInfo, showNotice]);

  const handleOpenPreviewTab = useCallback(() => {
    if (!shareInfo || !shareInfo.withinLimit || !shareInfo.url) return;
    window.open(shareInfo.url, '_blank', 'noopener,noreferrer');
  }, [shareInfo]);

  const handleClearDraft = useCallback(() => {
    clearStudioDraft();
    const fresh = createPresetGiftConfig('parents');
    setConfig(fresh);
    showNotice('已清除本地工坊草稿并重置为默认预设');
  }, [showNotice]);

  const handleExportJson = useCallback(() => {
    const text = exportGiftJson(config);
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `blossom-gift-${config.preset}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('已导出配置 JSON 文件（仅保存在本机）');
  }, [config, showNotice]);

  const handleImportJson = useCallback(
    (file: File | null) => {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const res = importGiftJson(String(reader.result ?? ''));
        if (!res.ok) {
          showNotice(res.message);
          return;
        }
        closeGiftCard();
        setConfig(res.config);
        showNotice('已导入赠礼配置并刷新预览');
      };
      reader.readAsText(file, 'utf-8');
    },
    [closeGiftCard, showNotice],
  );

  const canShare = Boolean(validation.valid && shareInfo?.withinLimit && shareInfo.url);

  return (
    <aside className={`studio-panel ${collapsed ? 'is-collapsed' : ''}`} aria-label="Blossom 赠礼工坊">
      <div className="studio-header">
        <div>
          <div className="studio-brand">BLOSSOM · 赠礼工坊</div>
          <p className="studio-sub">一库多礼 · 纯本地编码生成专属链接</p>
        </div>
        <div className="studio-header-actions">
          <button
            type="button"
            className="studio-mini-btn"
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? '展开面板' : '收起看花'}
          </button>
          <button
            type="button"
            className="studio-mini-btn"
            onClick={() => {
              window.location.hash = '';
            }}
          >
            回原版
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="studio-body">
          {/* 五类对象预设 */}
          <section className="studio-section">
            <div className="studio-label-row">
              <span className="studio-label">对象预设</span>
              <span className="studio-hint">{GIFT_PRESETS[config.preset].summary}</span>
            </div>
            <div className="studio-preset-row">
              {GIFT_PRESET_ORDER.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`studio-chip ${config.preset === id ? 'active' : ''}`}
                  onClick={() => handleSelectPreset(id)}
                >
                  {GIFT_PRESETS[id].label}
                </button>
              ))}
            </div>
          </section>

          {/* 开场字形与光学主题 */}
          <section className="studio-section studio-grid-2">
            <label className="studio-field">
              <span className="studio-label">开场连笔手写</span>
              <select
                className="studio-input"
                value={config.introKey}
                onChange={(e) => updateField('introKey', e.target.value as GiftIntroKey)}
              >
                {INTRO_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="studio-field">
              <span className="studio-label">矿物光学主题</span>
              <select
                className="studio-input"
                value={config.theme}
                onChange={(e) => updateField('theme', e.target.value as MineralThemeId)}
              >
                {THEME_OPTIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </section>

          <section className="studio-section">
            <label className="studio-toggle-row">
              <input
                type="checkbox"
                checked={config.autoDance}
                onChange={(e) => updateField('autoDance', e.target.checked)}
              />
              <span>凝结绽放后自动开启柔和机械律动（可随时停止）</span>
            </label>
          </section>

          {/* 暗号与彩蛋提示 */}
          <section className="studio-section">
            <label className="studio-field">
              <span className="studio-label-row">
                <span className="studio-label">底部彩蛋提示语 *</span>
                <span className="studio-count">
                  {[...config.clueText].length}/{GIFT_FIELD_LIMITS.clueText}
                </span>
              </span>
              <input
                className="studio-input"
                type="text"
                value={config.clueText}
                maxLength={GIFT_FIELD_LIMITS.clueText + 4}
                onChange={(e) => updateField('clueText', e.target.value)}
                placeholder="对着屏幕说暗号即可解锁彩蛋"
              />
              {validation.errors.clueText && <span className="studio-err">{validation.errors.clueText}</span>}
            </label>

            <label className="studio-field">
              <span className="studio-label-row">
                <span className="studio-label">语音彩蛋暗号（留空则仅点触火漆开启）</span>
                <span className="studio-count">
                  {[...config.passphrase].length}/{GIFT_FIELD_LIMITS.passphrase}
                </span>
              </span>
              <input
                className="studio-input"
                type="text"
                value={config.passphrase}
                maxLength={GIFT_FIELD_LIMITS.passphrase + 2}
                onChange={(e) => updateField('passphrase', e.target.value)}
                placeholder="例如 2–4 字专属暗号"
              />
              {validation.errors.passphrase && <span className="studio-err">{validation.errors.passphrase}</span>}
            </label>
          </section>

          {/* 信笺内容 */}
          <section className="studio-section">
            <label className="studio-field">
              <span className="studio-label-row">
                <span className="studio-label">信笺行楷主大字 *</span>
                <span className="studio-count">
                  {[...config.letterTitle].length}/{GIFT_FIELD_LIMITS.letterTitle}
                </span>
              </span>
              <input
                className="studio-input"
                type="text"
                value={config.letterTitle}
                maxLength={GIFT_FIELD_LIMITS.letterTitle + 4}
                onChange={(e) => updateField('letterTitle', e.target.value)}
                placeholder="例如 岁岁安康"
              />
              {validation.errors.letterTitle && <span className="studio-err">{validation.errors.letterTitle}</span>}
            </label>

            <label className="studio-field">
              <span className="studio-label-row">
                <span className="studio-label">信笺正文（可选，留空为极简留白风）</span>
                <span className="studio-count">
                  {[...config.letterBody].length}/{GIFT_FIELD_LIMITS.letterBody}
                </span>
              </span>
              <textarea
                className="studio-textarea"
                rows={3}
                value={config.letterBody}
                onChange={(e) => updateField('letterBody', e.target.value)}
                placeholder="留空则只居中展示行楷大字与落款"
              />
              {validation.errors.letterBody && <span className="studio-err">{validation.errors.letterBody}</span>}
            </label>

            <div className="studio-grid-2">
              <label className="studio-field">
                <span className="studio-label-row">
                  <span className="studio-label">落款 *</span>
                  <span className="studio-count">
                    {[...config.signature].length}/{GIFT_FIELD_LIMITS.signature}
                  </span>
                </span>
                <input
                  className="studio-input"
                  type="text"
                  value={config.signature}
                  onChange={(e) => updateField('signature', e.target.value)}
                  placeholder="helloshen007"
                />
                {validation.errors.signature && <span className="studio-err">{validation.errors.signature}</span>}
              </label>

              <label className="studio-field">
                <span className="studio-label-row">
                  <span className="studio-label">日期（可选）</span>
                  <span className="studio-count">
                    {[...config.dateText].length}/{GIFT_FIELD_LIMITS.dateText}
                  </span>
                </span>
                <input
                  className="studio-input"
                  type="text"
                  value={config.dateText}
                  onChange={(e) => updateField('dateText', e.target.value)}
                  placeholder="例如 2026.12"
                />
                {validation.errors.dateText && <span className="studio-err">{validation.errors.dateText}</span>}
              </label>
            </div>

            <label className="studio-field">
              <span className="studio-label-row">
                <span className="studio-label">探索隐藏铭文（透视/探索时浮现，可选）</span>
                <span className="studio-count">
                  {[...config.engraving].length}/{GIFT_FIELD_LIMITS.engraving}
                </span>
              </span>
              <input
                className="studio-input"
                type="text"
                value={config.engraving}
                onChange={(e) => updateField('engraving', e.target.value)}
                placeholder="例如 谨呈致意 · helloshen007"
              />
              {validation.errors.engraving && <span className="studio-err">{validation.errors.engraving}</span>}
            </label>
          </section>

          {/* 实时试演控制 */}
          <section className="studio-section">
            <div className="studio-btn-row">
              <button type="button" className="studio-action-btn" onClick={handlePreviewIntro}>
                预览开场手写
              </button>
              <button type="button" className="studio-action-btn" onClick={handlePreviewCard}>
                预览信封拆封
              </button>
            </div>
          </section>

          {/* 链接生成与长度安全监控 */}
          <section className="studio-section studio-share-box">
            <div className="studio-label-row">
              <span className="studio-label">专属分享链接</span>
              <span
                className={`studio-len-badge ${
                  shareInfo && !shareInfo.withinLimit ? 'over-limit' : 'ok'
                }`}
              >
                {shareInfo ? `${shareInfo.length} / ${GIFT_LINK_MAX_CHARS} 字符` : '计算中…'}
              </span>
            </div>

            {shareInfo?.error ? (
              <p className="studio-err">{shareInfo.error}</p>
            ) : (
              <input
                className="studio-input studio-url-preview"
                type="text"
                readOnly
                value={shareInfo?.url ?? ''}
                onFocus={(e) => e.currentTarget.select()}
              />
            )}

            <div className="studio-btn-row">
              <button
                type="button"
                className="studio-primary-btn"
                disabled={!canShare}
                onClick={() => void handleCopyLink()}
              >
                复制专属链接
              </button>
              <button
                type="button"
                className="studio-action-btn"
                disabled={!canShare}
                onClick={handleOpenPreviewTab}
              >
                新窗口验证
              </button>
            </div>

            <button
              type="button"
              className="studio-action-btn"
              disabled={!canShare}
              onClick={() => void handleCopyDeployEnv()}
            >
              复制独立部署变量（VITE_GIFT_TOKEN）
            </button>

            <p className="studio-privacy-note">
              说明：当前为非敏感祝福的「仪式暗号」模式，URL Hash 与短暗号不构成真正加密访问控制；如需干净独立网址，可复制上方部署变量至 Cloudflare Pages / Vercel，公开仓库 0 私密入库。
            </p>
          </section>

          {/* 草稿与配置导入导出 */}
          <section className="studio-section studio-utility-row">
            <button type="button" className="studio-mini-btn" onClick={handleExportJson}>
              导出 JSON
            </button>
            <button
              type="button"
              className="studio-mini-btn"
              onClick={() => importInputRef.current?.click()}
            >
              导入 JSON
            </button>
            <button type="button" className="studio-mini-btn danger" onClick={handleClearDraft}>
              清除草稿
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => {
                handleImportJson(e.target.files?.[0] ?? null);
                e.currentTarget.value = '';
              }}
            />
          </section>

          {statusNotice && <div className="studio-toast">{statusNotice}</div>}
        </div>
      )}
    </aside>
  );
}
