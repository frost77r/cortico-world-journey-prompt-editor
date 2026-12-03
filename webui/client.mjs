/**
 * Coopanion WebUI 极简只读优先面板：
 * 所有提示词修改、预览对比、多模型方案维护与回滚均可由伴侣通过工具直接完成，
 * 界面保持干净克制，方便主人随时一眼查看当前生效状态、各模型方案与变更记录。
 */

const FIELD_META = [
  { key: 'imageStyle', label: '默认画风', emptyHint: '留空（使用默认真实旅行摄影）' },
  { key: 'imageCast', label: '出镜角色描述', emptyHint: '留空（画面不含出镜角色）' },
  { key: 'imageStyleCast', label: '出镜专属画风', emptyHint: '留空（自动回退使用默认画风）' },
];

function formatTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatFullTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function actionInfo(action) {
  switch (action) {
    case 'save': return { label: 'Coo 保存修改', cls: 'jpe-tag jpe-tag-accent' };
    case 'profile-create': return { label: '新建模型方案', cls: 'jpe-tag jpe-tag-accent' };
    case 'profile-edit': return { label: '修改方案提示词', cls: 'jpe-tag jpe-tag-accent' };
    case 'profile-sync': return { label: '同步方案提示词', cls: 'jpe-tag jpe-tag-accent' };
    case 'profile-apply': return { label: '切换模型方案', cls: 'jpe-tag jpe-tag-ok' };
    case 'auto-switch': return { label: '随模型自动切换', cls: 'jpe-tag jpe-tag-ok' };
    case 'rollback': return { label: '回滚恢复', cls: 'jpe-tag jpe-tag-warn' };
    default: return { label: action || '变更', cls: 'jpe-tag' };
  }
}

function makeTag(ui, text, cls = 'jpe-tag', withDot = false) {
  const el = ui.h('span', cls);
  if (withDot) el.appendChild(ui.h('span', 'jpe-dot'));
  el.appendChild(document.createTextNode(text));
  return el;
}

function renderFieldCard(ui, meta, value) {
  const card = ui.h('div', 'jpe-field-card');
  const head = ui.h('div', 'jpe-field-head');

  const title = ui.h('div', 'jpe-field-title');
  title.appendChild(document.createTextNode(meta.label));
  title.appendChild(ui.h('span', 'jpe-field-key', meta.key));

  const right = ui.h('div', 'jpe-field-meta');
  const text = typeof value === 'string' ? value : '';
  right.appendChild(ui.h('span', null, text ? `${text.length} 字` : '未设置'));

  const body = ui.h('p', 'jpe-field-body');
  if (!text) {
    body.textContent = meta.emptyHint;
    body.classList.add('is-empty');
  } else {
    body.textContent = text;
    if (text.length > 140 || text.includes('\n')) {
      body.classList.add('is-clamped');
      const toggle = ui.h('button', 'jpe-link-btn', '展开全文');
      toggle.type = 'button';
      toggle.addEventListener('click', () => {
        const clamped = body.classList.toggle('is-clamped');
        toggle.textContent = clamped ? '展开全文' : '收起';
      });
      right.appendChild(toggle);
    }
  }

  head.append(title, right);
  card.append(head, body);
  return card;
}

function renderProfileDrawerBody(ui, profile, diffInfo, onApply) {
  const wrap = ui.h('div', 'jpe-drawer');

  const metaBlock = ui.h('div', 'jpe-drawer-block');
  metaBlock.append(
    ui.h('div', 'jpe-drawer-label', `匹配规则：${profile.matchDescription}`),
    ui.h('div', 'jpe-drawer-text', profile.note || `方案 ID：${profile.profileId || profile.id} · 更新于 ${formatFullTime(profile.updatedAt)}`),
  );
  wrap.appendChild(metaBlock);

  for (const meta of FIELD_META) {
    const val = profile.fields?.[meta.key] ?? '';
    const block = ui.h('div', 'jpe-drawer-block');
    block.append(
      ui.h('div', 'jpe-drawer-label', `${meta.label} (${meta.key})`),
      ui.h('p', 'jpe-drawer-text', val || meta.emptyHint),
    );
    wrap.appendChild(block);
  }

  if (diffInfo?.hasChanges && Array.isArray(diffInfo.changes) && diffInfo.changes.length) {
    const diffSec = ui.h('div', 'jpe-drawer-block');
    diffSec.appendChild(ui.h('div', 'jpe-drawer-label', '与当前生效配置的差异'));
    for (const c of diffInfo.changes) {
      diffSec.append(
        ui.h('div', 'jpe-hist-sub', c.label),
        ui.h('div', 'jpe-diff-before', `当前：${c.before || '（空）'}`),
        ui.h('div', 'jpe-diff-after', `方案：${c.after || '（空）'}`),
      );
    }
    wrap.appendChild(diffSec);
  }

  if (onApply && diffInfo?.hasChanges) {
    const foot = ui.h('div', 'jpe-drawer-foot');
    foot.appendChild(ui.button('应用此方案', { variant: 'primary', size: 'sm', onClick: onApply }));
    wrap.appendChild(foot);
  }

  return wrap;
}

