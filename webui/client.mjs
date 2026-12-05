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

const v2WorldName = { life: '模拟鱼生', journey: '大肥鱼环游世界' };
const v2Purpose = { photo: '普通照片', cover: '月报封面' };
const v2Kinds = {
  channel: ['positive','negative','director'],
  category: ['identity','variation','presentation','quality'],
  scope: ['all','character','landscape'],
  mode: ['fixed','scene','random','disabled'],
};
const v2Options = {
  positive:'正向', negative:'负向', director:'摄影导演', identity:'身份', variation:'变化', presentation:'表现', quality:'质量',
  all:'全部', character:'主角出镜', landscape:'主角不出镜', fixed:'固定文本', scene:'插入场景变量', random:'稳定随机', disabled:'停用',
};
const v2Areas = ['规则编辑','场景预览','迁移与审阅','版本记录','接入状态'];

const v2Panel = {
  async mount(ctx) {
    const root = ctx.container ?? ctx.el ?? ctx.root;
    const make = (tag, text, klass) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      if (klass) el.className = klass;
      return el;
    };
    const call = (method, args = {}) => ctx.invoke(method, [args]);
    const frame = make('div', undefined, 'jpe-v2');
    const header = make('header', undefined, 'jpe-v2-head');
    const title = make('div',undefined,'jpe-v2-intro');
    title.append(make('h2', '生图规则工作台'), make('p', '集中管理生活照与旅拍的提示词。参考素材在「参考库」管理。'));
    const release = make('span', '正在读取', 'jpe-v2-badge');
    const nav = make('nav', undefined, 'jpe-v2-tabs');
    nav.setAttribute('aria-label', '规则工作台');
    const status = make('p', '', 'jpe-v2-status');
    status.setAttribute('role','status');
    const content = make('div');
    header.append(title, release);
    frame.append(header, nav, status, content);
    root.replaceChildren(frame);
    let state, rules, area = 0, scope = 'common', overrideId = '', selected = '', dirty = false;
    let previewResult = null, migration = null, review = null, assistantReview = null, releaseDetail = null, history = null, caps = null;
    let working = false;
    const sampleState = { world:'life', purpose:'photo', cast:true, hasFaceRef:false, supportsNegative:true, mode:'sample' };
    let importState = { target:'common', useLocalLegacy:true };
    const notify = (message, error = false) => {
      status.textContent = message;
      status.dataset.error = String(error);
    };
    const main = (message = '') => {
      release.textContent = state.releaseError ? '发布数据异常' : dirty ? '未保存修改' :
        state.draft ? '草稿已保存' : state.baseRevision ? '规则已发布' : '尚未发布';
      if (message) notify(message);
      render();
    };
    const sync = async () => {
      state = await call('load');
      rules = structuredClone(state.document);
      if (scope !== 'common' && !rules.profiles.some(p => p.id === scope)) scope = 'common';
      dirty = false; review = null; assistantReview = null;
    };
    const change = () => {
      dirty = true; review = null;
      release.textContent = '未保存修改';
    };
    const run = fn => async event => {
      if (working) return;
      working = true;
      const button = event?.currentTarget;
      if (button) button.disabled = true;
      nav.inert = true;
      content.inert = true;
      try { await fn(); }
      catch (error) { notify(error.message, true); }
      finally {
        working = false;
        nav.inert = false;
        content.inert = false;
        if (button) button.disabled = false;
      }
    };
    const btn = (label, fn, primary = false) => {
      const b = make('button', label, primary ? 'jpe-btn primary' : 'jpe-btn');
      b.type = 'button';
      b.addEventListener('click', run(fn));
      return b;
    };
    const cluster = (...nodes) => {
      const el = make('div', undefined, 'jpe-v2-row');
      el.append(...nodes);
      return el;
    };
    const field = (label, input) => {
      const el = make('label', undefined, 'jpe-v2-field');
      el.append(make('span', label),input);
      return el;
    };
    const input = (value, set, type = 'text') => {
      const el = make('input');
      el.type = type;
      if (type === 'checkbox') el.checked = value === true;
      else el.value = value ?? '';
      el.addEventListener(type === 'checkbox' ? 'change' : 'input', () => set(type === 'checkbox' ? el.checked : el.value));
      return el;
    };
    const select = (values, value, set) => {
      const el = make('select');
      for (const choice of values) {
        const [id, label] = Array.isArray(choice) ? choice : [choice, v2Options[choice] ?? choice];
        const opt = make('option', label);
        opt.value = id;
        el.append(opt);
      }
      el.value = value ?? '';
      el.addEventListener('change', () => set(el.value));
      return el;
    };
    const textarea = (text, set, rows = 6) => {
      const el = make('textarea');
      el.value = text; el.rows = rows;
      el.addEventListener('input', () => set(el.value));
      return el;
    };
    const block = (heading, ...nodes) => {
      const el = make('section', undefined, 'jpe-v2-block');
      el.append(make('h3', heading), ...nodes);
      return el;
    };
    const pretty = value => make('pre', JSON.stringify(value, null, 2), 'jpe-v2-pre');
    const textView = (label, value) => block(label, make('pre', value || '（空）', 'jpe-v2-pre'));
    const download = (name, data) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], { type:'application/json' }));
      const a = make('a'); a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
    };
    const scopeChoices = () => [['common','公共规则'], ...rules.profiles.map(p =>
      [p.id, v2WorldName[p.target.world] + ' · ' + v2Purpose[p.target.purpose]])];
    const selectScope = key => { scope = key; overrideId = ''; selected = ''; render(); };
    const requireSaved = () => { if (dirty) throw new Error('请先保存规则编辑中的改动'); };
    const save = async () => {
      await call('saveDraft', { document: rules, expectedRevision: state.draftRevision });
      await sync(); main('草稿已保存，可以前往迁移与审阅发布。');
    };
    const fileInput = (label, use) => {
      const picker = make('input'); picker.type = 'file'; picker.accept = '.json,application/json';
      picker.addEventListener('change', run(async () => {
        const file = picker.files?.[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) throw new Error('文件超过 2 MiB');
        await use(JSON.parse((await file.text()).replace(/^\uFEFF/,'')));
      }));
      return field(label, picker);
    };

    function editPanel() {
      const group = rules.profiles.find(p => p.id === scope);
      const override = group?.modelOverrides.find(o => o.id === overrideId);
      const modules = scope === 'common' ? rules.commonModules : override?.modules ?? group?.modules;
      const pane = make('div', undefined, 'jpe-v2-stack');
      const actions = cluster(field('编辑范围', select(scopeChoices(), scope, selectScope)),
        btn('保存草稿',save,true));
      actions.classList.add('jpe-v2-toolbar');
      const more = make('details',undefined,'jpe-v2-more');
      more.append(make('summary','规则文件与设置'));
      const options = cluster(btn('导出规则', () => download('prompt-rules-v2.json', rules)),
        btn('重新读取', async () => {
          if (dirty && !window.confirm('放弃本页尚未保存的修改，重新读取草稿？')) return;
          await sync(); main('已重新读取规则。');
        }));
      options.append(fileInput('载入 v2 JSON', async value => { rules = await call('validate',{ document:value }); scope='common'; overrideId=''; selected=''; change(); render(); }));
      if (!rules.profiles.some(p => p.id === 'journey-cover')) options.append(btn('添加旅程封面规则组', () => {
        rules.profiles.push({ id:'journey-cover', target:{world:'journey',purpose:'cover'}, modules:[], modelOverrides:[],
          referencePolicy:{character:'none',outfit:'none',scene:'auto',props:'none',maxImages:1}, requiredFeatures:[] });
        change(); selectScope('journey-cover');
      }));
      more.append(options);
      pane.append(actions,more);
      if (group) {
        const selectOverride = field('规则层', select([['','World / 用途规则'], ...group.modelOverrides.map(o => [o.id,o.id])], overrideId,
          id => { overrideId=id; selected=''; render(); }));
        const row = cluster(selectOverride, btn('添加模型覆盖', () => {
          const id = 'model-' + (group.modelOverrides.length + 1) + '-' + Date.now().toString(36);
          group.modelOverrides.push({ id, priority:0, match:{ model:'' }, modules:[] });
          overrideId=id; selected=''; change(); render();
        }));
        if (override) {
          for (const key of ['model','protocol','preset']) row.append(field({model:'模型 ID',protocol:'协议',preset:'预设'}[key],
            input(override.match[key], value => { if(value) override.match[key]=value; else delete override.match[key]; change(); })));
          row.append(field('匹配优先级', input(override.priority, value => { override.priority=Number(value); change(); },'number')),
            btn('删除此覆盖', () => { group.modelOverrides=group.modelOverrides.filter(o=>o!==override); overrideId=''; selected=''; change(); render(); }));
        }
        pane.append(row);
        if (!override) {
          const policy = group.referencePolicy;
          const controls = Object.keys(policy).map(key => key === 'maxImages'
            ? field('最多参考图', input(policy[key], v => {policy[key]=Number(v);change();},'number'))
            : field({character:'角色',outfit:'服装',scene:'场景',props:'道具'}[key],
              select((key === 'character' ? ['face-only','full','none'] : ['auto','none']).map(id =>
                [id, {'face-only':'仅脸部','full':'完整外观','none':'关闭','auto':'自动'}[id]]),policy[key],v=>{policy[key]=v;change();})));
          controls.push(field('执行所需能力（逗号分隔）',input(group.requiredFeatures.join(', '),v=>{
            group.requiredFeatures=v.split(/[,，]/).map(x=>x.trim()).filter(Boolean); change();
          })));
          pane.append(block('参考规则',cluster(...controls)));
        }
      }
      if (!modules) return pane;
      const chosen = modules.find(m => m.id === selected) ?? modules[0];
      selected = chosen?.id ?? '';
      const layout = make('div',undefined,'jpe-v2-editor');
      const list = make('div',undefined,'jpe-v2-list');
      const listHead = cluster(make('strong','模块 · ' + modules.length),btn('新增模块',() => {
        const id = 'rule-' + Date.now().toString(36);
        modules.push({ id, name:'新模块', category:'presentation', channel:'positive', scope:'all',
          mode:'fixed', enabled:true, priority:0, prompt:'', candidates:[] });
        selected=id; change(); render();
      }));
      listHead.classList.add('jpe-v2-list-head');
      list.append(listHead);
      if (group) list.append(field('从上层复制模块', select([['','选择模块…'],
        ...new Map([...rules.commonModules,...(override ? group.modules : [])].filter(m => !modules.some(n => n.id === m.id))
          .map(m => [m.id,[m.id,m.name]])).values()], '', id => {
        if (!id) return;
        const source = [...rules.commonModules,...(override ? group.modules : [])].findLast(m => m.id === id);
        modules.push(structuredClone(source)); selected=id; change(); render();
      })));
      for (const mod of modules) {
        const b=btn('', () => {selected=mod.id;render();});
        b.classList.add('jpe-v2-module');
        b.append(make('span',mod.name),make('span',v2Options[mod.channel],'jpe-v2-channel'));
        b.dataset.channel=mod.channel;
        b.dataset.enabled=String(mod.enabled && mod.mode !== 'disabled');
        b.setAttribute('aria-pressed',String(mod===chosen)); list.append(b);
      }
      layout.append(list);
      if (chosen) {
        const holder = make('section',undefined,'jpe-v2-block');
        holder.classList.add('jpe-v2-form');
        const setting = (key,v) => { chosen[key]=v; change(); };
        holder.append(cluster(field('模块名称',input(chosen.name,v=>setting('name',v))),
          field('模块标识',input(chosen.id,v=>{selected=v;setting('id',v);})),
          field('启用',input(chosen.enabled,v=>setting('enabled',v),'checkbox'))));
        holder.append(cluster(...Object.entries(v2Kinds).map(([key, values]) => field(
          {category:'分类',channel:'通道',scope:'出镜范围',mode:'生成模式'}[key],
          select(values,chosen[key],v=>setting(key,v)))),
          field('优先级',input(chosen.priority,v=>setting('priority',Number(v)),'number'))));
        holder.append(field('提示词',textarea(chosen.prompt,v=>setting('prompt',v))));
        holder.append(field('随机候选（用独立一行 --- 分隔）',textarea(chosen.candidates.join('\n---\n'),
          v=>setting('candidates',v.split(/^\s*---\s*$/m).map(x=>x.trim()).filter(Boolean)),3)));
        const conditions = make('details'); conditions.append(make('summary','场景条件'));
        const phases = [['','不限'],['day','白天'],['night','夜晚'],['dawn','黎明'],['dusk','黄昏'],['unknown','未知']];
        conditions.append(field('时间段（逗号分隔，可多选值：day、night、dawn、dusk、unknown）',
          input(chosen.when?.timePhase?.join(', '),v=>{const next = { ...chosen.when };
            if(v.trim()) next.timePhase=v.split(/[,，]/).map(x=>x.trim()).filter(Boolean); else delete next.timePhase;
            setting('when',next);
          })),
          field('脸部参考',select([['','不限'],['yes','需要脸参'],['no','没有脸参']],chosen.when?.hasFaceRef===true?'yes':chosen.when?.hasFaceRef===false?'no':'',
            v=>{const next={...chosen.when}; if(v)next.hasFaceRef=v==='yes';else delete next.hasFaceRef;setting('when',next);})));
        holder.append(conditions);
        const move = step => {
          const a=modules.indexOf(chosen), b=a+step;
          if(b<0||b>=modules.length)return;
          [modules[a],modules[b]]=[modules[b],modules[a]];change();render();
        };
        holder.append(cluster(btn('上移',()=>move(-1)),btn('下移',()=>move(1)),
          btn('移除模块',()=>{modules.splice(modules.indexOf(chosen),1);selected='';change();render();})));
        layout.append(holder);
      } else layout.append(make('p','添加模块，或从公共规则复制模块后单独覆盖。'));
      pane.append(layout);
      return pane;
    }

    function previewPanel() {
      const s=sampleState, pane=make('div',undefined,'jpe-v2-stack');
      const row=cluster(field('World',select(Object.entries(v2WorldName),s.world,v=>{s.world=v;s.purpose='photo';previewResult=null;render();})),
        field('用途',select(Object.entries(v2Purpose).filter(([k])=>k==='photo'||s.world==='journey'),s.purpose,v=>s.purpose=v)),
        field('场景来源',select([['sample','离线样例'],['draft','真实场景 · 草稿'],['live','真实场景 · 已发布'],['recorded','历史照片']],s.mode,v=>{s.mode=v;previewResult=null;render();})),
        field('主角出镜',input(s.cast,v=>s.cast=v,'checkbox')));
      if(s.mode==='sample') row.append(field('模型',input(s.model,v=>s.model=v)),field('协议',input(s.protocol,v=>s.protocol=v)),
        field('预设',input(s.preset,v=>s.preset=v)),field('含脸部参考',input(s.hasFaceRef,v=>s.hasFaceRef=v,'checkbox')),
        field('模拟支持负向',input(s.supportsNegative,v=>s.supportsNegative=v,'checkbox')),
        field('示例时段',select([['','按样例'],['day','白天'],['night','夜晚'],['dawn','黎明'],['dusk','黄昏']],s.timePhase,v=>s.timePhase=v)),
        field('模块种子',input(s.moduleSeed,v=>s.moduleSeed=v)));
      if(s.mode==='recorded') row.append(field('照片标识',input(s.photoId,v=>s.photoId=v)));
      row.append(btn('生成提示词预览',async()=>{
        previewResult=null;
        previewResult=await call('preview',{...s,live:s.mode!=='sample',
          ...(s.mode==='sample'||s.mode==='draft'?{document:rules}:{})}); render();
      },true));
      pane.append(row);
      if(previewResult){
        const p=previewResult;
        pane.append(make('p',({ sample:'离线样例',live:'真实场景',recorded:'历史照片' })[p.sceneOrigin] + (p.revision ? ' · '+p.revision:''),
          'jpe-v2-badge'),textView('正向提示词',p.positive), textView('负向提示词',p.negative), textView('摄影导演说明',p.directorBrief));
        if(p.warnings?.length)pane.append(block('提示',...p.warnings.map(w=>make('p',typeof w==='string'?w:JSON.stringify(w)))));
        if(p.trace||p.usedModuleIds)pane.append(block('模块来源',pretty(p.trace??p.usedModuleIds)));
        if(p.referenceSummary)pane.append(block('参考素材',pretty(p.referenceSummary)));
      }
      return pane;
    }

    function reviewBlock(heading, diff) {
      const changes=block(heading,pretty(diff.commonModules));
      for(const target of diff.targets) {
        const details=make('details');
        details.append(make('summary',target.key+' · '+{add:'新增',remove:'移除',update:'变更'}[target.kind]+
          (target.modelOverrides?' · 模型覆盖变化':'')+(target.referencePolicy?' · 参考规则变化':'')));
        details.append(pretty(target.modules));
        for(const sample of target.samples){
          const pair=make('div',undefined,'jpe-v2-pair');
          for(const [label,result] of [['原规则',sample.before],['草稿',sample.after]]) pair.append(block(label+' · '+(sample.cast?'出镜':'无主角'),
            make('pre',result?.error?.message??[result?.positive,result?.negative&&'负向\n'+result.negative,
              result?.directorBrief&&'导演\n'+result.directorBrief].filter(Boolean).join('\n\n'),'jpe-v2-pre')));
          details.append(pair);
        }
        changes.append(details);
      }
      return changes;
    }

    function migrationPanel() {
      const pane=make('div',undefined,'jpe-v2-stack');
      const controls=cluster(field('导入到',select(scopeChoices(),importState.target,v=>{importState.target=v;migration=null;render();})),
        btn('使用本机旧公共模块',()=>{importState={target:importState.target,useLocalLegacy:true};migration=null;render();}),
        fileInput('选择旧 JSON', async source=>{importState={target:importState.target,source};migration=null;render();}));
      for (const world of Object.keys(v2WorldName)) controls.append(btn('读取'+v2WorldName[world]+'导出',async()=>{
        const source=await call('exportLegacy',{world});
        importState={target:importState.target,source};migration=null;main('已读取 World 导出，请预览映射。');
      }));
      controls.append(field('同 ID 冲突',select([['keep','保留目标模块'],['replace','采用导入模块']],
        importState.conflictPolicy??'keep',v=>{importState.conflictPolicy=v;migration=null;render();})));
      controls.append(btn('预览迁移',async()=>{requireSaved();migration=await call('inspectMigration',importState);render();},true));
      pane.append(block('迁移旧规则', make('p',importState.useLocalLegacy?'来源 · 本机旧公共模块':'来源 · 已选 JSON 或 World 导出'),controls));
      if(migration) {
        const report=migration.report;
        pane.append(block('迁移审阅',make('p','将导入 '+ report.modules.length +' 个模块 · '+(report.model||'不限模型')),
          ...[...report.changes,...report.warnings,...report.conflicts.map(id=>(report.conflictPolicy==='replace'?'覆盖 ':'保留 ')+id)].map(t=>make('p',t)),
          reviewBlock('迁移前后对照', migration.diff),
          pretty(report.modules),btn('确认并存为迁移草稿',async()=>{
            requireSaved();
            await call('applyMigration',{...importState,reviewedHash:migration.reviewHash,expectedRevision:state.draftRevision});
            await sync();migration=null;main('迁移已保存为草稿。');
          },true)));
      }
      if(state.pending) {
        const pending=state.pending;
        const group=rules.profiles.find(p=>p.id===pending.scope);
        const target=group?.target??rules.profiles[0]?.target;
        pane.append(block('待审阅的 AI 草稿',make('p','范围 · '+pending.scope),
          btn('对照 AI 草稿与原规则',async()=>{
            requireSaved();assistantReview=await call('inspectAssistant',{pendingHash:state.pendingHash});render();
          }),
          cluster(btn('预览 AI 草稿',async()=>{
            previewResult=await call('preview',{...target,cast:true,document:pending.document}); area=1;render();
          }),...[[true,'采用为人工草稿'],[false,'弃用 AI 草稿']].map(([accept,label])=>btn(label,async()=>{
            requireSaved(); await call('reviewAssistant',{accept,expectedRevision:state.draftRevision,pendingHash:state.pendingHash});
            await sync();main(accept?'已采用为人工草稿。':'已弃用 AI 草稿。');
          },accept)))));
        if(assistantReview) {
          pane.append(reviewBlock('AI 草稿差异',assistantReview));
          if(assistantReview.stale) pane.append(make('p','原草稿已变更。请弃用并重新暂存 AI 改动。'));
        }
      }
      pane.append(block('发布规则',make('p','发布会生成独立版本。World 是否采用，见接入状态。'),
        btn('查看发布差异',async()=>{requireSaved();review=await call('reviewPublish',{expectedRevision:state.draftRevision});render();})));
      if(review) {
        const diff=review;
        const changes=reviewBlock('发布审阅',diff);
        changes.append(btn('确认发布这份草稿',async()=>{
          requireSaved();await call('publish',{expectedRevision:state.draftRevision,reviewedHash:diff.hash});
          await sync();history=null;caps=null;main('规则已发布。可在接入状态查看 World 是否采用。');
        },true));
        pane.append(changes);
      }
      return pane;
    }

    function historyPanel() {
      const pane=make('div',undefined,'jpe-v2-stack');
      pane.append(cluster(btn('读取发布记录',async()=>{history=await call('history');render();})));
      if(history?.length===0)pane.append(make('p','暂无已发布版本。'));
      for(const item of history??[]) pane.append(block(new Date(item.publishedAt).toLocaleString(),
        make('code',item.revision),cluster(btn('查看规则',async()=>{releaseDetail=await call('inspectRelease',{revision:item.revision});render();}),
        btn('载入为回滚草稿',async()=>{requireSaved();await call('restore',{revision:item.revision,expectedRevision:state.draftRevision});
          await sync();area=2;main('已载入旧版。审阅发布后会生成新的版本。');}))));
      if(releaseDetail) pane.append(block('历史规则 · '+releaseDetail.revision,pretty(releaseDetail.document)));
      return pane;
    }

    function statusPanel() {
      const pane=make('div',undefined,'jpe-v2-stack');
      pane.append(block('中心发布版本',make('code',state.baseRevision??'尚未发布'),
        ...(state.releaseError ? [make('p',state.releaseError.message)] : [])));
      pane.append(btn('探测 World 接入状态',async()=>{caps=await call('capabilities');render();},true));
      const states={current:'已采用当前版本',cached:'使用最后验证版本',builtin:'使用 World 原规则',blocked:'中心规则不可用',
        'out-of-date':'未采用当前发布','unverified-coverage':'版本一致，入口未确认',unavailable:'接口不可用',incompatible:'协议不兼容'};
      const entryNames={tool:'工具拍照',ui:'手动拍照',auto:'自动拍照',currentRepaint:'当前规则重拍',recordedRetry:'按原记录重试',cover:'封面'};
      const entryStates={supported:'已接入',builtin:'原有流程',disabled:'已关闭',unavailable:'不可用',unknown:'未声明'};
      for(const c of caps??[]) pane.append(block(v2WorldName[c.world]+' · '+(states[c.state]??c.state),
        make('p', c.reason??('当前版本 · '+(c.activeRevision??'—')+' / 最后验证 · '+(c.lastGoodRevision??'—'))),
        ...Object.entries(c.coverage??{}).map(([entry,value])=>make('p',entryNames[entry]+' · '+entryStates[value]))));
      return pane;
    }

    function render() {
      nav.replaceChildren(...v2Areas.map((label,index)=>{
        const b=btn(label,()=>{area=index;render();});
        b.setAttribute('aria-current',index===area?'page':'false');
        return b;
      }));
      content.replaceChildren([editPanel,previewPanel,migrationPanel,historyPanel,statusPanel][area]());
    }
    try { await sync(); main(); }
    catch(error){ notify(error.message,true); }
  },
};

export default {
  panels: {
    modules: v2Panel,
    'reference-library': referenceLibraryPanel,
  },
};
