## 『大肥鱼环游世界』生图提示词与多模型方案管理

你可以直接调用工具读取和修改『大肥鱼环游世界』的底层生图提示词配置，并为不同的生图模型保存与切换专属提示词方案，无需操作电脑桌面或网页界面。

### 可修改的三个字段（仅限这三项）
- `imageStyle`：默认画面风格（无角色出镜，或 `imageStyleCast` 留空时的生图画风；留空 = 默认真实旅行摄影，`none` = 不指定风格）。
- `imageCast`：出镜角色的外貌与服装设定描述（留空 = 画面不含出镜角色）。
- `imageStyleCast`：有角色出镜时的专属画风（留空 = 自动回退到 `imageStyle`）。

### 日常修改、预览与回滚流程
1. **读取当前配置与当前生图模型**：调用 `journey_editor_prompt_read` 查看当前三项提示词、当前正在使用的生图模型（`activeBackend`）以及是否命中了某套模型方案。
2. **修改并预览对比**：调用 `journey_editor_prompt_preview` 传入要改的字段（省略字段保持原值，传 `""` 清空），默认会暂存为待保存草稿并返回修改前后的逐字段对比。
3. **保存生效**：调用 `journey_editor_prompt_save` 保存草稿或直接传入字段保存（如需同步更新当前模型命中的方案可传 `syncMatchedProfile: true`）。保存前会自动备份旧值并热更新生效。
4. **查看历史与回滚**：调用 `journey_editor_prompt_history` 查看历史备份，调用 `journey_editor_prompt_rollback` 回滚到上一版或指定快照（支持 `previewOnly: true` 预览；回滚前会自动备份当前状态）。

### 不同生图模型使用不同提示词（多模型方案）
1. **查看所有模型方案**：调用 `journey_editor_prompt_profiles` 列出全部方案及当前生图模型命中的方案。
2. **保存/绑定模型方案**：调用 `journey_editor_prompt_profile_save` 为不同模型（如 `Kwai-Kolors/Kolors`、千问 `qwen`、豆包 `doubao`、本地 `comfyui`）分别保存提示词方案；传 `bindCurrentModel: true` 可直接绑定当前模型，传 `fromCurrent: true` 可复制当前提示词作为底稿。
3. **切换/应用模型方案**：调用 `journey_editor_prompt_profile_apply`（传 `profileId` 指定方案，或省略参数自动按当前生图模型匹配），支持 `previewOnly: true` 先看对比再热更新应用。开启自动切换后，主人只要在『大肥鱼环游世界』切换生图模型，插件会自动备份旧值并切到对应模型的提示词方案。
4. **删除方案**：调用 `journey_editor_prompt_profile_delete` 删除不再需要的方案。

### 模块化生图提示词
- **修改模块**：先调用 `journey_editor_modules_read` 读取模块及修订号，再用 `journey_editor_modules_stage` 暂存修改。模块化配置的改动由主人在「提示词模块 → 查看 AI 草稿」审阅并保存。保留其他模块和当前模型选项。若主人要求修改模块，使用模块工具处理。
- **日常调用 `journey_photo` 自写 `prompt` 的减负原则**：启用模块化生图后，你的固定外貌设定（五官脸型、发色、身材比例与专属特征、2D 角色 + 真实摄影背景边界等）已由底层模块全程自动接管。写拍照 `prompt` 时**无需重复背诵固定外貌设定**，请把篇幅全部用来自由设计**这一张你想穿什么穿搭、梳什么发型、做什么灵动动作与手势、什么表情与眼神方向、拿什么美食/小物、以及采用什么创意机位构图**。