function renderSnapshotDrawerBody(ui, detail, onRollback) {
  const wrap = ui.h('div', 'jpe-drawer');
  const snap = detail.snapshot;
  const info = actionInfo(snap.action);

  const meta = ui.h('div', 'jpe-drawer-block');
  meta.append(
    ui.h('div', 'jpe-drawer-label', `${info.label} · ${formatFullTime(snap.createdAt)}`),
    ui.h('div', 'jpe-drawer-text', [
      snap.profileName ? `方案 · ${snap.profileName}` : '',
      snap.modelLabel ? `当时模型：${snap.modelLabel}` : '',
      snap.reason ? `说明：${snap.reason}` : '',
      `快照 ID：${snap.id}`,
    ].filter(Boolean).join('\n')),
  );
  wrap.appendChild(meta);

  const changed = new Set(snap.changedFields || []);
  for (const metaField of FIELD_META) {
    if (changed.size > 0 && !changed.has(metaField.key)) continue;
    const beforeVal = snap.before?.[metaField.key] ?? '';
    const afterVal = snap.after?.[metaField.key] ?? '';
    const block = ui.h('div', 'jpe-drawer-block');
    block.append(
      ui.h('div', 'jpe-drawer-label', `${metaField.label} (${metaField.key})`),
      ui.h('div', 'jpe-diff-before', `修改前：${beforeVal || '（空）'}`),
      ui.h('div', 'jpe-diff-after', `修改后：${afterVal || '（空）'}`),
    );
    wrap.appendChild(block);
  }

  if (onRollback && detail.canRollback !== false) {
    const foot = ui.h('div', 'jpe-drawer-foot');
    foot.append(
      ui.button('恢复到修改前', { size: 'sm', onClick: () => onRollback('before') }),
      ui.button('恢复到修改后', { size: 'sm', onClick: () => onRollback('after') }),
    );
    wrap.appendChild(foot);
  }

  return wrap;
}

const profilesPanel = {
  async mount(ctx) {
    const { ui, root } = ctx;
    const wrap = ui.h('div', 'jpe-wrap');
    root.appendChild(wrap);

    const hero = ui.h('div', 'jpe-hero');
    const currentSec = ui.h('details', 'jpe-module-card');
    const profilesSec = ui.h('div');
    wrap.append(hero, currentSec, profilesSec);

    async function openProfileDetail(p) {
      let drawerHandle = null;
      try {
        const res = await ctx.invoke('profileDetail', [{ profileId: p.profileId }]);
        const body = renderProfileDrawerBody(
          ui,
          res.profile,
          res.diffAgainstActive,
          async () => {
            const ok = await ui.confirm({
              title: `切换到方案「${p.name}」？`,
              body: '切换前会自动备份当前提示词，之后随时可以让 Coo 回滚。',
            });
            if (!ok) return;
            try {
              const applied = await ctx.invoke('applyProfile', [{ profileId: p.profileId }]);
              drawerHandle?.dispose();
              ui.toast(applied.note || applied.message || '已切换方案', 'ok');
              await reload();
              await ctx.refresh();
            } catch (err) {
              ui.toast(err instanceof Error ? err.message : String(err), 'bad');
            }
          },
        );
        drawerHandle = ui.drawer(p.name, body);
      } catch (err) {
        ui.toast(err instanceof Error ? err.message : String(err), 'bad');
      }
    }

    async function reload() {
      try {
        const { state, profiles } = await ctx.invoke('overview', []);
        const backend = state.activeBackend || {};
        const matched = state.matchedProfile;

        const top = ui.h('div', 'jpe-hero-top');
        const summary = ui.h('div');
        summary.append(ui.h('div', 'jpe-hero-title', backend.effectiveModel || backend.displayLabel || '未配置生图模型'));
        if (matched) summary.append(ui.h('div', 'jpe-hero-sub', `匹配方案：${matched.name}${matched.inSync ? ' · 已生效' : ' · 待应用'}`));
        top.append(summary, ui.button('刷新', { size: 'sm', onClick: () => void reload() }));
        hero.replaceChildren(top);

        // 2. 当前生效三项提示词
        currentSec.innerHTML = '';
        const fieldsBox = ui.h('div', 'jpe-fields');
        for (const meta of FIELD_META) {
          fieldsBox.appendChild(renderFieldCard(ui, meta, state.fields?.[meta.key] ?? ''));
        }
        currentSec.append(ui.h('summary', '', '查看原三项提示词'), fieldsBox);

        // 3. 多模型方案卡片
        profilesSec.innerHTML = '';
        const profHead = ui.h('div', 'jpe-sec-head');
        profHead.append(
          ui.h('div', 'jpe-sec-title', `多模型提示词方案（${profiles.length}）`),
        );
        profilesSec.appendChild(profHead);

        if (!profiles.length) {
          profilesSec.appendChild(
            ui.h('div', 'jpe-empty', '暂无模型方案'),
          );
        } else {
          const grid = ui.h('div', 'jpe-grid');
          for (const p of profiles) {
            const isActive = Boolean(p.isBestMatch && p.inSyncWithActive);
            const card = ui.h('div', `jpe-profile-card${isActive ? ' is-active' : ''}`);

            const head = ui.h('div', 'jpe-profile-head');
            const titleWrap = ui.h('div');
            titleWrap.append(
              ui.h('div', 'jpe-profile-name', p.name),
              ui.h('div', 'jpe-profile-rule', p.matchDescription),
            );
            const statusTag = p.isBestMatch
              ? makeTag(ui, p.inSyncWithActive ? '当前生效' : '命中 · 有差异', p.inSyncWithActive ? 'jpe-tag jpe-tag-ok' : 'jpe-tag jpe-tag-warn')
              : makeTag(ui, p.autoMatchEnabled ? '其他模型' : '手动方案');
            head.append(titleWrap, statusTag);

            const foot = ui.h('div', 'jpe-profile-foot');
            foot.append(
              ui.h('span', 'jpe-profile-time', `更新于 ${formatTime(p.updatedAt)}`),
              ui.button('查看详情', { size: 'sm', onClick: () => void openProfileDetail(p) }),
            );

            card.append(head);
            card.appendChild(foot);
            grid.appendChild(card);
          }
          profilesSec.appendChild(grid);
        }
      } catch (err) {
        hero.innerHTML = '';
        hero.appendChild(ui.msgline(err instanceof Error ? err.message : String(err), true));
      }
    }

    await reload();
  },
};

