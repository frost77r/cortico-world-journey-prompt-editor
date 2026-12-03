# 生图提示词中心

在 Coopanion 中统一编辑模拟鱼生与大肥鱼环游世界的模块化生图提示词。

## 编辑和发布

打开「提示词模块」，直接读取当前保存的模块，选择模块编辑内容、生成模式和适用范围。模块支持新增、停用、删除、排序、分类、优先级、稳定随机候选、模板及 JSON 导入导出。

模块分为固定身份、自由变化、画面表现和质量保护。已有部署沿用自己的模块，空白部署使用包内通用模板。通用模板跟随用户的角色设定、参考图与场景，不预设角色外貌、物种或固定画风；个人模块、草稿和参考库保存在用户数据目录，不随 npm 包发布。

选择模拟鱼生或大肥鱼环游世界查看当前场景的最终提示词。点击「审阅并保存」，确认差异后发布公共模块。发布文档使用 strategy=modules，应用于所有模型。恢复配置可使用「载入上一版」，审阅后保存。

## AI 修改

伴侣使用 journey_editor_modules_read 读取模块及修订号，再使用 journey_editor_modules_stage 暂存改动。主人在「查看 AI 草稿」中审阅并保存后生效。

## 参考库

管理模拟鱼生的角色、服装、场景和道具，支持新增、编辑描述和上传参考图。素材通过模拟鱼生原有接口保存到该用户配置的参考库目录。

## 安装与接入

在 Coopanion 扩展市场搜索 cortico-world-journey-prompt-editor，安装、重启进程并启用「生图提示词中心」。本机开发使用「手动安装 → 从本机目录安装」。

环游世界 2.15.2 和 2.15.3 的普通旅拍读取部署数据目录下 journey-prompt-editor/prompt-modules.json。

模拟鱼生 2.1.6 和 2.1.7 需要运行随包的接入脚本，再重启 Core。

```powershell
python src/connect-life.py "<Coopanion 数据目录>/extensions"
python src/connect-life.py "<Coopanion 数据目录>/extensions" --apply
```

脚本备份修改前的源文件。模拟鱼生更新后需要重新核对接入状态。

## 数据与当前范围

公共模块、AI 草稿、模板和上一版备份保存在部署数据目录下的 journey-prompt-editor 子目录。中心保存会更新公共模块文档。

普通旅拍和普通生活照已接入。月报封面与历史照片原样重拍仍使用对应 World 的现有生成路径，后续版本继续接入。

## 开发验证

```powershell
npm test
npm pack --dry-run
```

作者为 [frost77r](https://github.com/frost77r)。反馈请提交到 [GitHub Issues](https://github.com/frost77r/cortico-world-journey-prompt-editor/issues)。许可证为 MIT。
