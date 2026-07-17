# 青石村正式美术资产 V1

## 风格基线

- 场景：正式手绘预渲染底图 + 轻量 3D/动态叠层，横向卷轴 2.5D 镜头。
- 角色：2D 手绘立绘置于 3D 场景，保留透明通道。
- 色彩：旱灾时期的土黄、灰青、旧木色，朱砂色只用于交互提示。

## 运行时资产

- `resources/art/textures/loess-v1.png`：黄土地
- `resources/art/textures/plaster-v1.png`：土墙灰泥
- `resources/art/textures/flagstone-v1.png`：青石板
- `resources/art/textures/roof-tiles-v1.png`：旧瓦
- `resources/art/textures/wood-v1.png`：风化木
- `resources/art/textures/dry-field-v1.png`：旱田
- `resources/art/textures/mountain-rock-v1.png`：太行山岩石
- `resources/art/textures/thatch-v1.png`：茅草
- `resources/art/characters/niu-daniu-idle-v1.png`：牛大牛待机立绘

## 源文件

- `Source/qingshi-material-atlas-v1.png`：环境材质母图
- `Source/niu-daniu-idle-chroma-v1.png`：角色抠图前母图

## 生成提示摘要

以青石村验证包为构图与画风参考，生成适合唐代架空武侠 RPG 的手绘环境材质组；角色为十六岁农家少年牛大牛，朴实、健壮、蓝灰色补丁短褐，三分之四站姿，供 2.5D 场景使用。

## 使用约束

- 运行时只引用 `resources/art` 下的文件。
- `Source` 保存母图，不直接进入场景。
- 后续修改贴图时保持现有文件名，避免场景和代码引用失效。

## V2 画面与动作校准

- 相机由高俯视调整为较低的 2.5D 俯角，村落主体占据更多画面。
- 牛大牛世界高度由 `5.4` 调整为 `2.8`，与民居门窗比例一致。
- 人物纹理通过 UV 的 Y 轴翻转修正倒置，不改变角色节点朝向。
- 行走验证动作由移动输入驱动：重心起伏、左右摆动、压缩伸展、方向翻转和阴影缩放。
- 后续逐帧行走图应沿用当前步频与节点接口，只替换表现层。

## V3 青石村完整场景重构

- 建筑组团从 3 组扩展为 7 组，形成南侧民居、北侧作坊、粮仓和主院落。
- 新增两套院墙、五段道路、村口木门、集市摊位、手推车和晾衣区。
- 新增柴堆、陶缸、粮袋、篮筐、路边石、双侧旱田与 12 组枯草。
- 原有四块孤立方形山石改为七段连续远景山脊，避免前景被巨型方块截断。
- 新增线性沙尘雾、暖色天空环境光与冷灰地面反射色，统一远近层次。
- 当前仍使用轻量化程序几何；下一阶段需要用独立建筑、植被和岩石模型替换近景关键轮廓。

## V4 正式预渲染场景

- 按最终锁定方案改为横向卷轴 2.5D，不再使用斜 45°沙盘构图。
- 新增 `backgrounds/qingshi-village-matte-v1.png` 作为正式运行时底图。
- 场景明确呈现牛家院落、离村行李、干涸水井、龟裂旱田、村口道路与太行山层景。
- 牛大牛和牛家四人继续使用独立 2D 序列帧，并保留世界坐标、阴影和有限景深移动。
- 原程序化村落保留为底图加载失败时的回退方案。