const historyPanel = {
  async mount(ctx) {
    const { ui, root } = ctx;
    const wrap = ui.h('div', 'jpe-wrap');
    root.appendChild(wrap);

    const head = ui.h('div', 'jpe-sec-head');
    const title = ui.h('div', 'jpe-sec-title', '变更记录');
    const refreshBtn = ui.button('刷新', { size: 'sm', onClick: () => void reload() });
    head.append(title, refreshBtn);

    const listHost = ui.h('div', 'jpe-timeline');
    const limit = 8;
    let offset = 0;
    const previous = ui.button('上一页', { size: 'sm', onClick: () => { offset -= limit; void reload(); } });
    const next = ui.button('下一页', { size: 'sm', onClick: () => { offset += limit; void reload(); } });
    const pager = ui.h('div', 'jpe-module-row');
    pager.append(previous, next);
    pager.hidden = true;
    wrap.append(head, listHost, pager);

    async function openDetail(snapshotId) {
      let drawerHandle = null;
      try {
        const detail = await ctx.invoke('historyDetail', [{ snapshotId }]);
        const body = renderSnapshotDrawerBody(ui, detail, async (target) => {
          const label = target === 'after' ? '修改后' : '修改前';
          const ok = await ui.confirm({
            title: `恢复到这条记录的「${label}」状态？`,
            body: '恢复前会自动备份当前配置，不会丢失任何内容。',
          });
          if (!ok) return;
          try {
            const res = await ctx.invoke('rollback', [{ snapshotId, target }]);
            drawerHandle?.dispose();
            ui.toast(res.note || res.message || '已恢复', 'ok');
            await reload();
            await ctx.refresh();
          } catch (err) {
            ui.toast(err instanceof Error ? err.message : String(err), 'bad');
          }
        });
        drawerHandle = ui.drawer('变更前后对比', body);
      } catch (err) {
        ui.toast(err instanceof Error ? err.message : String(err), 'bad');
      }
    }

    async function reload() {
      try {
        const res = await ctx.invoke('historyList', [{ limit, offset }]);
        title.textContent = `变更记录（${res.total}）`;
        if (offset > 0 && offset >= res.total) {
          offset = Math.max(0, Math.floor((res.total - 1) / limit) * limit);
          await reload();
          return;
        }
        pager.hidden = res.total <= limit;
        previous.disabled = offset === 0;
        next.disabled = offset + limit >= res.total;
        listHost.innerHTML = '';

        if (!res.snapshots.length) {
          listHost.appendChild(ui.h('div', 'jpe-empty', '暂无变更记录'));
          return;
        }

        for (const item of res.snapshots) {
          const card = ui.h('div', 'jpe-hist-card');
          const main = ui.h('div', 'jpe-hist-main');

          const top = ui.h('div', 'jpe-hist-top');
          const info = actionInfo(item.action);
          top.append(
            makeTag(ui, info.label, info.cls),
            ui.h('span', 'jpe-hist-time', formatFullTime(item.createdAt)),
          );
          if (item.modelLabel) {
            top.appendChild(makeTag(ui, item.modelLabel));
          }

          main.appendChild(top);
          if (item.profileName || item.reason) {
            main.appendChild(ui.h('div', 'jpe-hist-reason', item.profileName || item.reason));
          }
          const detailBtn = ui.button('查看对比', { size: 'sm', onClick: () => void openDetail(item.snapshotId) });
          card.append(main, detailBtn);
          listHost.appendChild(card);
        }
      } catch (err) {
        listHost.innerHTML = '';
        listHost.appendChild(ui.msgline(err instanceof Error ? err.message : String(err), true));
      }
    }

    await reload();
  },
};

const categoryNames = { identity: '固定身份', variation: '自由变化', presentation: '画面表现', quality: '质量保护' };
const modeNames = { fixed: '固定内容', scene: '场景自动', random: '随机候选', disabled: '禁用' };
const scopeNames = { all: '所有照片', character: '有人出镜', landscape: '纯风景' };

const modulesPanel = {
  async mount(ctx) {
    const { ui, root } = ctx;
    const wrap = ui.h('div', 'jpe-wrap jpe-modules');
    root.append(wrap);
    const invoke = (name, args = {}) => ctx.invoke(name, [args]);
    const row = () => ui.h('div', 'jpe-module-row');
    const input = (tag = 'input') => ui.h(tag, 'jpe-module-input');
    const label = (text, control) => {
      const node = ui.h('label', 'jpe-module-label');
      node.append(ui.h('span', '', text), control);
      return node;
    };
    const options = (values) => {
      const select = input('select');
      for (const [value, text] of Object.entries(values)) {
        const option = ui.h('option', '', text);
        option.value = value;
        select.append(option);
      }
      return select;
    };
    const button = (title, onClick, variant) => ui.button(title, { size: 'sm', onClick, variant });
    const status = ui.h('div', 'jpe-module-status');
    status.setAttribute('aria-live', 'polite');
    const toolbar = ui.h('div', 'jpe-workbench-header');
    const intro = ui.h('div', 'jpe-workbench-intro');
    intro.append(ui.h('h2', 'jpe-workbench-title', '提示词工作台'), status);
    const headerActions = row();
    const editJump = ui.button('编辑模块', { size: 'sm', onClick: () => {
      advanced.open = true;
      advancedHeading.focus();
      advanced.scrollIntoView({ block: 'start' });
    } });
    toolbar.append(intro, headerActions);
    const list = ui.h('div', 'jpe-module-list');
    const editor = ui.h('section', 'jpe-module-editor');
    const controls = row();
    const templatesRow = row();
    const previewCard = ui.h('section', 'jpe-preview');
    const previewTop = ui.h('div', 'jpe-preview-controls');
    const count = ui.h('span', 'jpe-preview-status');
    count.setAttribute('aria-live', 'polite');
    const output = input('textarea');
    output.readOnly = true;
    output.rows = 10;
    output.setAttribute('aria-label', '正向提示词');
    const previewText = ui.h('div', 'jpe-preview-text');
    const previewHeading = ui.h('div', 'jpe-proof-heading');
    previewHeading.append(ui.h('h3', 'jpe-preview-label', '最终提示词'), count);
    previewText.append(previewHeading, output);
    previewCard.append(previewText, previewTop);
    const advanced = ui.h('details', 'jpe-module-advanced');
    const manual = row();
    manual.classList.add('jpe-manual-controls');
    const layout = ui.h('div', 'jpe-editor-layout');
    const library = ui.h('div', 'jpe-module-library');
    library.append(controls, list);
    layout.append(library, editor);
    const management = ui.h('details', 'jpe-module-management');
    management.append(ui.h('summary', '', '模板与导入导出'), templatesRow);
    const advancedHeading = ui.h('summary', '', '编辑模块');
    advanced.open = true;
    advanced.append(advancedHeading, manual, layout, management);
    wrap.append(toolbar, previewCard, advanced);

    let state;
    let document;
    let request = 0;
    let debounce;
    let dragging = -1;
    let selected = null;
    const cast = input('input');
    const worlds = ui.h('div', 'jpe-worlds');
    worlds.setAttribute('role', 'group');
    worlds.setAttribute('aria-label', '预览 World');
    let target = 'journey';
    for (const [id, name, scene] of [
      ['journey', '大肥鱼环游世界', '旅拍与风景'],
      ['life', '模拟鱼生', '生活照'],
    ]) {
      const pick = ui.h('button', 'jpe-world-option');
      pick.type = 'button';
      pick.dataset.world = id;
      pick.setAttribute('aria-pressed', String(id === target));
      pick.append(ui.h('strong', '', name), ui.h('span', '', scene));
      pick.addEventListener('click', () => {
        if (target === id) return;
        target = id;
        for (const option of worlds.children) {
          option.setAttribute('aria-pressed', String(option === pick));
        }
        change();
      });
      worlds.append(pick);
    }
    cast.type = 'checkbox';
    cast.checked = true;
    const enabled = input('input');
    enabled.type = 'checkbox';
    const strategy = options({ modules: '仅模块', combined: '原三项 + 模块' });
    const model = input();
    model.placeholder = '留空匹配所有模型';
    const category = options({ '': '所有分类', ...categoryNames });
    const template = input('select');
    template.setAttribute('aria-label', '选择已保存的模板');
    const importInput = input();
    importInput.type = 'file';
    importInput.accept = '.json,application/json';
    importInput.hidden = true;

    const report = (error) => { status.textContent = error?.message ?? String(error); };
    const run = (action) => async () => {
      try { await action(); } catch (error) { report(error); }
    };
    const previewActions = row();
    previewActions.append(button('刷新场景', () => change()));
    previewTop.append(ui.h('h3', 'jpe-preview-label', '预览场景'), worlds,
      label('角色出镜', cast), previewActions);
    async function refreshPreview(token) {
      try {
        const result = await invoke('preview', { document, cast: cast.checked, world: target });
        if (token !== request) return;
        output.value = result.prompt;
        count.textContent = `${result.live ? '当前场景' : '示例场景'} · ${Array.from(result.prompt).length} 字符`;
        if (result.live && result.model && result.model !== state.model) count.textContent += ` · ${result.model}`;
        if (result.refs?.length) count.textContent += ` · 参考图 ${result.refs.join('、')}`;
      } catch (error) {
        if (token !== request) return;
        count.textContent = error?.message ?? String(error);
        output.value = '';
      }
    }
    function change() {
      count.textContent = '正在更新预览…';
      clearTimeout(debounce);
      const token = ++request;
      debounce = setTimeout(() => {
        if (wrap.isConnected) void refreshPreview(token);
      }, 280);
    }
    function refreshTemplates() {
      template.replaceChildren(ui.h('option', '', '选择模板'));
      template.firstChild.value = '';
      for (const name of Object.keys(state.templates)) {
        const option = ui.h('option', '', name);
        option.value = name;
        template.append(option);
      }
    }
    function move(from, to) {
      if (from < 0 || to < 0 || to >= document.modules.length || from === to) return;
      const [module] = document.modules.splice(from, 1);
      document.modules.splice(to, 0, module);
      renderList();
      change();
    }
    function renderList() {
      const visible = document.modules.filter((module) => !category.value || category.value === module.category);
      if (!visible.includes(selected)) selected = visible[0] ?? null;
      const scroll = list.scrollTop;
      list.replaceChildren();
      for (const module of visible) {
        const index = document.modules.indexOf(module);
        const item = ui.h('div', 'jpe-module-item');
        const handle = ui.h('span', 'jpe-module-handle', '⠿');
        handle.title = '拖动排序，也可以在右侧使用上移和下移';
        handle.setAttribute('aria-hidden', 'true');
        handle.draggable = true;
        handle.addEventListener('dragstart', (event) => {
          dragging = index;
          event.dataTransfer.setData('text/plain', module.id);
          event.dataTransfer.effectAllowed = 'move';
        });
        handle.addEventListener('dragend', () => { dragging = -1; });
        item.addEventListener('dragover', (event) => { if (dragging >= 0) event.preventDefault(); });
        item.addEventListener('drop', (event) => {
          if (dragging < 0) return;
          event.preventDefault();
          const from = dragging;
          dragging = -1;
          move(from, index);
        });
        const select = ui.h('button', 'jpe-module-pick');
        select.type = 'button';
        select.setAttribute('aria-pressed', String(module === selected));
        const title = ui.h('span', 'jpe-module-pick-name', module.name || module.id);
        const meta = ui.h('span', 'jpe-module-pick-meta', modeNames[module.mode]);
        select.append(title, meta);
        const syncItem = () => {
          const active = module.enabled && module.mode !== 'disabled';
          item.dataset.enabled = String(active);
          item.dataset.category = module.category;
          title.textContent = module.name || module.id;
          meta.textContent = active ? modeNames[module.mode] : '已停用';
        };
        syncItem();
        select.addEventListener('click', () => {
          if (selected === module) return;
          selected = module;
          renderList();
          list.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        });
        item.append(handle, select);
        list.append(item);
        if (selected === module) renderEditor(module, index, syncItem);
      }
      list.scrollTop = scroll;
      if (!selected) editor.replaceChildren(ui.h('p', 'jpe-module-empty', '这一分类还没有模块。'));
    }

    function renderEditor(module, index, syncItem) {
      const title = ui.h('h3', 'jpe-editor-title', module.name || module.id);
      const toggle = input();
      toggle.type = 'checkbox';
      toggle.checked = module.enabled;
      toggle.addEventListener('change', () => {
        module.enabled = toggle.checked;
        syncItem();
        change();
      });
      const header = ui.h('div', 'jpe-editor-header');
      header.append(title, label('启用', toggle));

      const bind = (text, key, control, read = () => control.value) => {
        control.value = module[key];
        control.addEventListener('input', () => {
          module[key] = read();
          title.textContent = module.name || module.id;
          syncItem();
          updateMode();
          change();
        });
        return label(text, control);
      };
      const fields = ui.h('div', 'jpe-editor-fields');
      fields.append(bind('生成模式', 'mode', options(modeNames)), bind('适用范围', 'scope', options(scopeNames)));
      const prompt = input('textarea');
      prompt.rows = 6;
      const promptField = bind('提示词', 'prompt', prompt);
      const candidates = input('textarea');
      candidates.rows = 5;
      candidates.value = module.candidates.join('\n');
      candidates.addEventListener('input', () => {
        module.candidates = candidates.value.split(/\r?\n/);
        change();
      });
      const candidateField = label('随机候选（每行一项）', candidates);
      const variables = ui.h('details', 'jpe-editor-variables');
      variables.append(ui.h('summary', '', '场景变量'),
        ui.h('p', '', '{{city}}、{{place}}、{{weather}}、{{season}}、{{activity}}、{{mood}}、{{date}}、{{time}}、{{subject}}'));
      function updateMode() {
        promptField.hidden = module.mode === 'random';
        candidateField.hidden = module.mode !== 'random';
        variables.hidden = module.mode !== 'scene';
      }
      updateMode();

      const properties = ui.h('details', 'jpe-editor-properties');
      const metadata = ui.h('div', 'jpe-editor-fields');
      const priority = input();
      priority.type = 'number';
      priority.min = '-9999';
      priority.max = '9999';
      metadata.append(bind('名称', 'name', input()), bind('字段标识', 'id', input()),
        bind('分类', 'category', options(categoryNames)), bind('优先级', 'priority', priority, () => priority.valueAsNumber));
      const actions = row();
      const previous = button('上移', () => move(index, index - 1));
      const next = button('下移', () => move(index, index + 1));
      previous.disabled = index === 0;
      next.disabled = index === document.modules.length - 1;
      actions.append(previous, next, button('删除模块', () => {
        document.modules.splice(index, 1);
        selected = null;
        renderList();
        change();
      }, 'danger'));
      properties.append(ui.h('summary', '', '模块属性与排序'), metadata,
        ui.h('p', 'jpe-module-status', '优先级高的模块先拼接。同优先级按列表顺序。'), actions);
      editor.replaceChildren(header, fields, promptField, candidateField, variables, properties);
    }

    function setDocument(value) {
      document = structuredClone(value);
      enabled.checked = document.enabled;
      model.value = document.model;
      strategy.value = document.strategy ?? 'modules';
      selected = null;
      category.value = '';
      renderList();
      change();
    }
    async function reviewAndSave(draft, pendingRevision, baseline = state) {
      const saved = baseline.document;
      if (JSON.stringify(draft) === JSON.stringify(saved)) { status.textContent = '没有需要保存的改动'; return; }
      const reviewedRevision = baseline.revision;
      const before = new Map(saved.modules.map((module) => [module.id, module]));
      const after = new Map(draft.modules.map((module) => [module.id, module]));
      const diff = ui.h('div', 'jpe-module-diff');
      const describeStrategy = (value) => value === 'combined' ? '原三项 + 模块' : '仅模块';
      const settings = [
        ['模块化生图', saved.enabled ? '开启' : '关闭', draft.enabled ? '开启' : '关闭'],
        ['绑定模型', saved.model || '所有模型', draft.model || '所有模型'],
        ['组合模式', describeStrategy(saved.strategy), describeStrategy(draft.strategy)],
      ];
      const settingChanges = settings.filter(([, oldValue, newValue]) => oldValue !== newValue);
      for (const [label, oldValue, newValue] of settingChanges) {
        diff.append(ui.h('p', 'jpe-review-setting', `${label} · ${oldValue} → ${newValue}`));
      }
      if (JSON.stringify([...before.keys()]) !== JSON.stringify([...after.keys()])) {
        const order = ui.h('details', 'jpe-module-card');
        order.append(ui.h('summary', '', '模块顺序变化'),
          ui.h('p', 'jpe-module-diff-text', `原顺序 · ${saved.modules.map(({ name }) => name).join('、')}`),
          ui.h('p', 'jpe-module-diff-text', `新顺序 · ${draft.modules.map(({ name }) => name).join('、')}`));
        diff.append(order);
      }
      const fields = {
        name: ['名称'], id: ['字段标识'], category: ['分类', categoryNames], scope: ['适用范围', scopeNames],
        mode: ['生成模式', modeNames], priority: ['优先级'], enabled: ['状态', { true: '启用', false: '停用' }],
        prompt: ['提示词'], candidates: ['随机候选'],
      };
      const changed = [...new Set([...before.keys(), ...after.keys()])]
        .filter((id) => JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id)));
      for (const id of changed) {
        const a = before.get(id);
        const b = after.get(id);
        const item = ui.h('details', 'jpe-module-card');
        item.open = changed.length === 1;
        item.append(ui.h('summary', '', `${b?.name ?? a.name} · ${!a ? '新增' : !b ? '删除' : '修改'}`));
        for (const [field, [label, names]] of Object.entries(fields)) {
          if (JSON.stringify(a?.[field]) === JSON.stringify(b?.[field])) continue;
          const display = (value) => (Array.isArray(value) ? value.join('\n') : names?.[value] ?? value);
          const pair = ui.h('div', 'jpe-review-pair');
          for (const [className, title, module] of [['before', '修改前', a], ['after', '修改后', b]]) {
            const block = ui.h('div', 'jpe-review-value');
            block.append(ui.h('span', '', title), ui.h('div', `jpe-diff-${className}`, String(display(module?.[field]) ?? '空') || '空'));
            pair.append(block);
          }
          const fieldBlock = ui.h('section', 'jpe-review-field');
          fieldBlock.append(ui.h('h4', '', label), pair);
          item.append(fieldBlock);
        }
        diff.append(item);
      }
      const drawer = ui.drawer('审阅模块配置差异', diff);
      diff.append(button('确认保存此差异', run(async () => {
        const result = await invoke('save', { document: draft, revision: reviewedRevision, pendingRevision });
        state = { ...baseline, revision: result.revision, document: result.document };
        if (pendingRevision) {
          setDocument(result.document);
          reviewButton.textContent = '查看 AI 草稿';
        }
        drawer.dispose();
        status.textContent = result.document.enabled ? '已保存 · 模块已启用' : '已保存 · 模块未启用';
      }), 'primary'));
      if (pendingRevision) diff.append(button('丢弃草稿', run(async () => {
        if (!await ui.confirm({ title: '丢弃此 AI 草稿？' })) return;
        await invoke('discardPending', { revision: pendingRevision });
        reviewButton.textContent = '查看 AI 草稿';
        drawer.dispose();
        status.textContent = '草稿已丢弃';
      })));
    }
    const save = button('审阅并保存', run(async () => reviewAndSave(await invoke('validate', { document }))), 'primary');
    const reviewButton = button('查看 AI 草稿', run(async () => {
      const fresh = await invoke('load');
      if (!fresh.pending) {
        reviewButton.textContent = '查看 AI 草稿';
        status.textContent = '暂无待审阅的 AI 草稿';
        return;
      }
      if (fresh.pending.base !== fresh.reviewRevision) throw new Error('原配置已变化，请让 AI 重新起草');
      await reviewAndSave(fresh.pending.document, fresh.pending.revision, fresh);
    }), 'primary');
    headerActions.append(editJump, reviewButton);
    manual.append(save, button('载入上一版', run(async () => setDocument(await invoke('previous')))));
    templatesRow.append(button('恢复默认草稿', run(async () => setDocument(await invoke('defaults')))),
      button('导入', () => importInput.click()), button('导出', run(async () => {
        const data = await invoke('validate', { document });
        const link = ui.h('a');
        link.download = 'journey-prompt-modules.json';
        link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 0);
      })), importInput);
    const templateName = input();
    templateName.placeholder = '模板名称';
    templatesRow.append(label('已保存模板', template), button('载入模板', () => {
      if (Object.hasOwn(state.templates, template.value)) setDocument(state.templates[template.value]);
    }), button('删除模板', run(async () => {
      if (!Object.hasOwn(state.templates, template.value)) return;
      if (!await ui.confirm({ title: '删除此模板？', body: template.value })) return;
      state.templates = await invoke('template', { name: template.value, remove: true });
      refreshTemplates();
    })), label('新模板名称', templateName), button('另存模板', run(async () => {
      if (Object.hasOwn(state.templates, templateName.value.trim()) &&
          !await ui.confirm({ title: '覆盖已有模板？', body: templateName.value.trim() })) return;
      state.templates = await invoke('template', { name: templateName.value, document });
      refreshTemplates();
      status.textContent = '模板已保存';
    })));
    controls.append(label('模块分类', category), button('新增', () => {
      if (document.modules.length >= 256) { status.textContent = '最多 256 项'; return; }
      let serial = 1;
      while (document.modules.some((module) => module.id === `custom${serial}`)) serial++;
      const item = { id: `custom${serial}`, name: '自定义字段', category: category.value || 'variation',
        scope: 'all', mode: 'scene', enabled: true, priority: 0, prompt: '', candidates: [] };
      document.modules.push(item);
      selected = item;
      renderList();
      list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
      change();
    }));
    category.addEventListener('change', renderList);
    enabled.addEventListener('change', () => { document.enabled = enabled.checked; change(); });
    strategy.addEventListener('change', () => { document.strategy = strategy.value; change(); });
    model.addEventListener('input', () => { document.model = model.value; change(); });
    cast.addEventListener('change', change);
    importInput.addEventListener('change', run(async () => {
      const file = importInput.files[0];
      importInput.value = '';
      if (!file) return;
      if (file.size > 500_000) throw new Error('导入文件过大');
      setDocument(await invoke('validate', { document: JSON.parse(await file.text()) }));
      status.textContent = '已导入草稿';
    }));
    try {
      wrap.inert = true;
      state = await invoke('load');
      refreshTemplates();
      setDocument(state.document);
      if (state.pending) reviewButton.textContent = '审阅 AI 草稿';
      status.textContent = `已发布 · ${state.document.modules.length} 个公共模块`;
    } catch (error) {
      report(error);
      return;
    }
    wrap.inert = false;
  },
};


const referenceLibraryPanel = {
  async mount(ctx) {
    const { root, ui } = ctx;
    const labels = { characters: '角色', outfits: '服装', scenes: '场景', props: '道具' };
    const el = (tag, text = '') => ui.h(tag, '', text);
    const wrap = ui.h('div', 'jpe-wrap jpe-references');
    const filter = ui.h('div', 'jpe-library-filter');
    filter.setAttribute('role', 'group');
    filter.setAttribute('aria-label', '素材分类');
    let selectedCategory = '';
    const category = el('select');
    for (const [key, title] of Object.entries({ '': '全部素材', ...labels })) {
      const choice = el('button', title);
      choice.type = 'button';
      choice.dataset.category = key;
      choice.setAttribute('aria-pressed', String(key === selectedCategory));
      choice.addEventListener('click', () => {
        selectedCategory = key;
        for (const option of filter.children) option.setAttribute('aria-pressed', String(option === choice));
        draw();
      });
      filter.append(choice);
      if (key) {
        const option = el('option', title);
        option.value = key;
        category.append(option);
      }
    }
    const status = el('p');
    status.setAttribute('role', 'status');
    const list = ui.h('div', 'jpe-reference-grid');
    const details = el('details');
    const caption = el('summary', '添加素材');
    const form = el('form');
    const name = el('input');
    name.required = true;
    const appearance = el('textarea');
    appearance.rows = 3;
    const imageFiles = el('input');
    imageFiles.type = 'file';
    imageFiles.accept = 'image/png,image/jpeg,image/webp';
    imageFiles.multiple = true;
    const labeled = (title, input) => {
      const label = el('label');
      label.append(el('span', title), input);
      return label;
    };
    const save = el('button', '保存素材');
    save.className = 'btn primary';
    save.type = 'submit';
    form.append(labeled('分类', category), labeled('名称', name), labeled('外观描述', appearance),
      labeled('参考图', imageFiles), save);
    details.append(caption, form);
    const heading = ui.h('div', 'jpe-workbench-header');
    const intro = ui.h('div', 'jpe-workbench-intro');
    intro.append(ui.h('h2', 'jpe-workbench-title', '参考素材'), status);
    const actions = ui.h('div', 'jpe-library-actions');
    heading.append(intro, actions);
    const gallery = ui.h('section', 'jpe-gallery');
    gallery.append(filter, list);
    wrap.append(heading, details, gallery);
    root.append(wrap);
    let entries = [];
    let current = null;
    const draw = () => {
      list.replaceChildren();
      const visible = entries.filter(item => !selectedCategory || item.category === selectedCategory);
      for (const item of visible) {
        const card = ui.h('article', 'jpe-module-card');
        card.dataset.category = item.category;
        const img = el('img');
        const src = item.imagePreviews?.[0];
        if (typeof src === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(src)) {
          img.src = src;
          img.alt = item.name;
          img.loading = 'lazy';
          card.append(img);
        }
        card.append(el('strong', item.name), el('p', labels[item.category]));
        card.append(ui.button('编辑', { size: 'sm', onClick: () => {
          current = item;
          category.value = item.category;
          category.disabled = true;
          name.value = item.name;
          appearance.value = item.appearance || '';
          imageFiles.value = '';
          caption.textContent = '编辑素材';
          details.open = true;
          name.focus();
        } }));
        list.append(card);
      }
      status.textContent = `${entries.length} 项参考素材`;
      if (!visible.length) {
        const empty = ui.h('div', 'jpe-gallery-empty');
        empty.append(ui.h('strong', '', '还没有参考素材'),
          ui.h('p', '', '添加角色、服装、场景或道具，供生图时选用。'));
        list.append(empty);
      }
    };
    const add = ui.button('新建素材', { size: 'sm', variant: 'primary', onClick: () => {
      current = null;
      category.disabled = false;
      form.reset();
      if (selectedCategory) category.value = selectedCategory;
      caption.textContent = '添加素材';
      details.open = true;
      name.focus();
    } });
    actions.append(add);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const files = Array.from(imageFiles.files || []);
      if (files.length > 4 || files.some(file => file.size > 4 * 1024 * 1024)) {
        status.textContent = '最多选择 4 张参考图，每张不超过 4 MB。';
        return;
      }
      save.disabled = true;
      try {
        const images = await Promise.all(files.map(file => new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        })));
        const result = await ctx.invoke('save', [{
          id: current?.id, category: category.value, name: name.value, appearance: appearance.value,
          aliases: current?.aliases, tags: current?.tags, slot: current?.slot,
          ...(images.length ? { imageDataUrls: images } : {}),
        }]);
        entries = result.entries;
        details.open = false;
        draw();
        status.textContent = '素材已保存';
      } catch (error) {
        status.textContent = error.message;
      } finally {
        save.disabled = false;
      }
    });
    status.textContent = '正在读取参考库…';
    try {
      entries = (await ctx.invoke('list', [])).entries;
      draw();
    } catch (error) {
      status.textContent = error.message;
    }
  },
};

export default {
  panels: {
    modules: modulesPanel,
    'reference-library': referenceLibraryPanel,
  },
};
